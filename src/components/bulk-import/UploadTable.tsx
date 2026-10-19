import { useEffect, useId, useMemo, useState } from 'react';
import type { ImportIngestionState } from '../../lib/api/import-batches';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import {
  filterUploadRows,
  type UploadCategory,
  type UploadCounts,
  type UploadFilter,
  type UploadRowView,
} from '../../lib/bulk-import/upload-rows';
import type { LocalUploadStatus } from '../../lib/bulk-import/upload-session-types';
import { formatBytes } from '../../lib/bulk-import/validation-rows';
import { Button } from '../ui/Button';

export const UPLOAD_PAGE_SIZE = 50;

const FILTERS: readonly { id: UploadFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'needs_upload', label: 'Needs upload' },
  { id: 'uploading', label: 'Uploading' },
  { id: 'processing', label: 'Processing' },
  { id: 'ready', label: 'Ready' },
  { id: 'failed', label: 'Failed' },
  { id: 'skipped', label: 'Skipped' },
];

const CATEGORY_CHIP: Record<UploadCategory, { label: string; tone: string }> = {
  needs_upload: {
    label: 'Needs upload',
    tone: 'border-border text-text-secondary',
  },
  uploading: { label: 'Uploading', tone: 'border-primary/50 text-primary' },
  processing: {
    label: 'Processing',
    tone: 'border-warning/50 text-warning',
  },
  ready: { label: 'Ready', tone: 'border-success/50 text-success' },
  failed: { label: 'Failed', tone: 'border-error/50 text-error' },
  skipped: { label: 'Skipped', tone: 'border-border text-text-muted' },
  invalid: { label: 'Invalid', tone: 'border-error/50 text-error' },
};

const LOCAL_LABEL: Record<LocalUploadStatus, string> = {
  queued: 'Queued',
  preparing: 'Getting upload link',
  uploading: 'Uploading',
  completing: 'Confirming upload',
  processing: 'Uploaded',
  skipped: 'Not needed',
  paused: 'Paused',
  error: 'Failed',
};

const SERVER_LABEL: Record<ImportIngestionState, string> = {
  invalid: 'Invalid',
  skipped_exists: 'Already exists',
  not_prepared: 'Not uploaded',
  awaiting_upload: 'Awaiting upload',
  processing: 'Processing',
  ready: 'Processing complete',
  failed: 'Processing failed',
};

interface UploadTableProps {
  rows: readonly UploadRowView[];
  counts: UploadCounts;
  onRetry: (rowRefs: number[]) => void;
  /** The canonical rowRef span on screen, for targeted server refreshes. */
  onVisibleRange?: (fromRowRef: number, toRowRef: number) => void;
  /** Uploads have been started; before that only Retry (not Upload) acts. */
  canStartRows: boolean;
  disabled?: boolean;
}

/**
 * The upload-stage table: one page of rows at a time (never thousands of
 * live progress bars), with status filters, search, selection and
 * per-row or selected Retry. Byte progress lives in `ActiveUploads`.
 */
