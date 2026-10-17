import { useId, type ChangeEvent } from 'react';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import {
  CSV_COLUMN_GUIDE,
  REQUIRED_HEADERS,
  downloadCsvTemplate,
} from '../../lib/bulk-import/csv-template';
import type { ImportIssue } from '../../lib/bulk-import/issues';
import { Button } from '../ui/Button';
import { IssueList } from './IssueList';

export interface LoadedCsv {
  fileName: string;
  seriesCount: number;
  episodeCount: number;
  fileIssues: readonly ImportIssue[];
}

interface MetadataStepProps {
  csv: LoadedCsv | null;
  readError: string | null;
  isReading: boolean;
  isLocked: boolean;
  onSelectCsv: (file: File) => void;
  onNext: () => void;
}

const REQUIRED = new Set<string>(REQUIRED_HEADERS);

/** Step 1: download the template, then pick the filled-in CSV. */
export function MetadataStep({
  csv,
  readError,
  isReading,
  isLocked,
  onSelectCsv,
  onNext,
}: MetadataStepProps) {
  const inputId = useId();
  const headingId = `${inputId}-heading`;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so picking the same (edited) file again still fires `change`.
    event.target.value = '';
    if (file) onSelectCsv(file);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          tabIndex={-1}
          className="text-lg font-semibold text-text focus:outline-none"
        >
          1. Metadata
        </h2>
        <p className="max-w-3xl text-sm text-text-secondary">
          One CSV, one row per episode. Fill the series columns once per series
          (on its first episode); leave them blank to add episodes to a series
          that already exists.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-text">CSV template</span>
          <span className="text-xs text-text-secondary">
            UTF-8 CSV with every supported column and two example rows.
          </span>
        </div>
        <Button variant="secondary" onClick={downloadCsvTemplate}>
          Download CSV template
        </Button>
      </div>

      <details className="rounded-lg border border-border bg-surface p-4 text-sm">
        <summary className="cursor-pointer font-medium text-text">
          Column guide
        </summary>
        <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          {CSV_COLUMN_GUIDE.map((column) => (
            <div key={column.name} className="contents">
              <dt className="font-mono text-xs text-text">
                {column.name}
                {REQUIRED.has(column.name) ? (
                  <span className="text-error"> *</span>
                ) : null}
              </dt>
              <dd className="text-xs text-text-secondary">
                {column.description}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-text-muted">
          * Required column. In Excel, use “Save As → CSV UTF-8”.
        </p>
      </details>

      <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background-elevated p-4">
        <label htmlFor={inputId} className="text-sm font-medium text-text">
          Select CSV
        </label>
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          onChange={handleChange}
          disabled={isLocked || isReading}
          className="min-h-11 text-sm text-text file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-4 file:py-2 file:text-sm file:font-medium file:text-text hover:file:bg-surface-muted"
        />
        {isReading ? (
          <p role="status" className="text-xs text-text-secondary">
            Reading CSV…
          </p>
        ) : null}
        {readError ? (
          <p role="alert" className="text-sm text-error">
            {readError}
          </p>
        ) : null}
        {csv ? <CsvSummary csv={csv} /> : null}
      </div>

      <div className="flex justify-end">
        <Button onClick={onNext} disabled={!csv || csv.episodeCount === 0}>
          Next: select media
        </Button>
      </div>
    </section>
  );
}

function CsvSummary({ csv }: { csv: LoadedCsv }) {
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="text-sm text-text">
        <span className="font-medium">{csv.fileName}</span>:{' '}
        {formatCount(csv.seriesCount)} series with details,{' '}
        {formatCount(csv.episodeCount)} episode rows.
      </p>
      <IssueList issues={csv.fileIssues} limit={10} />
    </div>
  );
}
