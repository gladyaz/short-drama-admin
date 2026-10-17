import { useId, useMemo, useState } from 'react';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import {
  countRowStatuses,
  DEFAULT_ROW_FILTERS,
  filterRows,
  type KindFilter,
  type RowFilters,
  type RowStatus,
  type StatusFilter,
  type ValidationRow,
} from '../../lib/bulk-import/validation-rows';
import { Button } from '../ui/Button';
import { IssueList } from './IssueList';

export const VALIDATION_PAGE_SIZE = 50;

const STATUS_FILTERS: readonly { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'error', label: 'Errors' },
  { id: 'warning', label: 'Warnings' },
  { id: 'ready', label: 'Ready' },
  { id: 'skipped', label: 'Skipped' },
];

const STATUS_CHIP: Record<RowStatus, { label: string; className: string }> = {
  error: { label: 'Error', className: 'border-error/50 text-error' },
  warning: { label: 'Warning', className: 'border-warning/50 text-warning' },
  ready: { label: 'Ready', className: 'border-success/50 text-success' },
  skipped: {
    label: 'Skipped',
    className: 'border-border text-text-secondary',
  },
};

const DISPOSITION_LABEL: Record<string, string> = {
  will_create: 'Will be created',
  existing: 'Existing series',
  skipped_exists: 'Already exists, skipped',
  invalid: 'Invalid',
};

const CONTROL_CLASSES =
  'min-h-11 rounded-md border border-border bg-background px-3 text-sm text-text placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

interface ValidationTableProps {
  rows: readonly ValidationRow[];
}

/**
 * The searchable, filterable validation table. Only one page of rows
 * ({@link VALIDATION_PAGE_SIZE}) is ever in the DOM, so a 20,000-episode
 * manifest renders as fast as a 20-episode one.
 */
export function ValidationTable({ rows }: ValidationTableProps) {
  const baseId = useId();
  const [filters, setFilters] = useState<RowFilters>(DEFAULT_ROW_FILTERS);
  const [page, setPage] = useState(0);

  const counts = useMemo(() => countRowStatuses(rows), [rows]);
  const filtered = useMemo(() => filterRows(rows, filters), [rows, filters]);
  const pageCount = Math.max(
    1,
    Math.ceil(filtered.length / VALIDATION_PAGE_SIZE),
  );
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * VALIDATION_PAGE_SIZE;
  const visible = filtered.slice(start, start + VALIDATION_PAGE_SIZE);

  const updateFilters = (patch: Partial<RowFilters>) => {
    setFilters((previous) => ({ ...previous, ...patch }));
    setPage(0);
  };
  const countFor = (status: StatusFilter) =>
    status === 'all' ? rows.length : counts[status];
  const rangeLabel =
    filtered.length === 0
      ? 'No rows'
      : `Rows ${formatCount(start + 1)}–${formatCount(start + visible.length)} of ${formatCount(filtered.length)}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div
          role="group"
          aria-label="Filter by status"
          className="flex flex-wrap gap-2"
        >
          {STATUS_FILTERS.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant={filters.status === option.id ? 'primary' : 'secondary'}
              aria-pressed={filters.status === option.id}
              onClick={() => updateFilters({ status: option.id })}
            >
              {option.label} ({formatCount(countFor(option.id))})
            </Button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${baseId}-kind`}
              className="text-xs text-text-secondary"
            >
              Type
            </label>
            <select
              id={`${baseId}-kind`}
              value={filters.kind}
              onChange={(event) =>
                updateFilters({ kind: event.target.value as KindFilter })
              }
              className={CONTROL_CLASSES}
            >
              <option value="all">Series and episodes</option>
              <option value="series">Series</option>
              <option value="episode">Episodes</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${baseId}-search`}
              className="text-xs text-text-secondary"
            >
              Search
            </label>
            <input
              id={`${baseId}-search`}
              type="search"
              value={filters.search}
              placeholder="Series ID, title or file"
              onChange={(event) =>
                updateFilters({ search: event.target.value })
              }
              className={CONTROL_CLASSES}
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Bulk import validation results, {formatCount(filtered.length)} rows
          </caption>
          <thead className="bg-surface text-xs uppercase tracking-wide text-text-secondary">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Type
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
                Status
              </th>
              <th scope="col" className="w-[40%] px-3 py-2 font-medium">
                Issues
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <ValidationTableRow key={row.id} row={row} />
            ))}
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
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
        <span aria-live="polite">{rangeLabel}</span>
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

function linesLabel(lines: readonly number[]): string {
  if (lines.length > 3) return `Lines ${lines.slice(0, 3).join(', ')}…`;
  return `${lines.length > 1 ? 'Lines' : 'Line'} ${lines.join(', ')}`;
}

function ValidationTableRow({ row }: { row: ValidationRow }) {
  const chip = STATUS_CHIP[row.status];
  const disposition = row.disposition
    ? (DISPOSITION_LABEL[row.disposition] ?? row.disposition)
    : 'Not checked by server yet';
  const fileTone =
    row.fileState === 'missing' || row.fileState === 'ambiguous'
      ? 'text-warning'
      : 'text-text-muted';

  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-2">
        <div className="font-medium text-text">
          {row.kind === 'series' ? 'Series' : 'Episode'}
        </div>
        <div className="text-xs text-text-muted">{linesLabel(row.lines)}</div>
      </td>
      <td className="px-3 py-2">
        <div className="break-all font-mono text-xs text-text">
          {row.seriesId || '—'}
        </div>
        {row.kind === 'series' ? (
          <div className="text-xs text-text-secondary">{row.title}</div>
        ) : null}
      </td>
      <td className="px-3 py-2">
        {row.kind === 'episode' ? (
          <>
            <div className="text-text">{row.episodeLabel || '—'}</div>
            <div className="text-xs text-text-secondary">{row.title}</div>
          </>
        ) : (
          <span className="text-text-muted">—</span>
        )}
      </td>
      <td className="px-3 py-2">
        <div className="break-all text-xs text-text">{row.fileName ?? '—'}</div>
        {row.fileDetail ? (
          <div className={`text-xs ${fileTone}`}>{row.fileDetail}</div>
        ) : null}
      </td>
      <td className="px-3 py-2">
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${chip.className}`}
        >
          {chip.label}
        </span>
        <div className="mt-1 text-xs text-text-muted">{disposition}</div>
      </td>
      <td className="px-3 py-2">
        <IssueList issues={row.issues} limit={4} />
      </td>
    </tr>
  );
}
