import { useEffect, useRef, useState } from 'react';
import type { LocalFileLike } from '../../lib/bulk-import/file-matching';
import { uploadIssue } from '../../lib/bulk-import/upload-errors';
import type { ServerEpisodeRow } from '../../lib/bulk-import/upload-plan';
import { UploadSession } from '../../lib/bulk-import/upload-session';
import type {
  SessionSnapshot,
  UploadSessionOptions,
} from '../../lib/bulk-import/upload-session-types';
import type { UploadAdapter } from '../../lib/upload/upload-adapter';
import { XhrUploadAdapter } from '../../lib/upload/xhr-upload-adapter';

/** Test seams: the transport, API, pacing and clock an upload session uses. */
export type UploadSessionOverrides = Partial<
  Pick<
    UploadSessionOptions,
    'api' | 'limiter' | 'wait' | 'now' | 'concurrency' | 'snapshotThrottleMs'
  >
> & { adapter?: UploadAdapter };

interface UseUploadSessionParams {
  batchId: string;
  fileFor: (rowRef: number) => LocalFileLike | undefined;
  rowFor: (rowRef: number) => ServerEpisodeRow | undefined;
  overrides?: UploadSessionOverrides;
}

export interface UseUploadSession {
  session: UploadSession | null;
  snapshot: SessionSnapshot | null;
  online: boolean;
}

interface SessionState {
  session: UploadSession;
  snapshot: SessionSnapshot;
}

/**
 * Owns one {@link UploadSession} per batch for the life of the upload step.
 *
 * - Created inside an effect (and disposed in its cleanup), so StrictMode's
 *   double mount can never leave a disposed session in use.
 * - Uses the existing `XhrUploadAdapter` (direct browser → R2 PUT).
 * - Going offline pauses the session (no new uploads start; active PUTs
 *   stop); the operator resumes when back online.
 * - While uploads run, the browser warns before the tab is closed.
 * - The snapshot is already throttled by the session, so React re-renders
 *   a few times per second at most — never per XHR progress event.
 */
export function useUploadSession({
  batchId,
  fileFor,
  rowFor,
  overrides,
}: UseUploadSessionParams): UseUploadSession {
  const [state, setState] = useState<SessionState | null>(null);
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const lookups = useRef({ fileFor, rowFor });
  const overridesRef = useRef(overrides);
  useEffect(() => {
    lookups.current = { fileFor, rowFor };
    overridesRef.current = overrides;
  });

  useEffect(() => {
    const { adapter, ...rest } = overridesRef.current ?? {};
    const session = new UploadSession({
      ...rest,
      batchId,
      adapter: adapter ?? new XhrUploadAdapter(),
      fileFor: (rowRef) => lookups.current.fileFor(rowRef),
      rowFor: (rowRef) => lookups.current.rowFor(rowRef),
    });
    const update = () => setState({ session, snapshot: session.getSnapshot() });
    update();
    const unsubscribe = session.subscribe(update);
    return () => {
      unsubscribe();
      session.dispose();
    };
  }, [batchId]);

  const session = state?.session ?? null;
  useEffect(() => {
    if (!session) return undefined;
    const goOffline = () => {
      setOnline(false);
      session.pause(uploadIssue('NETWORK_ERROR'));
    };
    const goOnline = () => setOnline(true);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, [session]);

  const isRunning = state?.snapshot.phase === 'running';
  useEffect(() => {
    if (!isRunning) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isRunning]);

  return { session, snapshot: state?.snapshot ?? null, online };
}
