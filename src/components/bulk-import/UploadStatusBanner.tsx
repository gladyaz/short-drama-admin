import type { ReactNode } from 'react';
import type { ImportBatchProgressDto } from '../../lib/api/import-batches';
import { formatCount } from '../../lib/bulk-import/csv-fields';
import type { UploadIssue } from '../../lib/bulk-import/upload-errors';
import type { UploadCounts } from '../../lib/bulk-import/upload-rows';
import type { SessionPhase } from '../../lib/bulk-import/upload-session-types';
import { Button } from '../ui/Button';

interface UploadStatusBannerProps {
  phase: SessionPhase;
  pauseReason: UploadIssue | null;
  online: boolean;
  progress: ImportBatchProgressDto | null;
  counts: UploadCounts;
  onRetryFailed: () => void;
}

/**
 * The one headline state of the upload step, in priority order: network
 * down, session paused for a reason, import complete (only when the server
 * says `ingestionComplete`), uploads done with processing still running, or
 * rows needing attention. "Ready" always means processing complete —
 * nothing here is ever published.
 */
export function UploadStatusBanner({
  phase,
  pauseReason,
  online,
  progress,
  counts,
  onRetryFailed,
}: UploadStatusBannerProps) {
  if (!online) {
    return (
      <Banner tone="error" role="alert" title="Network interrupted">
        {phase === 'idle'
          ? 'You are offline. Uploads can start once the connection is back.'
          : 'Uploads are paused and no new upload starts. Everything already sent is kept. Resume once you are back online.'}
      </Banner>
    );
  }
  if (phase === 'paused' && pauseReason) {
    return (
      <Banner tone="error" role="alert" title="Uploads paused">
        {pauseReason.message}{' '}
        <code className="text-xs text-text-muted">{pauseReason.code}</code>
      </Banner>
    );
  }
  if (progress?.ingestionComplete) {
    const { summary } = progress;
    return (
      <Banner tone="success" title="Bulk import complete">
        {formatCount(summary.ready)} ready (processing complete),{' '}
        {formatCount(summary.skippedExists)} skipped existing,{' '}
        {formatCount(summary.failed)} failed. Nothing has been published.
      </Banner>
    );
  }
  const uploadsDone =
    phase !== 'idle' &&
    counts.needs_upload === 0 &&
    counts.uploading === 0 &&
    counts.failed === 0;
  if (uploadsDone && counts.processing > 0) {
    return (
      <Banner tone="neutral" title="Uploads complete — processing videos">
        {formatCount(counts.processing)} video(s) are being processed on the
        server. You can leave this page; processing continues.
      </Banner>
    );
  }
  if (counts.failed > 0 && phase !== 'running') {
    return (
      <Banner
        tone="warning"
        title={`${formatCount(counts.failed)} episode(s) need attention`}
      >
        <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>
            The rest of the import is unaffected. Retry them, or re-select media
            for rows that need a file.
          </span>
          <Button size="sm" variant="secondary" onClick={onRetryFailed}>
            Retry failed ({formatCount(counts.failed)})
          </Button>
        </span>
      </Banner>
    );
  }
  return null;
}

const TONES = {
  error: 'border-error/50 bg-error/10 text-error',
  warning: 'border-warning/50 bg-warning/10 text-warning',
  success: 'border-success/50 bg-success/10 text-success',
  neutral: 'border-border bg-surface text-text',
} as const;

interface BannerProps {
  tone: keyof typeof TONES;
  role?: 'alert';
  title: string;
  children: ReactNode;
}

function Banner({ tone, role, title, children }: BannerProps) {
  return (
    <div role={role} className={`rounded-lg border p-4 ${TONES[tone]}`}>
      <p className="text-sm font-semibold">{title}</p>
      <div className="mt-1 text-sm text-text-secondary">{children}</div>
    </div>
  );
}
