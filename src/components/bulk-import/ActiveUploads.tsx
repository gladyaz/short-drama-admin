import { useEffect, useState } from 'react';
import type { ServerEpisodeRow } from '../../lib/bulk-import/upload-plan';
import type { UploadSession } from '../../lib/bulk-import/upload-session';
import type { ActiveUpload } from '../../lib/bulk-import/upload-session-types';
import { formatBytes } from '../../lib/bulk-import/validation-rows';

/** How often live byte progress is sampled from the session. */
export const PROGRESS_SAMPLE_MS = 500;

interface ActiveUploadsProps {
  session: UploadSession;
  running: boolean;
  sessionBytes: number;
  rowFor: (rowRef: number) => ServerEpisodeRow | undefined;
}

interface Sample {
  active: ActiveUpload[];
  transferred: number;
}

function percentOf(loaded: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
}

/**
 * Live transfer progress: the (≤ 3) files currently uploading, plus the
 * bytes this browser session has sent. Sampled from the session on a
 * timer — XHR progress events never reach React directly, and only these
 * few rows re-render. Not announced to screen readers (that would be a
 * flood); phase changes are announced by the upload step.
 */
export function ActiveUploads({
  session,
  running,
  sessionBytes,
  rowFor,
}: ActiveUploadsProps) {
  const [sample, setSample] = useState<Sample>(() => ({
    active: session.getActiveUploads(),
    transferred: session.getTransferredBytes(),
  }));

  useEffect(() => {
    const read = () =>
      setSample({
        active: session.getActiveUploads(),
        transferred: session.getTransferredBytes(),
      });
    read();
    if (!running) return undefined;
    const timer = setInterval(read, PROGRESS_SAMPLE_MS);
    return () => clearInterval(timer);
  }, [session, running]);

  if (sessionBytes === 0) return null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-col gap-1">
        <div className="flex justify-between gap-2 text-sm text-text">
          <span className="font-medium">Upload transfer (this browser)</span>
          <span className="tabular-nums text-text-secondary">
            {formatBytes(sample.transferred)} / {formatBytes(sessionBytes)}
          </span>
        </div>
        <progress
          className="h-2 w-full accent-primary"
          max={100}
          value={percentOf(sample.transferred, sessionBytes)}
          aria-label="Upload transfer"
        />
        <p className="text-xs text-text-muted">
          Bytes sent to storage only. Video processing happens on the server
          afterwards and is tracked separately.
        </p>
      </div>
      {sample.active.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Uploading now">
          {sample.active.map((upload) => {
            const row = rowFor(upload.rowRef);
            const percent = percentOf(upload.loadedBytes, upload.totalBytes);
            const label = row
              ? `${row.seriesId} · Ep ${row.episodeNumber} · ${row.sourceFilename}`
              : `Row ${upload.rowRef}`;
            return (
              <li key={upload.rowRef} className="flex flex-col gap-1">
                <div className="flex justify-between gap-2 text-xs text-text">
                  <span className="truncate">{label}</span>
                  <span className="shrink-0 tabular-nums text-text-secondary">
                    {percent}% · {formatBytes(upload.loadedBytes)} of{' '}
                    {formatBytes(upload.totalBytes)}
                  </span>
                </div>
                <progress
                  className="h-1.5 w-full accent-primary"
                  max={100}
                  value={percent}
                  aria-label={`Uploading ${row?.sourceFilename ?? upload.rowRef}`}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
