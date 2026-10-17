import { useId } from 'react';
import type { ImportBatchDto } from '../../lib/api/import-batches';
import type { ReadyGate } from '../../lib/bulk-import/ready-gate';
import { Button } from '../ui/Button';
import { StatCards } from './StatCards';

interface ReadyStepProps {
  batch: ImportBatchDto;
  gate: ReadyGate;
  onBack: () => void;
}

function gateExplanation(gate: ReadyGate): string {
  if (gate.eligible) {
    return 'Every row is registered and none is invalid. Warnings and skipped existing episodes do not block uploading.';
  }
  if (!gate.registrationComplete) {
    return 'Not every row has been registered yet. Go back and retry validation.';
  }
  return 'Correct the CSV (or the selected files), then select them again and validate. A corrected CSV becomes a new batch.';
}

/**
 * Step 4: whether the registered batch may go on to uploading.
 *
 * UI-1 stops here. "Continue to upload" is rendered as the future action
 * boundary but is ALWAYS disabled: nothing on this page prepares uploads,
 * mints upload URLs or sends video bytes.
 */
export function ReadyStep({ batch, gate, onBack }: ReadyStepProps) {
  const headingId = useId();
  const noteId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id={headingId}
          tabIndex={-1}
          className="text-lg font-semibold text-text focus:outline-none"
        >
          4. Ready
        </h2>
        <p className="text-sm text-text-secondary">
          Batch <code className="text-xs text-text">{batch.id}</code>
          {batch.name ? ` · ${batch.name}` : ''} is registered on the server.
        </p>
      </div>

      <div
        role="status"
        className={`rounded-lg border p-4 ${
          gate.eligible
            ? 'border-success/50 bg-success/10'
            : 'border-error/50 bg-error/10'
        }`}
      >
        <p
          className={`text-sm font-semibold ${
            gate.eligible ? 'text-success' : 'text-error'
          }`}
        >
          {gate.eligible
            ? 'Ready for upload'
            : 'Not ready for upload — fix the invalid rows'}
        </p>
        <p className="mt-1 text-sm text-text-secondary">
          {gateExplanation(gate)}
        </p>
      </div>

      <StatCards
        label="Readiness"
        stats={[
          { label: 'New episodes', value: gate.newEpisodes, tone: 'success' },
          { label: 'Skipped (exist)', value: gate.skippedEpisodes },
          { label: 'Invalid series', value: gate.invalidSeries, tone: 'error' },
          {
            label: 'Invalid episodes',
            value: gate.invalidEpisodes,
            tone: 'error',
          },
          {
            label: 'Rows with warnings',
            value: gate.rowsWithWarnings,
            tone: 'warning',
          },
        ]}
      />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="secondary" onClick={onBack}>
          Back to validation
        </Button>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Button disabled aria-describedby={noteId}>
            Continue to upload
          </Button>
          <span id={noteId} className="text-xs text-text-muted">
            Upload step coming next — nothing is uploaded yet.
          </span>
        </div>
      </div>
    </section>
  );
}
