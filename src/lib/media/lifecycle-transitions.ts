import type { MediaLifecycleState } from '../api';

/**
 * The five media lifecycle states and their allowed edges, mirrored
 * READ-ONLY from the backend's `src/media/media-lifecycle.constants.ts`
 * (Phase 11, work unit 11B-1) so the admin UI can decide which action to
 * offer without guessing. This is a display/decision aid only — the backend
 * (`MediaLifecycleService.assertTransition`) is the sole source of truth and
 * re-validates every transition server-side.
 */
export const MEDIA_LIFECYCLE_TRANSITIONS: Readonly<
  Record<MediaLifecycleState, readonly MediaLifecycleState[]>
> = {
  draft: ['ready', 'failed'],
  ready: ['published', 'failed'],
  published: ['unpublished', 'failed'],
  unpublished: ['published', 'failed'],
  failed: [],
};

export type RealMediaTransition = 'publish' | 'unpublish';

/**
 * The lifecycle target state each REAL admin transition route reaches.
 * There is no admin-facing endpoint for `draft -> ready` (that happens via
 * `complete-upload`, out of scope for 11C-A5/A6) or for `* -> failed`
 * (no admin "mark failed" endpoint exists), so those edges in
 * {@link MEDIA_LIFECYCLE_TRANSITIONS} never surface a button here.
 */
const REAL_TRANSITION_TARGETS: Readonly<
  Record<RealMediaTransition, MediaLifecycleState>
> = {
  publish: 'published',
  unpublish: 'unpublished',
};

/**
 * Which of the two real transition endpoints
 * (`POST /admin/media/:id/publish|unpublish`) is valid from the given
 * lifecycle state, derived from {@link MEDIA_LIFECYCLE_TRANSITIONS}. Returns
 * `null` when no real, admin-guarded transition applies from that state
 * (`draft` and `failed`).
 */
export function availableRealTransition(
  state: string,
): RealMediaTransition | null {
  const allowedTargets =
    MEDIA_LIFECYCLE_TRANSITIONS[state as MediaLifecycleState] ?? [];

  const match = (
    Object.keys(REAL_TRANSITION_TARGETS) as RealMediaTransition[]
  ).find((transition) =>
    allowedTargets.includes(REAL_TRANSITION_TARGETS[transition]),
  );

  return match ?? null;
}
