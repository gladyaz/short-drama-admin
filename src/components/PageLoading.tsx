import { Spinner } from './Spinner';

interface PageLoadingProps {
  label?: string;
}

/**
 * The standard page-level loading convention (11C-A3): an inline (not
 * full-viewport) spinner for use inside the authenticated shell's content
 * area, where the header/sidebar already occupy the rest of the viewport.
 * Feature pages (11C-A4/A5) and TanStack Query `isPending` states render
 * this as their loading fallback.
 */
export function PageLoading({ label = 'Loading' }: PageLoadingProps) {
  return <Spinner label={label} fullScreen={false} />;
}