export function UploadTable({
  rows,
  counts,
  onRetry,
  onVisibleRange,
  canStartRows,
  disabled = false,
}: UploadTableProps) {
  const baseId = useId();
  const startNoteId = `${baseId}-start-note`;
  const retryNoteId = `${baseId}-retry-note`;
  const [filter, setFilter] = useState<UploadFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<number>>(
    () => new Set(),
  );

  const filtered = useMemo(
    () => filterUploadRows(rows, filter, search),
    [rows, filter, search],
  );
  // Selectable = an action would actually do something now: before the
  // upload run starts, rows that only need an upload are not actionable.
  const retryable = useMemo(
    () =>
      new Set(
        rows
          .filter((row) => isActionable(row, canStartRows))
          .map((r) => r.rowRef),
      ),
    [rows, canStartRows],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / UPLOAD_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * UPLOAD_PAGE_SIZE;
  const visible = filtered.slice(start, start + UPLOAD_PAGE_SIZE);
  const first = visible[0]?.rowRef;
  const last = visible[visible.length - 1]?.rowRef;

  useEffect(() => {
    if (first !== undefined && last !== undefined) {
      onVisibleRange?.(first, last);
    }
  }, [first, last, onVisibleRange]);

  const selectedRetryable = [...selected].filter((r) => retryable.has(r));
  const countFor = (id: UploadFilter) =>
    id === 'all' ? rows.length : counts[id];
  const rangeLabel =
    filtered.length === 0
      ? 'No rows'
      : `Rows ${formatCount(start + 1)}–${formatCount(start + visible.length)} of ${formatCount(filtered.length)}`;

  const toggle = (rowRef: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(rowRef)) next.delete(rowRef);
      else next.add(rowRef);
      return next;
    });

  const retrySelected = () => {
    onRetry(selectedRetryable);
    setSelected(new Set());
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div
          role="group"
          aria-label="Filter uploads by status"
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant={filter === option.id ? 'primary' : 'secondary'}
              aria-pressed={filter === option.id}
              onClick={() => {
                setFilter(option.id);
                setPage(0);
              }}
            >
              {option.label} ({formatCount(countFor(option.id))})
            </Button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${baseId}-search`}
              className="text-xs text-text-secondary"
            >
              Search uploads
            </label>
            <input
              id={`${baseId}-search`}
              type="search"
              value={search}
              placeholder="Series ID, title or file"
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
              className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-text placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Button
              variant="secondary"
              onClick={retrySelected}
              disabled={disabled || selectedRetryable.length === 0}
              aria-describedby={retryNoteId}
            >
              Retry selected ({formatCount(selectedRetryable.length)})
            </Button>
            <span id={retryNoteId} className="text-xs text-text-muted">
              {selectedRetryable.length === 0
                ? 'Tick failed rows to retry them together.'
                : 'Retries only the ticked rows.'}
            </span>
          </div>
        </div>
      </div>
      {!canStartRows ? (
        <p id={startNoteId} className="text-xs text-text-muted">
          Uploads begin from “Start upload” above; per-row Upload is available
          once the run has started.
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Upload status, {formatCount(filtered.length)} rows
          </caption>
          <thead className="bg-surface text-xs uppercase tracking-wide text-text-secondary">
            <tr>
              <th scope="col" className="w-10 px-3 py-2 font-medium">
                <span className="sr-only">Select</span>
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Series
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Episode
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                File
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Upload
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Processing
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <UploadTableRow
                key={row.rowRef}
                row={row}
                actionable={retryable.has(row.rowRef)}
                selected={selected.has(row.rowRef)}
                onToggle={toggle}
                onRetry={onRetry}
                disabled={disabled}
                startNoteId={canStartRows ? undefined : startNoteId}
              />
            ))}
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-3 py-6 text-center text-text-secondary"
                >
                  No rows match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2 text-sm text-text-secondary sm:flex-row sm:items-center sm:justify-between">
        <span>{rangeLabel}</span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setPage(currentPage - 1)}
            disabled={currentPage === 0}
          >
            Previous page
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setPage(currentPage + 1)}
            disabled={currentPage >= pageCount - 1}
          >
            Next page
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Whether an action on the row does something right now. */
function isActionable(row: UploadRowView, canStartRows: boolean): boolean {
  if (!row.retryable) return false;
  const uploadOnly =
    row.category === 'needs_upload' && row.local?.status !== 'error';
  return canStartRows || !uploadOnly;
}

interface UploadTableRowProps {
  row: UploadRowView;
  actionable: boolean;
  selected: boolean;
  onToggle: (rowRef: number) => void;
  onRetry: (rowRefs: number[]) => void;
  disabled: boolean;
  /** Set while per-row Upload is unavailable (before the run starts). */
  startNoteId?: string;
}

function fileNote(row: UploadRowView): string {
  const size = row.sizeBytes !== null ? formatBytes(row.sizeBytes) : '—';
  if (row.category !== 'needs_upload') return size;
  return `${size} · ${row.hasFile ? 'file selected' : 'no file selected'}`;
}

function UploadTableRow({
  row,
  actionable,
  selected,
  onToggle,
  onRetry,
  disabled,
  startNoteId,
}: UploadTableRowProps) {
  const chip = CATEGORY_CHIP[row.category];
  const label = `${row.seriesId} episode ${row.episodeNumber}`;
  const action =
    row.category === 'needs_upload' && row.local?.status !== 'error'
      ? 'Upload'
      : 'Retry';

  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2">
        {actionable ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggle(row.rowRef)}
            aria-label={`Select ${label}`}
            className="h-4 w-4 accent-primary"
          />
        ) : null}
      </td>
      <td className="break-all px-3 py-2 font-mono text-xs text-text">
        {row.seriesId}
      </td>
      <td className="px-3 py-2">
        <div className="text-text">{row.episodeNumber}</div>
        <div className="text-xs text-text-secondary">{row.title}</div>
      </td>
      <td className="px-3 py-2">
        <div className="break-all text-xs text-text">{row.sourceFilename}</div>
        <div className="text-xs text-text-muted">{fileNote(row)}</div>
      </td>
      <td className="px-3 py-2 text-xs text-text">
        {row.local ? LOCAL_LABEL[row.local.status] : '—'}
      </td>
      <td className="px-3 py-2 text-xs text-text">
        {SERVER_LABEL[row.server]}
      </td>
      <td className="px-3 py-2">
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${chip.tone}`}
        >
          {chip.label}
        </span>
        {row.issue ? (
          <div className="mt-1 max-w-xs text-xs text-text-secondary">
            {row.issue.message}{' '}
            <code className="text-[11px] text-text-muted">
              {row.issue.code}
            </code>
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2">
        {row.retryable ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onRetry([row.rowRef])}
            // Never shown as actionable while it would do nothing.
            disabled={disabled || !actionable}
            aria-label={`${action} ${label}`}
            aria-describedby={actionable ? undefined : startNoteId}
          >
            {action}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}
