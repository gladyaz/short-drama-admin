export interface NavItem {
  to: string;
  label: string;
  /** Passed through to `NavLink`'s `end` prop for exact-match active styling. */
  end?: boolean;
}

/**
 * Primary navigation entries for the authenticated shell (11C-A3). `/series`
 * and `/media` currently render labeled placeholder pages — the real
 * Series/Episode feature content lands in 11C-A4/A5.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/series', label: 'Series' },
  { to: '/media', label: 'Episodes / Media' },
];
