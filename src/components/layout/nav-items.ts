export interface NavItem {
  to: string;
  label: string;
  /** Passed through to `NavLink`'s `end` prop for exact-match active styling. */
  end?: boolean;
}

/**
 * Primary navigation entries for the authenticated shell (11C-A3). `/series`
 * and `/media` are both wired to real, admin-guarded backend endpoints as of
 * Slice #4 (work unit 11F-6) — see `AppRoutes.tsx`.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/series', label: 'Series' },
  { to: '/media', label: 'Episodes / Media' },
  // Content → Bulk Import (validation stage, UI-1); see `BulkImportPage`.
  { to: '/bulk-import', label: 'Bulk Import' },
];
