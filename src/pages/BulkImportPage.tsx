import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImportStepper } from '../components/bulk-import/ImportStepper';
import {
  MetadataStep,
  type LoadedCsv,
} from '../components/bulk-import/MetadataStep';
import { MediaStep } from '../components/bulk-import/MediaStep';
import {
  useImportRegistration,
  type RegistrationOverrides,
} from '../components/bulk-import/useImportRegistration';
import {
  UploadStep,
  type UploadStepOverrides,
} from '../components/bulk-import/UploadStep';
import { ValidationStep } from '../components/bulk-import/ValidationStep';
import type { WizardStep } from '../components/bulk-import/wizard-steps';
import { buildLocalImportModel } from '../lib/bulk-import/build-manifest';
import {
  parseManifestCsv,
  type ParsedManifestCsv,
} from '../lib/bulk-import/csv-manifest';
import { dedupeFiles } from '../lib/bulk-import/file-matching';
import { fileMapFromLocalModel } from '../lib/bulk-import/upload-plan';
import {
  buildValidationRows,
  toServerClassification,
} from '../lib/bulk-import/validation-rows';

const EMPTY_FILES: ReadonlyMap<number, File> = new Map();

/** Metadata only — a CSV this large is not a manifest the backend accepts. */
export const MAX_CSV_BYTES = 50 * 1024 * 1024;

interface CsvState {
  fileName: string;
  parsed: ParsedManifestCsv;
}

/** The URL query parameter that makes an import resumable after a reload. */
export const BATCH_QUERY_PARAM = 'batch';

interface BulkImportPageProps {
  /** Test seam for the registration run (API, pacing, retry clock). */
  registrationOverrides?: RegistrationOverrides;
  /** Test seam for the upload stage (transport, API, pacing, polling). */
  uploadOverrides?: UploadStepOverrides;
}

/** Reads the CSV as UTF-8 text (FileReader: works in every browser and jsdom). */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * Content → Bulk Import.
 *
 * 1. Metadata — CSV template and CSV selection, parsed locally.
 * 2. Media — video files / folders, matched by metadata only.
 * 3. Validation — local checks, then the server registers and classifies
 *    the manifest (create/resume batch, series, episodes, items).
 * 4. Upload (UI-2) — the Ready gate, then prepare → direct R2 PUT →
 *    complete-upload, with progress, retry and resume. Never publishes.
 *
 * Wizard state lives in this component. The only thing that survives a
 * reload is the batch id in the URL (`?batch=<id>`): reopening it shows the
 * server's state for that batch and asks for the local files again (File
 * handles cannot be persisted). No manifest, URL, token or file data is
 * stored in the browser.
 */
