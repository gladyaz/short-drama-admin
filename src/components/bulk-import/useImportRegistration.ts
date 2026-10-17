import { useCallback, useEffect, useRef, useState } from 'react';
import {
  manifestHashOf,
  type PreparedManifest,
} from '../../lib/bulk-import/build-manifest';
import {
  RegistrationError,
  runRegistration,
  type RegistrationOptions,
  type RegistrationProgress,
  type RegistrationResult,
} from '../../lib/bulk-import/registration';

/**
 * Drives one server validation run (create/resume → register → load
 * results) for the current manifest, and exposes its state to the wizard.
 *
 * The run is aborted when the manifest changes (`reset`) or the page
 * unmounts, so a stale run can never overwrite newer state. While a run is
 * in flight the browser warns before the tab is closed or reloaded.
 */

export type RegistrationState =
  | { status: 'idle' }
  | {
      status: 'running';
      manifestHash: string | null;
      progress: RegistrationProgress | null;
    }
  | {
      status: 'failed';
      manifestHash: string | null;
      progress: RegistrationProgress | null;
      error: RegistrationError;
    }
  | {
      status: 'done';
      manifestHash: string;
      progress: RegistrationProgress | null;
      result: RegistrationResult;
    };

/** Test seams: the API, pacing and retry clock a run uses. */
export type RegistrationOverrides = Pick<
  RegistrationOptions,
  'api' | 'limiter' | 'wait' | 'concurrency'
>;

export interface UseImportRegistration {
  state: RegistrationState;
  start: (prepared: PreparedManifest, name?: string) => void;
  reset: () => void;
}

type SetRegistrationState = (state: RegistrationState) => void;

export function useImportRegistration(
  overrides: RegistrationOverrides = {},
): UseImportRegistration {
  const [state, setState] = useState<RegistrationState>({ status: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);
  const overridesRef = useRef(overrides);

  useEffect(() => {
    overridesRef.current = overrides;
  });

  const abortCurrent = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  useEffect(() => abortCurrent, [abortCurrent]);

  const isRunning = state.status === 'running';
  useEffect(() => {
    if (!isRunning) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isRunning]);

  const reset = useCallback(() => {
    abortCurrent();
    setState({ status: 'idle' });
  }, [abortCurrent]);

  const start = useCallback(
    (prepared: PreparedManifest, name?: string) => {
      abortCurrent();
      const controller = new AbortController();
      controllerRef.current = controller;
      setState({ status: 'running', manifestHash: null, progress: null });
      const guarded: SetRegistrationState = (next) => {
        if (!controller.signal.aborted) setState(next);
      };
      void execute(
        prepared,
        name,
        controller.signal,
        overridesRef.current,
        guarded,
      );
    },
    [abortCurrent],
  );

  return { state, start, reset };
}

async function execute(
  prepared: PreparedManifest,
  name: string | undefined,
  signal: AbortSignal,
  overrides: RegistrationOverrides,
  setState: SetRegistrationState,
): Promise<void> {
  let manifestHash: string | null = null;
  let latest: RegistrationProgress | null = null;

  try {
    const hash = await manifestHashOf(prepared);
    manifestHash = hash;
    setState({ status: 'running', manifestHash: hash, progress: null });
    const result = await runRegistration({
      ...overrides,
      prepared,
      manifestHash: hash,
      name: name?.trim() || undefined,
      signal,
      onProgress: (progress) => {
        latest = progress;
        setState({ status: 'running', manifestHash: hash, progress });
      },
    });
    setState({ status: 'done', manifestHash: hash, progress: latest, result });
  } catch (error) {
    // Only OUR abort (reset, a newer run, unmount) is silent; any other
    // failure — even an unexpected AbortError — must reach the operator.
    if (signal.aborted) return;
    const failure =
      error instanceof RegistrationError
        ? error
        : new RegistrationError(
            'creating',
            'UNEXPECTED_ERROR',
            error instanceof Error ? error.message : 'Unexpected error.',
            true,
            error,
          );
    setState({
      status: 'failed',
      manifestHash,
      progress: latest,
      error: failure,
    });
  }
}
