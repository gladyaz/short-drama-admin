import { useId, useMemo } from 'react';
import type { LocalImportModel } from '../../lib/bulk-import/build-manifest';
import {
  countRowStatuses,
  type ValidationRow,
} from '../../lib/bulk-import/validation-rows';
import { Button } from '../ui/Button';
import { IssueList } from './IssueList';
import { RegistrationPanel } from './RegistrationPanel';
import { StatCards } from './StatCards';
import type { RegistrationState } from './useImportRegistration';
import { ValidationTable } from './ValidationTable';

interface ValidationStepProps {
  model: LocalImportModel<File>;
  rows: readonly ValidationRow[];
  registration: RegistrationState;
  batchName: string;
  onBatchNameChange: (name: string) => void;
  onValidate: () => void;
  onBack: () => void;
  onContinue: () => void;
  /** An upload run is in progress (validation must not replace its batch). */
  isLocked?: boolean;
}

/**
 * Step 3: the local summary, the server validation run, and the merged
 * validation table. Before the server has answered, every status is a
 * local prediction; afterwards the server's classification is shown.
 */
export function ValidationStep({
  model,
  rows,
  registration,
  batchName,
  onBatchNameChange,
  onValidate,
  onBack,
  onContinue,
  isLocked = false,
}: ValidationStepProps) {
  const headingId = useId();
  const counts = useMemo(() => countRowStatuses(rows), [rows]);
  const serverChecked = registration.status === 'done';
  const { summary } = model;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          tabIndex={-1}
          className="text-lg font-semibold text-text focus:outline-none"
        >
          3. Validation
        </h2>
        <p className="max-w-3xl text-sm text-text-secondary">
          {serverChecked
            ? 'Results below are the server’s classification of every row.'
            : 'Results below are local checks. The server has the final word — validate with the server once the “must fix” errors are fixed.'}
        </p>
      </div>

      <StatCards
        label="Validation summary"
        stats={[
          { label: 'Series', value: summary.seriesCount },
          { label: 'Episodes', value: summary.episodeCount },
          {
            label: 'Files matched',
            value: summary.filesMatched,
            tone: 'success',
          },
          {
            label: 'Files missing',
            value: summary.filesMissing + summary.filesAmbiguous,
            tone: 'warning',
          },
          { label: 'Rows with errors', value: counts.error, tone: 'error' },
          {
            label: 'Rows with warnings',
            value: counts.warning,
            tone: 'warning',
          },
        ]}
      />

      {model.fileIssues.length > 0 ? (
        <div className="rounded-lg border border-border bg-surface p-4">
          <h3 className="mb-2 text-sm font-medium text-text">CSV file</h3>
          <IssueList issues={model.fileIssues} limit={10} />
        </div>
      ) : null}

      <RegistrationPanel
        state={registration}
        canValidate={model.prepared !== null}
        blockingErrors={summary.blockingErrors}
        batchName={batchName}
        onBatchNameChange={onBatchNameChange}
        onValidate={onValidate}
        onContinue={onContinue}
        isLocked={isLocked}
      />

      <ValidationTable rows={rows} />

      <div className="flex justify-start">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
      </div>
    </section>
  );
}
