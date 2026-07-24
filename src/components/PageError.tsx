import { CenteredMessage } from './CenteredMessage';

interface PageErrorProps {
  title?: string;
  detail?: string;
  /** Retry affordance, e.g. a TanStack Query `refetch`. Omit to hide the button. */
  onRetry?: () => void;
}

/**
 * The standard page-level error convention (11C-A3): an inline (not
 * full-viewport) error panel, with an optional retry affordance, for use
 * inside the authenticated shell's content area. Feature pages (11C-A4/A5)
 * and TanStack Query `isError` states render this as their error fallback.
 */
export function PageError({
  title = 'Something went wrong',
  detail = 'Please try again.',
  onRetry,
}: PageErrorProps) {
  return (
    <CenteredMessage
      variant="error"
      fullScreen={false}
      title={title}
      detail={detail}
      action={
        onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-border px-4 py-2 text-sm font-medium text-text transition-colors hover:bg-surface"
          >
            Retry
          </button>
        ) : undefined
      }
    />
  );
}
