import { useEffect, useId, useRef, type ChangeEvent } from 'react';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import {
  FILE_INPUT_CLASSES,
  supportsFolderSelection,
} from './folder-selection';

export interface ReselectSummary {
  matched: number;
  unresolved: number;
}

interface FileReselectProps {
  /** Rows that still need an upload but have no file in this browser. */
  missing: number;
  last: ReselectSummary | null;
  disabled: boolean;
  onFiles: (files: File[]) => void;
}

/**
 * "File required — re-select media". Browser File handles never survive a
 * reload, so rows that still need an upload ask for their files again.
 * Matching reuses UI-1's matcher against the rows' registered names and
 * sizes, for those rows only; nothing is read beyond file metadata.
 */
export function FileReselect({
  missing,
  last,
  disabled,
  onFiles,
}: FileReselectProps) {
  const baseId = useId();
  const folderRef = useRef<HTMLInputElement>(null);
  const folderSupported = supportsFolderSelection();

  useEffect(() => {
    folderRef.current?.setAttribute('webkitdirectory', '');
  }, [folderSupported]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (picked.length > 0) onFiles(picked);
  };

  return (
    <div
      className={`flex flex-col gap-3 rounded-lg border p-4 ${
        missing > 0
          ? 'border-warning/50 bg-warning/10'
          : 'border-border bg-surface'
      }`}
    >
      <div>
        <p
          className={`text-sm font-semibold ${missing > 0 ? 'text-warning' : 'text-text'}`}
        >
          {missing > 0
            ? 'File required — re-select media'
            : 'Files re-selected'}
        </p>
        <p className="mt-1 text-sm text-text-secondary">
          {missing > 0
            ? `${formatCount(missing)} episode(s) still need an upload, but their files are not selected in this browser (selected files do not survive a page reload). Select the same files or folder again; only these rows are matched, by exact name and size.`
            : 'Every episode that still needs an upload has its file selected.'}
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${baseId}-files`}
            className="text-sm font-medium text-text"
          >
            Re-select video files
          </label>
          <input
            id={`${baseId}-files`}
            type="file"
            multiple
            accept="video/*,.mp4"
            onChange={handleChange}
            disabled={disabled}
            className={FILE_INPUT_CLASSES}
          />
        </div>
        {folderSupported ? (
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${baseId}-folder`}
              className="text-sm font-medium text-text"
            >
              Re-select folder
            </label>
            <input
              ref={folderRef}
              id={`${baseId}-folder`}
              type="file"
              multiple
              onChange={handleChange}
              disabled={disabled}
              className={FILE_INPUT_CLASSES}
            />
          </div>
        ) : null}
      </div>
      {disabled ? (
        <p className="text-xs text-text-muted">
          Pause uploads to change the selected files.
        </p>
      ) : null}
      {last ? (
        <p role="status" className="text-sm text-text">
          Matched {formatCount(last.matched)} file(s);{' '}
          {formatCount(last.unresolved)} row(s) still need a file.
        </p>
      ) : null}
    </div>
  );
}
