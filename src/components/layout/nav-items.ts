export interface NavItem {
  to: string;
  label: string;
  /** Passed through to `NavLink`'s `end` prop for exact-match active styling. */
  end?: boolean;
}

/**
 * Primary navigation entries for the authenticated shell (11C-A3). `/series`
 * (11C-A4) and `/media` (11C-A5) render real content grouped/listed from the
 * published-only `GET /videos/feed`, alongside badged contract-only surfaces
 * for backend endpoints that don't exist yet — see `AppRoutes.tsx`.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/series', label: 'Series' },
  { to: '/media', label: 'Episodes / Media' },
];
