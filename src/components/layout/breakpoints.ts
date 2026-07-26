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

/**
 * The complementary "phone-only" query for the same `md` (768px) boundary
 * (11C-R2), for components that need to opt INTO a phone-specific layout
 * (e.g. `EpisodeList`'s stacked-card variant) rather than opt into a
 * persistent one. Deliberately phrased as `max-width: 767px` — one pixel
 * below `SIDEBAR_PERSISTENT_QUERY`'s `768px` — rather than
 * `not (min-width: 768px)`, because the `matchMedia` test shim
 * (`src/test/matchMedia.ts`) only parses simple `min-width`/`max-width`
 * queries. Just as important: every query evaluates to `matches: false`
 * before a test calls `setViewport`, so gating a component's default render
 * on THIS query (`isPhone`, default `false`) keeps that default render on
 * the non-phone branch — the opposite of gating on
 * `SIDEBAR_PERSISTENT_QUERY`, whose default-`false` `isPersistent` would
 * make the default render the *drawer* branch instead.
 */
export const PHONE_ONLY_QUERY = '(max-width: 767px)';
