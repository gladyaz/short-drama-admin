import { useEffect, useId, useRef } from 'react';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import type { ReadyGate } from '../../lib/bulk-import/ready-gate';
import { Button } from '../ui/Button';

export interface UploadPlanSummary {
  totalEpisodes: number;
  toUpload: number;
  withFile: number;
  missingFile: number;
  skipped: number;
  alreadyUploaded: number;
  warnings: number;
}

interface UploadStartPanelProps {
  gate: ReadyGate;
  plan: UploadPlanSummary;
  confirming: boolean;
  /** Browser connectivity: nothing can start offline. */
  online: boolean;
  onContinue: () => void;
  onCancel: () => void;
  onStart: () => void;
}

/**
 * The pre-start state of the upload step: the Ready gate, then a short
 * confirmation summary before any upload link is requested. Nothing is
 * prepared or uploaded until "Start upload".
 */
export function UploadStartPanel({
  gate,
  plan,
  confirming,
  online,
  onContinue,
  onCancel,
  onStart,
}: UploadStartPanelProps) {
  const startNoteId = useId();
  const confirmHeadingRef = useRef<HTMLParagraphElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(confirming);
  // Continue / Not now replace the focused button: move focus to what
  // replaced it instead of letting it fall back to <body>.
  useEffect(() => {
    if (wasConfirming.current === confirming) return;
    wasConfirming.current = confirming;
    (confirming ? confirmHeadingRef : continueRef).current?.focus();
  }, [confirming]);
  if (!gate.eligible) {
    return (
      <div className="rounded-lg border border-error/50 bg-error/10 p-4">
        <p className="text-sm font-semibold text-error">
          Not ready for upload — fix the invalid rows
        </p>
        <p className="mt-1 text-sm text-text-secondary">
          {gate.registrationComplete
            ? `${formatCount(gate.invalidSeries)} invalid series and ${formatCount(gate.invalidEpisodes)} invalid episodes. Correct the CSV (or files) and validate again.`
            : 'Not every row is registered yet. Go back and retry validation.'}
        </p>
      </div>
    );
  }

  if (plan.toUpload === 0) {
    return (
      <div className="rounded-lg border border-success/50 bg-success/10 p-4">
        <p className="text-sm font-semibold text-success">Nothing to upload</p>
        <p className="mt-1 text-sm text-text-secondary">
          Every episode is already uploaded, processing, ready or skipped.
        </p>
      </div>
    );
  }

  if (!confirming) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-success/50 bg-success/10 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-success">Ready for upload</p>
          <p className="mt-1 text-sm text-text-secondary">
            {formatCount(plan.toUpload)} episode(s) to upload. Warnings and
            skipped existing episodes do not block uploading.
          </p>
        </div>
        <Button ref={continueRef} onClick={onContinue}>
          Continue to upload
        </Button>
      </div>
    );
  }

  const startBlocker =
    plan.withFile === 0
      ? 'No file is selected for these episodes yet — use “Re-select media” below first.'
      : !online
        ? 'You are offline. Uploads can start once the connection is back.'
        : null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <p
        ref={confirmHeadingRef}
        tabIndex={-1}
        className="text-sm font-semibold text-text focus:outline-none"
      >
        Confirm upload
      </p>
      <dl
        aria-label="Upload plan"
        className="grid grid-cols-[1fr_max-content] gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_max-content]"
      >
        <SummaryRow label="Total episodes" value={plan.totalEpisodes} />
        <SummaryRow label="Episodes to upload" value={plan.toUpload} />
        <SummaryRow label="Files selected for them" value={plan.withFile} />
        <SummaryRow label="Still need a file" value={plan.missingFile} />
        <SummaryRow label="Skipped (already exist)" value={plan.skipped} />
        <SummaryRow
          label="Already uploaded, processing or ready"
          value={plan.alreadyUploaded}
        />
        <SummaryRow label="Rows with warnings" value={plan.warnings} />
      </dl>
      <p className="text-xs text-text-muted">
        Videos go directly from this browser to storage, then are processed on
        the server. Nothing is published.
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Not now
        </Button>
        <Button
          onClick={onStart}
          disabled={startBlocker !== null}
          aria-describedby={startBlocker ? startNoteId : undefined}
        >
          Start upload
        </Button>
      </div>
      {startBlocker ? (
        <p id={startNoteId} className="text-xs text-warning">
          {startBlocker}
        </p>
      ) : null}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="contents">
      <dt className="text-text-secondary">{label}</dt>
      <dd className="tabular-nums text-text">{formatCount(value)}</dd>
    </div>
  );
}
