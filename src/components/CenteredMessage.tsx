import type { ReactNode } from 'react';

interface CenteredMessageProps {
  title: string;
  detail?: string;
  variant?: 'info' | 'error';
  /**
   * Whether the panel fills the viewport (`min-h-screen`) — right for a
   * pre-shell state such as the top-level error boundary fallback — or sits
   * inline within a page's content area (11C-A3 `PageError`), where the
   * surrounding shell (header/sidebar) already occupies the rest of the
   * viewport. Defaults to `true` to preserve the original full-viewport
   * behavior.
   */
  fullScreen?: boolean;
  /** Optional trailing content, e.g. a retry button (`PageError`). */
  action?: ReactNode;
}

/**
 * The app's global message convention: a centered panel used for
 * empty/error/blocking states (e.g. the top-level error boundary fallback,
 * or a page-level error via `PageError`). Dark-only, Red Panda tokens.
 */
export function CenteredMessage({
  title,
  detail,
  variant = 'info',
  fullScreen = true,
  action,
}: CenteredMessageProps) {
  const titleColor = variant === 'error' ? 'text-error' : 'text-text';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`flex flex-col items-center justify-center gap-3 bg-background px-6 text-center ${
        fullScreen ? 'min-h-screen' : 'py-24'
      }`}
    >
      <h1 className={`text-xl font-semibold ${titleColor}`}>{title}</h1>
      {detail ? (
        <p className="max-w-md text-sm text-text-secondary">{detail}</p>
      ) : null}
      {action}
    </div>
  );
}
