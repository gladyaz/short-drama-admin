const STATE_LABELS: Record<string, string> = {
  draft: 'Draft',
  ready: 'Ready',
  published: 'Published',
  unpublished: 'Unpublished',
  failed: 'Failed',
};

const STATE_STYLES: Record<string, string> = {
  draft: 'border-border text-text-secondary',
  ready: 'border-primary/50 text-primary',
  published: 'border-success/50 text-success',
  unpublished: 'border-warning/50 text-warning',
  failed: 'border-error/50 text-error',
};

const DEFAULT_STYLE = 'border-border text-text-secondary';

interface LifecycleBadgeProps {
  /** `AdminMediaDto.lifecycleState` is `string` on the wire; this renders any value defensively. */
  state: string;
}

/**
 * Renders one of the five media lifecycle states
 * (`src/media/media-lifecycle.types.ts` on the backend) as a small pill.
 * Used both by the episode list (where the state is always `published`,
 * because `GET /videos/feed` only ever returns published rows) and by the
 * "manage media by ID" panel (where the real `AdminMediaDto.lifecycleState`
 * can be any of the five states).
 */
export function LifecycleBadge({ state }: LifecycleBadgeProps) {
  const label = STATE_LABELS[state] ?? state;
  const style = STATE_STYLES[state] ?? DEFAULT_STYLE;

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${style}`}
    >
      {label}
    </span>
  );
}
