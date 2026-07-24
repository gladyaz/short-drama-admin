interface SpinnerProps {
  label?: string;
  /**
   * Whether the spinner fills the viewport (`min-h-screen`) — the right
   * choice for a pre-shell state such as the initial session check — or sits
   * inline within a page's content area (11C-A3 `PageLoading`), where the
   * surrounding shell (header/sidebar) already occupies the rest of the
   * viewport. Defaults to `true` to preserve the original full-viewport
   * behavior.
   */
  fullScreen?: boolean;
}

/**
 * The app's global loading convention: a centered spinner with an accessible
 * label. Used while route/data suspends.
 */
export function Spinner({
  label = 'Loading',
  fullScreen = true,
}: SpinnerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`flex items-center justify-center bg-background ${
        fullScreen ? 'min-h-screen' : 'py-24'
      }`}
    >
      <span className="h-8 w-8 animate-spin rounded-pill border-2 border-border border-t-primary" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
