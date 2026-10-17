import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImportStepper } from '../components/bulk-import/ImportStepper';
import {
  MetadataStep,
  type LoadedCsv,
} from '../components/bulk-import/MetadataStep';
import { MediaStep } from '../components/bulk-import/MediaStep';
import { ReadyStep } from '../components/bulk-import/ReadyStep';
import {
  useImportRegistration,
  type RegistrationOverrides,
} from '../components/bulk-import/useImportRegistration';
import { ValidationStep } from '../components/bulk-import/ValidationStep';
import type { WizardStep } from '../components/bulk-import/wizard-steps';
import { buildLocalImportModel } from '../lib/bulk-import/build-manifest';
import {
  parseManifestCsv,
  type ParsedManifestCsv,
} from '../lib/bulk-import/csv-manifest';
import { dedupeFiles } from '../lib/bulk-import/file-matching';
import { computeReadyGate } from '../lib/bulk-import/ready-gate';
import {
  buildValidationRows,
  toServerClassification,
} from '../lib/bulk-import/validation-rows';

/** Metadata only — a CSV this large is not a manifest the backend accepts. */
export const MAX_CSV_BYTES = 50 * 1024 * 1024;

interface CsvState {
  fileName: string;
  parsed: ParsedManifestCsv;
}

interface BulkImportPageProps {
  /** Test seam for the registration run (API, pacing, retry clock). */
  registrationOverrides?: RegistrationOverrides;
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
 * Content → Bulk Import (UI-1: validation stage).
 *
 * 1. Metadata — CSV template and CSV selection, parsed locally.
 * 2. Media — video files / folders, matched by metadata only.
 * 3. Validation — local checks, then the server registers and classifies
 *    the manifest (create/resume batch, series, episodes, items).
 * 4. Ready — the upload gate. Uploading is the next slice: nothing here
 *    prepares uploads or sends video bytes.
 *
 * State lives in this component (survives re-renders, not reloads). Nothing
 * is persisted locally — `File` handles cannot be — and the durable resume
 * key is the backend batch identity: the same CSV + files give the same
 * manifest hash, which the server resumes instead of duplicating.
 */
export default function BulkImportPage({
  registrationOverrides,
}: BulkImportPageProps) {
  const [step, setStep] = useState<WizardStep>('metadata');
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
  const isLocked = regState.status === 'running' || isReadingCsv;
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
  const gate = useMemo(
    () => (result ? computeReadyGate(result) : null),
    [result],
  );

  /** Any change to the manifest's inputs invalidates the server result. */
  const manifestChanged = useCallback(() => {
    resetRegistration();
    setStep((current) => (current === 'ready' ? 'validation' : current));
  }, [resetRegistration]);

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
  if (result) reachable.add('ready');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-text">Bulk Import</h1>
        <p className="max-w-3xl text-sm text-text-secondary">
          Register many series and episodes at once from one CSV and a selection
          of video files. This step validates and registers the import only;
          uploading comes next.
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
            onContinue={() => setStep('ready')}
          />
        ) : null}

        {step === 'ready' && result && gate ? (
          <ReadyStep
            batch={result.batch}
            gate={gate}
            onBack={() => setStep('validation')}
          />
        ) : null}
      </div>
    </div>
  );
}
