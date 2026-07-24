interface SpinnerProps {
  label?: string;
}

/**
 * The app's global loading convention: a full-viewport centered spinner with
 * an accessible label. Used while route/data suspends.
 */
export function Spinner({ label = 'Loading' }: SpinnerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="flex min-h-screen items-center justify-center bg-background"
    >
      <span className="h-8 w-8 animate-spin rounded-pill border-2 border-border border-t-primary" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
