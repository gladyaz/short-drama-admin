import { useId } from 'react';
import { MAX_IMPORT_BATCH_NAME_LENGTH } from '../../lib/bulk-import/contract';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import type { RegistrationProgress } from '../../lib/bulk-import/registration';
import { Button } from '../ui/Button';
import type { RegistrationState } from './useImportRegistration';

interface RegistrationPanelProps {
  state: RegistrationState;
  /** A manifest exists (no blocking local issue). */
  canValidate: boolean;
  blockingErrors: number;
  batchName: string;
  onBatchNameChange: (name: string) => void;
  onValidate: () => void;
  onContinue: () => void;
  /** An upload run is in progress: re-validating must not replace its batch. */
  isLocked?: boolean;
}

/**
 * The server-validation control: an optional batch name, the "Validate with
 * server" action, live progress (announced politely to assistive tech), and
 * a recoverable error with "Retry validation".
 */
export function RegistrationPanel({
  state,
  canValidate,
  blockingErrors,
  batchName,
  onBatchNameChange,
  onValidate,
  onContinue,
  isLocked = false,
}: RegistrationPanelProps) {
  const nameId = useId();
  const isRunning = state.status === 'running';

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-md flex-1 flex-col gap-1">
          <label htmlFor={nameId} className="text-sm font-medium text-text">
            Batch name <span className="text-text-muted">(optional)</span>
          </label>
          <input
            id={nameId}
            type="text"
            value={batchName}
            maxLength={MAX_IMPORT_BATCH_NAME_LENGTH}
            onChange={(event) => onBatchNameChange(event.target.value)}
            disabled={isRunning || isLocked}
            placeholder="e.g. October drop"
            className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-text placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
        <ActionButton
          state={state}
          canValidate={canValidate && !isLocked}
          onValidate={onValidate}
          onContinue={onContinue}
        />
      </div>

      {isLocked && state.status !== 'done' ? (
        <p className="text-sm text-text-secondary">
          Uploads for this batch are in progress (or paused). Validation is
          unavailable until they finish.
        </p>
      ) : null}

      {!canValidate ? (
        <p className="text-sm text-warning">
          Fix the {formatCount(blockingErrors)} error(s) marked “must fix” below
          before validating with the server. Nothing has been sent yet.
        </p>
      ) : null}

      {/* Detailed progress is visual only: it changes on every chunk, which
          would flood a screen reader on a 20,000-episode run. */}
      <div className="text-sm text-text">
        <StatusLine state={state} />
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {phaseAnnouncement(state)}
      </div>

      {state.status === 'failed' ? (
        <div role="alert" className="flex flex-col gap-1 text-sm text-error">
          <span>
            Validation stopped: {state.error.message}{' '}
            <code className="text-xs text-text-muted">{state.error.code}</code>
          </span>
          <span className="text-xs text-text-secondary">
            {state.error.retryable
              ? 'Rows the server already received are kept; retrying resends only identical data.'
              : 'Retrying will not help; this needs engineering attention.'}
          </span>
        </div>
      ) : null}
    </div>
  );
}

interface ActionButtonProps {
  state: RegistrationState;
  canValidate: boolean;
  onValidate: () => void;
  onContinue: () => void;
}

function ActionButton({
  state,
  canValidate,
  onValidate,
  onContinue,
}: ActionButtonProps) {
  if (state.status === 'done') {
    return <Button onClick={onContinue}>Next: review readiness</Button>;
  }
  if (state.status === 'failed') {
    return (
      <Button
        onClick={onValidate}
        disabled={!canValidate || !state.error.retryable}
      >
        Retry validation
      </Button>
    );
  }
  return (
    <Button
      onClick={onValidate}
      disabled={!canValidate || state.status === 'running'}
    >
      {state.status === 'running' ? 'Validating…' : 'Validate with server'}
    </Button>
  );
}

function StatusLine({ state }: { state: RegistrationState }) {
  if (state.status === 'idle') {
    return (
      <span className="text-text-secondary">
        The server checks every row against the live catalog. It stores the
        manifest only — nothing is created, uploaded or published.
      </span>
    );
  }
  if (state.status === 'running') {
    return <span>{describeProgress(state.progress)}</span>;
  }
  if (state.status === 'failed') {
    return null;
  }
  const { batch, created } = state.result;
  return (
    <span>
      {created ? 'New batch created' : 'Existing batch resumed'} (
      <code className="text-xs">{batch.id}</code>
      ). The server checked {formatCount(batch.registeredSeries)} series and{' '}
      {formatCount(batch.registeredEpisodes)} episode rows.
    </span>
  );
}

/** One announcement per phase change — never per chunk or page. */
function phaseAnnouncement(state: RegistrationState): string {
  if (state.status === 'done') {
    return state.result.created
      ? 'Server validation complete. New batch created.'
      : 'Server validation complete. Existing batch resumed.';
  }
  if (state.status !== 'running') return '';
  switch (state.progress?.phase) {
    case undefined:
    case 'creating':
      return 'Validating with the server…';
    case 'series':
      return 'Registering series…';
    case 'episodes':
      return 'Registering episodes…';
    case 'loading-results':
      return 'Loading server results…';
    case 'done':
      return '';
  }
}

function describeProgress(progress: RegistrationProgress | null): string {
  if (!progress) return 'Computing manifest fingerprint…';
  switch (progress.phase) {
    case 'creating':
      return 'Creating or resuming the import batch…';
    case 'series':
      return `Registering series: ${progress.series.done}/${progress.series.total} chunks`;
    case 'episodes':
      return `Registering episodes: ${progress.episodes.done}/${progress.episodes.total} chunks`;
    case 'loading-results':
      return `Loading server results: ${formatCount(progress.itemsLoaded)}/${formatCount(progress.itemsTotal)} rows`;
    case 'done':
      return 'Server validation complete.';
  }
}
