import { useEffect, useId, useRef, type ChangeEvent } from 'react';
import type { LocalImportSummary } from '../../lib/bulk-import/build-manifest';
import type { FileMatchStats } from '../../lib/bulk-import/file-matching';
import { Button } from '../ui/Button';
import { StatCards } from './StatCards';

interface MediaStepProps {
  selectedCount: number;
  fileStats: FileMatchStats | null;
  summary: LocalImportSummary | null;
  isLocked: boolean;
  onAddFiles: (files: File[]) => void;
  onClearFiles: () => void;
  onBack: () => void;
  onNext: () => void;
}

/** Whether this browser supports picking a whole folder (`webkitdirectory`). */
function supportsFolderSelection(): boolean {
  return (
    typeof HTMLInputElement !== 'undefined' &&
    'webkitdirectory' in HTMLInputElement.prototype
  );
}

const FILE_INPUT_CLASSES =
  'min-h-11 text-sm text-text file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-4 file:py-2 file:text-sm file:font-medium file:text-text hover:file:bg-surface-muted';

/**
 * Step 2: pick the episode videos — many files and/or whole folders. Only
 * file metadata (name, size, folder path) is read here; nothing is uploaded
 * and no file is opened.
 */
export function MediaStep({
  selectedCount,
  fileStats,
  summary,
  isLocked,
  onAddFiles,
  onClearFiles,
  onBack,
  onNext,
}: MediaStepProps) {
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const filesId = `${baseId}-files`;
  const folderId = `${baseId}-folder`;
  const folderRef = useRef<HTMLInputElement>(null);
  const folderSupported = supportsFolderSelection();

  useEffect(() => {
    // `webkitdirectory` is not a typed React prop; set it on the element.
    folderRef.current?.setAttribute('webkitdirectory', '');
  }, [folderSupported]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (picked.length > 0) onAddFiles(picked);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          tabIndex={-1}
          className="text-lg font-semibold text-text focus:outline-none"
        >
          2. Media
        </h2>
        <p className="max-w-3xl text-sm text-text-secondary">
          Select the episode videos named in <code>video_filename</code>. Files
          are matched by exact name (case-sensitive). If two series use the same
          file name, select a folder where each series&apos; videos sit in a
          folder named after its series ID, e.g. <code>LOVE001/EP01.mp4</code>.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background-elevated p-4">
          <label htmlFor={filesId} className="text-sm font-medium text-text">
            Select video files
          </label>
          <input
            id={filesId}
            type="file"
            multiple
            accept="video/*,.mp4"
            onChange={handleChange}
            disabled={isLocked}
            className={FILE_INPUT_CLASSES}
          />
          <p className="text-xs text-text-muted">
            You can select files several times; each pick is added.
          </p>
        </div>
        {folderSupported ? (
          <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background-elevated p-4">
            <label htmlFor={folderId} className="text-sm font-medium text-text">
              Select folder
            </label>
            <input
              ref={folderRef}
              id={folderId}
              type="file"
              multiple
              onChange={handleChange}
              disabled={isLocked}
              className={FILE_INPUT_CLASSES}
            />
            <p className="text-xs text-text-muted">
              Includes sub-folders. Images are treated as posters and ignored.
            </p>
          </div>
        ) : null}
      </div>

      <p className="text-xs text-text-muted">
        Selected files stay on this computer and are not uploaded in this step.
        They cannot survive a page reload: after a reload, select the same CSV
        and files again — the server recognises the same import and resumes it.
      </p>

      <MatchSummary
        selectedCount={selectedCount}
        fileStats={fileStats}
        summary={summary}
      />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
          <Button
            variant="secondary"
            onClick={onClearFiles}
            disabled={isLocked || selectedCount === 0}
          >
            Clear selected files
          </Button>
        </div>
        <Button onClick={onNext}>Next: validate</Button>
      </div>
    </section>
  );
}

interface MatchSummaryProps {
  selectedCount: number;
  fileStats: FileMatchStats | null;
  summary: LocalImportSummary | null;
}

function MatchSummary({
  selectedCount,
  fileStats,
  summary,
}: MatchSummaryProps) {
  if (!summary || !fileStats) return null;
  const ignored = fileStats.imageFiles + fileStats.ignoredFiles;
  return (
    <div className="flex flex-col gap-2">
      <StatCards
        label="File matching"
        stats={[
          { label: 'Files selected', value: selectedCount },
          { label: 'Episodes', value: summary.episodeCount },
          { label: 'Matched', value: summary.filesMatched, tone: 'success' },
          { label: 'Missing', value: summary.filesMissing, tone: 'warning' },
          { label: 'Ambiguous', value: summary.filesAmbiguous, tone: 'error' },
          {
            label: 'Not in CSV',
            value: fileStats.unreferencedFiles,
            tone: 'warning',
          },
        ]}
      />
      {ignored > 0 ? (
        <p className="text-xs text-text-muted">
          {ignored} image or hidden file(s) ignored.
        </p>
      ) : null}
    </div>
  );
}
