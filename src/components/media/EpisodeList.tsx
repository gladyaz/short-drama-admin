import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PHONE_ONLY_QUERY } from '../layout/breakpoints';
import type { AdminMediaDto } from '../../lib/api';
import { ADMIN_ROLE, can } from '../../lib/auth/capabilities';
import {
  buildRowModel,
  type EpisodeRowModel,
} from '../../lib/media/episode-row-model';
import type { RealMediaTransition } from '../../lib/media/lifecycle-transitions';
import { Button } from '../ui/Button';
import { AccessTierSelect } from './AccessTierSelect';
import { EpisodeCard } from './EpisodeCard';
import { LifecycleBadge } from './LifecycleBadge';
import { TierBadge } from './TierBadge';

export interface EpisodeListProps {
  episodes: readonly AdminMediaDto[];
  /** Id of the episode currently being published/unpublished, to disable its row's transition button while the mutation is in flight. */
  pendingTransitionId: string | null;
  onTransition: (
    episode: AdminMediaDto,
    transition: RealMediaTransition,
  ) => void;
  onEditMetadata: (episode: AdminMediaDto) => void;
  /** Id of the episode currently having its access tier updated. */
  pendingTierId: string | null;
  onTierChange: (
    episode: AdminMediaDto,
    tier: 'free' | 'premium' | null,
  ) => void;
  /**
   * The current session's `GET /admin/whoami` role (11C-R5), used to gate
   * Publish/Unpublish/Edit metadata/the tier control behind `can(...)`.
   * Optional and defaults to `"admin"` so every existing render of this list
   * (which never passed a role before this slice) keeps showing every
   * action, unchanged. The real caller (`MediaPage`) always passes the real
   * `useAuth().role` — omitting it is a test-only convenience.
   */
  role?: string | null;
}

const TRANSITION_LABELS: Record<RealMediaTransition, string> = {
  publish: 'Publish',
  unpublish: 'Unpublish',
};

const TRANSITION_ACTIONS: Record<
  RealMediaTransition,
  'media:publish' | 'media:unpublish'
> = {
  publish: 'media:publish',
  unpublish: 'media:unpublish',
};

interface EpisodeRowActionsProps {
  row: EpisodeRowModel;
  /** `sm` in the table cell, `md` in the card — both already satisfy the
   * `Button` primitive's 44px minimum touch target; only padding/font size
   * differ. */
  size: 'sm' | 'md';
  onTransition: (
    episode: AdminMediaDto,
    transition: RealMediaTransition,
  ) => void;
  onEditMetadata: (episode: AdminMediaDto) => void;
  /** See `EpisodeListProps.role`'s doc — same default/rationale. */
  role?: string | null;
}

/**
 * Publish/Unpublish + "Edit metadata" — the exact same two actions, wired to
 * the exact same `onTransition`/`onEditMetadata` callbacks, in both the
 * desktop table and the phone card list. This is the ONLY place either
 * action is rendered, so the table and card variants can never drift apart
 * in which transition they offer or what they call. Each action is
 * additionally gated behind `can(...)` (11C-R5) — hidden entirely, not just
 * disabled, when the current role lacks it.
 */
export function EpisodeRowActions({
  row,
  size,
  onTransition,
  onEditMetadata,
  role = ADMIN_ROLE,
}: EpisodeRowActionsProps) {
  const { episode, isTransitioning, transition } = row;
  const canTransition = transition
    ? can(TRANSITION_ACTIONS[transition], role)
    : false;
  const canEdit = can('media:edit', role);

  return (
    <div className="flex flex-wrap gap-2">
      {transition && canTransition ? (
        <Button
          type="button"
          variant="secondary"
          size={size}
          onClick={() => onTransition(episode, transition)}
          disabled={isTransitioning}
        >
          {isTransitioning ? 'Working…' : TRANSITION_LABELS[transition]}
        </Button>
      ) : null}
      {canEdit ? (
        <Button
          type="button"
          variant="secondary"
          size={size}
          onClick={() => onEditMetadata(episode)}
        >
          Edit metadata
        </Button>
      ) : null}
    </div>
  );
}

interface EpisodeTierControlProps {
  row: EpisodeRowModel;
  /** Forwarded to `AccessTierSelect` — `sm` in the table cell, `md` in the
   * phone card, mirroring `EpisodeRowActions`'s sizing. Both sizes keep the
   * 44px touch-target floor; only padding and type scale differ. */
  size?: 'sm' | 'md';
  onTierChange: (
    episode: AdminMediaDto,
    tier: 'free' | 'premium' | null,
  ) => void;
  /** See `EpisodeListProps.role`'s doc — same default/rationale. */
  role?: string | null;
}

