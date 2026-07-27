import { useAuth } from '../../context/AuthContext';

/**
 * Client-side capability policy — Phase 11C-R5 (role-aware UX scaffolding).
 *
 * **This is DORMANT scaffolding, not a real authorization boundary.** The
 * only role the real backend ever grants today is `"admin"` (see
 * `short-drama-backend/src/admin/admin.constants.ts`); `AdminGuard` rejects
 * every other caller with a `403 ADMIN_ROLE_REQUIRED` before any handler
 * (including `GET /admin/whoami`) runs, so a non-admin caller's role is
 * never actually observable through this client. `RequireAdmin`
 * (`src/routes/RequireAdmin.tsx`) is therefore untouched by this module and
 * remains the only thing that decides whether a caller reaches the admin
 * shell at all — it still gates on `isAdmin` (`role === 'admin'`), not on
 * this policy. A real `social_media_operator` role requires a separate
 * backend work unit (out of this admin-only slice's scope) before any of
 * the `false` outcomes below could ever be exercised by a real, distinct
 * non-admin caller in production.
 *
 * What this module IS for: a single, pure, unit-tested source of truth for
 * "which UI actions does a given role get to see", so that:
 *   1. Components can hide (not just disable) an action behind `can(...)`
 *      today, with zero behavior change for the only role that exists in
 *      production (`admin` → every action stays visible).
 *   2. When a real operator role lands on the backend, wiring it in here —
 *      one policy table — is the only change needed to make the dormant
 *      hiding behavior active; no component needs to change.
 *
 * Hiding an action from an unauthorized role in the UI is a UX convenience,
 * never a security control — the backend (`AdminGuard`, and whichever guard
 * a future operator role adds) remains the real enforcement boundary,
 * exactly as documented on `RequireAdmin`.
 */

/** Every UI action this client can gate. Extend this union, then update `can()`, when a new gate is needed. */
export type Action =
  | 'series:create'
  | 'series:edit'
  | 'series:delete'
  | 'series:archive'
  | 'media:publish'
  | 'media:unpublish'
  | 'media:edit'
  | 'media:setTier'
  | 'media:upload';

export const ADMIN_ROLE = 'admin';
/**
 * Not yet a real backend role (see module doc) — reserved here so the
 * policy table and its tests exist ahead of the backend work that would
 * make it real, per the approved "Option A — dormant, unit-tested
 * capability scaffolding" decision.
 */
export const SOCIAL_MEDIA_OPERATOR_ROLE = 'social_media_operator';

/**
 * Day-to-day content operations a Social Media Ops team member needs:
 * creating/editing series, publishing/unpublishing episodes, editing
 * episode metadata, setting the access tier, and uploading. Deliberately
 * excludes anything destructive or system-management-shaped.
 */
const OPERATOR_ALLOWED_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  'series:create',
  'series:edit',
  'media:publish',
  'media:unpublish',
  'media:edit',
  'media:setTier',
  'media:upload',
]);

/**
 * The single source of truth for "can this role perform this action",
 * tunable in one place when the backend operator role lands.
 *
 * - `"admin"` → every action.
 * - `"social_media_operator"` → every content-ops action in
 *   {@link OPERATOR_ALLOWED_ACTIONS}; `false` for the destructive/
 *   system-management actions (`series:delete`, `series:archive`).
 * - any other role, or `null` (unauthenticated / not-yet-resolved) → `false`
 *   for everything. Safe default: an action is hidden unless a role is
 *   explicitly granted it.
 */
export function can(action: Action, role: string | null): boolean {
  if (role === ADMIN_ROLE) {
    return true;
  }
  if (role === SOCIAL_MEDIA_OPERATOR_ROLE) {
    return OPERATOR_ALLOWED_ACTIONS.has(action);
  }
  return false;
}

/**
 * Ergonomic hook wrapper for components that already sit inside
 * `AuthProvider` (i.e. anything reachable through `<App />`'s routes, such
 * as a top-level page component). Leaf/presentational components that are
 * also unit-tested standalone (without an `AuthProvider` wrapper) should
 * instead accept an explicit `role` prop and call {@link can} directly, so
 * their tests don't need to stand up an auth context — see
 * `SeriesCard`/`EpisodeList`/`EpisodeUploadForm`/`ManageMediaPanel` for that
 * pattern.
 */
export function useCan(action: Action): boolean {
  const { role } = useAuth();
  return can(action, role);
}
