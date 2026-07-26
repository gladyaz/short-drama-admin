/**
 * A controllable `window.matchMedia` shim (11C-R0 foundation).
 *
 * jsdom does not implement `window.matchMedia` at all, so any component that
 * branches on a media query (a responsive breakpoint hook, for example)
 * throws in tests unless something provides it. `installMatchMediaShim`
 * installs a lightweight, real-query-aware replacement: it understands
 * simple `(min-width: Npx)` / `(max-width: Npx)` queries — the only shape
 * this app's breakpoint hooks need — and evaluates them against a
 * test-controlled "current viewport width" set via `setViewport`. Any query
 * it cannot parse, and every query before `setViewport` has been called,
 * evaluates to `matches: false`, so tests that never touch viewport width at
 * all see a stable, inert `matchMedia`.
 *
 * `setViewport`/`renderAtWidth` (`./renderAtWidth.ts`) are the public API
 * test authors should reach for; this module is the shared mechanism behind
 * them, installed once by `vitest.setup.ts`.
 */

type MediaQueryListener = (event: MediaQueryListEvent) => void;

let currentWidthPx: number | undefined;

function parseWidthQuery(
  query: string,
): { boundary: 'min' | 'max'; px: number } | null {
  const match = /\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)/.exec(query);
  if (!match) {
    return null;
  }
  const boundary = match[1] === 'min' ? 'min' : 'max';
  return { boundary, px: Number(match[2]) };
}

function evaluateMatches(query: string): boolean {
  if (currentWidthPx === undefined) {
    return false;
  }
  const parsed = parseWidthQuery(query);
  if (!parsed) {
    return false;
  }
  return parsed.boundary === 'min'
    ? currentWidthPx >= parsed.px
    : currentWidthPx <= parsed.px;
}

class MockMediaQueryList {
  readonly media: string;
  onchange: MediaQueryListener | null = null;
  private readonly listeners = new Set<MediaQueryListener>();

  constructor(query: string) {
    this.media = query;
  }

  get matches(): boolean {
    return evaluateMatches(this.media);
  }

  addEventListener(_type: 'change', listener: MediaQueryListener): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'change', listener: MediaQueryListener): void {
    this.listeners.delete(listener);
  }

  // Deprecated pre-EventTarget MediaQueryList API — some breakpoint hook
  // implementations still feature-detect and use it as a fallback.
  addListener(listener: MediaQueryListener | null): void {
    if (listener) {
      this.listeners.add(listener);
    }
  }

  removeListener(listener: MediaQueryListener | null): void {
    if (listener) {
      this.listeners.delete(listener);
    }
  }

  dispatchEvent(event: Event): boolean {
    const mqlEvent = event as MediaQueryListEvent;
    this.listeners.forEach((listener) => listener(mqlEvent));
    this.onchange?.(mqlEvent);
    return true;
  }
}

const liveQueryLists = new Set<MockMediaQueryList>();

/** Installs the shim on `window.matchMedia`. Call once, in `vitest.setup.ts`. */
export function installMatchMediaShim(): void {
  window.matchMedia = ((query: string) => {
    const mql = new MockMediaQueryList(query);
    liveQueryLists.add(mql);
    return mql as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

/**
 * Sets the "current viewport width" that every live and future
 * `MediaQueryList` evaluates `(min-width: …)` / `(max-width: …)` against,
 * then fires a `change` event on every already-created list so components
 * subscribed via `addEventListener('change', …)` re-render immediately —
 * mirroring how a real browser behaves when the viewport is resized.
 */
export function setViewport(widthPx: number | undefined): void {
  currentWidthPx = widthPx;
  liveQueryLists.forEach((mql) => mql.dispatchEvent(new Event('change')));
}

/** Restores the default (no configured width, every query `matches: false`). */
export function resetViewport(): void {
  setViewport(undefined);
}
