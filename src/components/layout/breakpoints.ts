/**
 * Single source of truth for the shell's drawer/persistent-sidebar boundary
 * (11C-R1). Must match Tailwind's default `md` breakpoint (768px) used by
 * the `md:` classes in `Sidebar.tsx`/`Header.tsx`/`AppShell.tsx` — this repo
 * has no `tailwind.config.*` overriding `screens`, so 768px is Tailwind v4's
 * unmodified default.
 *
 * Consumed via `useMediaQuery` by both `Sidebar` and `Header` so each can
 * independently tell whether the sidebar is currently persistent (`md`+, a
 * static column) or in drawer mode (below `md`, an off-canvas dialog) —
 * jsdom applies no CSS, so this JS-level check is what makes that boundary
 * assertable in tests, not just visually true in a real browser.
 */
export const SIDEBAR_PERSISTENT_QUERY = '(min-width: 768px)';
