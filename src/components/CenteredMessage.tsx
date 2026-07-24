interface CenteredMessageProps {
  title: string;
  detail?: string;
  variant?: 'info' | 'error';
}

/**
 * The app's global message convention: a full-viewport, centered panel used
 * for empty/error/blocking states (e.g. the top-level error boundary fallback).
 * Dark-only, Red Panda tokens.
 */
export function CenteredMessage({
  title,
  detail,
  variant = 'info',
}: CenteredMessageProps) {
  const titleColor = variant === 'error' ? 'text-error' : 'text-text';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center"
    >
      <h1 className={`text-xl font-semibold ${titleColor}`}>{title}</h1>
      {detail ? (
        <p className="max-w-md text-sm text-text-secondary">{detail}</p>
      ) : null}
    </div>
  );
}