/**
 * The two access-tier concepts, visibly labeled so an admin can never
 * conflate them (and "Default" can never read as "Free"):
 *
 *   - "Access"   -> `TierBadge`, the backend-resolved EFFECTIVE tier
 *     (`AdminMediaDto.accessTier`) — what users currently receive. Read-only
 *     and always shown (informational, not a write action), including when
 *     the override is "Default".
 *   - "Override" -> `AccessTierSelect`, the POLICY input
 *     (`accessTierOverride`: Default / Force Free / Force Premium), gated
 *     behind `can('media:setTier', role)` (11C-R5).
 *
 * The exact same pairing, wired to the exact same `onTierChange` callback,
 * in both the table and the card list.
 *
 * The two visible micro-labels are `aria-hidden` ON PURPOSE: `TierBadge` and
 * `AccessTierSelect` already carry full accessible names ("Effective access:
 * X" / "Access override for <title>"), so exposing the micro-labels too would
 * make a screen reader announce each concept twice. Keep the micro-label text
 * and those accessible names saying the same thing — the assertions in
 * `EpisodeList.access-tier.test.tsx` fail if they ever drift apart.
 */
export function EpisodeTierControl({
  row,
  size = 'sm',
  onTierChange,
  role = ADMIN_ROLE,
}: EpisodeTierControlProps) {
  const { episode, isChangingTier, effectiveTier } = row;

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-col items-start gap-0.5">
        <span
          aria-hidden="true"
          className="text-[10px] font-medium uppercase tracking-wide text-text-muted"
        >
          Access
        </span>
        <TierBadge tier={effectiveTier} />
      </div>
      {can('media:setTier', role) ? (
        <div className="flex flex-col items-start gap-0.5">
          <span
            aria-hidden="true"
            className="text-[10px] font-medium uppercase tracking-wide text-text-muted"
          >
            Override
          </span>
          <AccessTierSelect
            episodeTitle={episode.title}
            value={episode.accessTierOverride}
            disabled={isChangingTier}
            size={size}
            onChange={(tier) => onTierChange(episode, tier)}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The admin inventory list — REAL as of Slice #4 (work unit 11F-6), sourced
 * from `GET /admin/media` (ALL lifecycle states, unlike the old
 * published-only `GET /videos/feed`). Each row's lifecycle state, effective
 * access (`accessTier`), and override (`accessTierOverride`) are the real
 * `AdminMediaDto` values; the publish/unpublish action offered is whichever
 * real transition (`availableRealTransition`) is valid from that row's
 * current state, and the override control writes the real
 * `PATCH /admin/media/:id/access-tier`.
 *
 * Responsive (11C-R2): below `md`, a real `<table>` forced to
 * `min-w-[720px]` inside `overflow-x-auto` becomes a sideways-scroll strip on
 * a phone — the Tier/Actions columns end up off-screen. `PHONE_ONLY_QUERY`
 * (`(max-width: 767px)`, `useMediaQuery`) gates a stacked-card variant that
 * replaces the table entirely below `md`, so every control is reachable
 * without horizontal scroll. `PHONE_ONLY_QUERY` is a `max-width` query,
 * deliberately NOT `SIDEBAR_PERSISTENT_QUERY`'s `min-width: 768px`: the
 * `matchMedia` test shim evaluates every query to `matches: false` until a
 * test opts into a simulated viewport via `setViewport`/`renderAtWidth`, so
 * gating the phone branch on a query that is `false` by default keeps the
 * DEFAULT (and every existing, viewport-agnostic) render on the table
 * branch — gating on a `min-width` query instead would flip that default to
 * cards and break every test that renders this list without picking a
 * viewport.
 */
export function EpisodeList({
  episodes,
  pendingTransitionId,
  onTransition,
  onEditMetadata,
  pendingTierId,
  onTierChange,
  role = ADMIN_ROLE,
}: EpisodeListProps) {
  const isPhone = useMediaQuery(PHONE_ONLY_QUERY);

  if (isPhone) {
    return (
      <div className="flex flex-col gap-3">
        {episodes.map((episode) => (
          <EpisodeCard
            key={episode.id}
            row={buildRowModel(episode, pendingTransitionId, pendingTierId)}
            onTransition={onTransition}
            onEditMetadata={onEditMetadata}
            onTierChange={onTierChange}
            role={role}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-surface text-xs uppercase tracking-wide text-text-muted">
            <th scope="col" className="px-4 py-3 font-medium">
              Ep.
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Title
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Category
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Lifecycle
            </th>
            {/* Names BOTH things the cell contains: the read-only effective
                access badge and (for roles that may set it) the override
                control — so an admin scanning column headers can tell this
                column is actionable, not just informational. */}
            <th scope="col" className="px-4 py-3 font-medium">
              Access / Override
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {episodes.map((episode) => {
            const row = buildRowModel(
              episode,
              pendingTransitionId,
              pendingTierId,
            );

            return (
              <tr
                key={episode.id}
                className="border-b border-border/60 bg-surface last:border-b-0"
              >
                <td className="px-4 py-3 text-text-secondary">
                  {episode.episodeNumber}
                </td>
                <td className="px-4 py-3 font-medium text-text">
                  {episode.title}
                </td>
                <td className="px-4 py-3 text-text-secondary">
                  {episode.category}
                </td>
                <td className="px-4 py-3">
                  <LifecycleBadge state={episode.lifecycleState} />
                </td>
                <td className="px-4 py-3">
                  <EpisodeTierControl
                    row={row}
                    onTierChange={onTierChange}
                    role={role}
                  />
                </td>
                <td className="px-4 py-3">
                  <EpisodeRowActions
                    row={row}
                    size="sm"
                    role={role}
                    onTransition={onTransition}
                    onEditMetadata={onEditMetadata}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
