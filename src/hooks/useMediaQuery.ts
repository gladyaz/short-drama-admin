import { useEffect, useState } from 'react';

/**
 * Subscribes to a `window.matchMedia` query and returns whether it currently
 * matches, re-rendering whenever the match state changes (a real viewport
 * resize in the browser; a simulated one in tests via the `matchMedia` shim
 * installed in `vitest.setup.ts` — see `src/test/matchMedia.ts` and
 * `src/test/renderAtWidth.ts`).
 *
 * This is the shared mechanism behind every JS-driven responsive branch in
 * the shell (11C-R1): jsdom applies no CSS at all, so a purely
 * Tailwind-`md:`-class-driven show/hide can never be asserted from a test —
 * anything that needs to be verifiable (a drawer's dialog semantics only
 * applying below `md`, a mobile-only control being absent from the a11y tree
 * at `md`+) has to also branch in JS. The initializer reads `matchMedia`
 * synchronously so the very first render already reflects the current
 * viewport, matching `renderAtWidth`'s "set the width, then render" contract.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const mediaQueryList = window.matchMedia(query);
    setMatches(mediaQueryList.matches);

    // Reads `mediaQueryList.matches` (the list's own live getter) rather
    // than `event.matches`: a real `MediaQueryListEvent` carries `.matches`
    // itself, but the test shim (`src/test/matchMedia.ts`) dispatches a
    // plain `Event` without one, so relying on the event payload would
    // silently read `undefined` under test and never react to a simulated
    // viewport change.
    const handleChange = () => {
      setMatches(mediaQueryList.matches);
    };

    mediaQueryList.addEventListener('change', handleChange);
    return () => mediaQueryList.removeEventListener('change', handleChange);
  }, [query]);

  return matches;
}