export default function BulkImportPage({
  registrationOverrides,
  uploadOverrides,
}: BulkImportPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlBatchId = searchParams.get(BATCH_QUERY_PARAM);
  const [step, setStep] = useState<WizardStep>(() =>
    urlBatchId ? 'upload' : 'metadata',
  );
  // An upload run is in progress (running or paused): the manifest inputs
  // lock so the run, its files and its URL are never torn down underneath.
  const [uploadBusy, setUploadBusy] = useState(false);
  // The upload step mounts when first opened (not when registration ends,
  // so it never polls while the operator is still reviewing validation),
  // then stays mounted so stepping back never interrupts uploads.
  const [uploadOpened, setUploadOpened] = useState(step === 'upload');
  useEffect(() => {
    if (step === 'upload') setUploadOpened(true);
  }, [step]);
  const [csv, setCsv] = useState<CsvState | null>(null);
  const [csvReadError, setCsvReadError] = useState<string | null>(null);
  const [isReadingCsv, setIsReadingCsv] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [batchName, setBatchName] = useState('');
  const readTokenRef = useRef(0);
  const registration = useImportRegistration(registrationOverrides);
  const { reset: resetRegistration, start: startRegistration } = registration;
  const regState = registration.state;
  // A pending CSV read also locks the wizard: when it lands it replaces the
  // manifest, which would silently abort a run started meanwhile.
  const isLocked = regState.status === 'running' || isReadingCsv || uploadBusy;
  const stepContainerRef = useRef<HTMLDivElement>(null);
  const previousStepRef = useRef<WizardStep>(step);

  // Move focus to the new step's heading so keyboard and screen-reader
  // users land on (and hear) the step instead of on <body>.
  useEffect(() => {
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    stepContainerRef.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [step]);

  const model = useMemo(
    () => (csv ? buildLocalImportModel(csv.parsed, files) : null),
    [csv, files],
  );
  const result = regState.status === 'done' ? regState.result : null;
  const server = useMemo(
    () => (result ? toServerClassification(result) : null),
    [result],
  );
  const rows = useMemo(
    () => (model ? buildValidationRows(model, server) : []),
    [model, server],
  );
  const resultBatchId = result?.batch.id ?? null;
  const localFiles = useMemo(
    () => (model ? fileMapFromLocalModel(model) : new Map<number, File>()),
    [model],
  );

  // A registered batch becomes the durable workflow id: put it in the URL
  // so a reload can resume it (server state only; files must be re-picked).
  useEffect(() => {
    if (resultBatchId && resultBatchId !== urlBatchId) {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set(BATCH_QUERY_PARAM, resultBatchId);
          return next;
        },
        { replace: true },
      );
    }
  }, [resultBatchId, urlBatchId, setSearchParams]);

  /** Any change to the manifest's inputs invalidates the server result. */
  const manifestChanged = useCallback(() => {
    resetRegistration();
    setUploadOpened(false);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(BATCH_QUERY_PARAM);
        return next;
      },
      { replace: true },
    );
    setStep((current) => (current === 'upload' ? 'validation' : current));
  }, [resetRegistration, setSearchParams]);

  const handleSelectCsv = async (file: File) => {
    readTokenRef.current += 1;
    const token = readTokenRef.current;
    setCsvReadError(null);
    if (file.size > MAX_CSV_BYTES) {
      setCsvReadError(
        'This CSV is larger than 50 MB. Split the import into several CSVs.',
      );
      setIsReadingCsv(false);
      return;
    }
    setIsReadingCsv(true);
    try {
      const text = await readFileText(file);
      if (token !== readTokenRef.current) return;
      setCsv({ fileName: file.name, parsed: parseManifestCsv(text) });
      manifestChanged();
    } catch {
      if (token === readTokenRef.current) {
        setCsvReadError('The CSV could not be read. Select it again.');
      }
    } finally {
      if (token === readTokenRef.current) setIsReadingCsv(false);
    }
  };

  const handleAddFiles = (picked: File[]) => {
    const next = dedupeFiles([...files, ...picked]);
    // Re-picking files that are already selected changes nothing — keep the
    // server result instead of forcing a new validation run.
    if (next.length === files.length) return;
    setFiles(next);
    manifestChanged();
  };

  const handleClearFiles = () => {
    setFiles([]);
    manifestChanged();
  };

  const handleValidate = () => {
    if (model?.prepared) startRegistration(model.prepared, batchName);
  };

  const loadedCsv: LoadedCsv | null = csv
    ? {
        fileName: csv.fileName,
        seriesCount: csv.parsed.series.length,
        episodeCount: csv.parsed.episodes.length,
        fileIssues: csv.parsed.fileIssues,
      }
    : null;
  const reachable = new Set<WizardStep>(['metadata']);
  if (csv) {
    reachable.add('media');
    reachable.add('validation');
  }
  const uploadBatchId = resultBatchId ?? urlBatchId;
  if (uploadBatchId) reachable.add('upload');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Bulk Import</h1>
        <p className="max-w-3xl text-sm text-text-secondary">
          Import many series and episodes at once from one CSV and a selection
          of video files: validate, then upload straight to storage. Episodes
          are processed on the server and are never published automatically.
        </p>
      </div>

      <ImportStepper current={step} reachable={reachable} onSelect={setStep} />

      <div ref={stepContainerRef}>
        {step === 'metadata' ? (
          <MetadataStep
            csv={loadedCsv}
            readError={csvReadError}
            isReading={isReadingCsv}
            isLocked={isLocked}
            onSelectCsv={(file) => void handleSelectCsv(file)}
            onNext={() => setStep('media')}
          />
        ) : null}

        {step === 'media' && model ? (
          <MediaStep
            selectedCount={files.length}
            fileStats={model.fileStats}
            summary={model.summary}
            isLocked={isLocked}
            onAddFiles={handleAddFiles}
            onClearFiles={handleClearFiles}
            onBack={() => setStep('metadata')}
            onNext={() => setStep('validation')}
          />
        ) : null}

        {step === 'validation' && model ? (
          <ValidationStep
            model={model}
            rows={rows}
            registration={regState}
            batchName={batchName}
            onBatchNameChange={setBatchName}
            onValidate={handleValidate}
            onBack={() => setStep('media')}
            onContinue={() => setStep('upload')}
            isLocked={isLocked}
          />
        ) : null}

        {/* Mounted in the same commit the step opens (so the focus effect
            finds its heading), then kept mounted while uploads may run. */}
        {uploadBatchId && (uploadOpened || step === 'upload') ? (
          // Stays mounted (hidden) on other steps, so looking back at the
          // validation table never interrupts running uploads.
          <div hidden={step !== 'upload'}>
            <UploadStep
              key={uploadBatchId}
              batchId={uploadBatchId}
              initial={result}
              initialFiles={result ? localFiles : EMPTY_FILES}
              onBusyChange={setUploadBusy}
              overrides={uploadOverrides}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
