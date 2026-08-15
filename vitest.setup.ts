import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { clearTokens } from './src/lib/auth/token-store';
import { installMatchMediaShim, resetViewport } from './src/test/matchMedia';
import { server } from './src/test/server';

// jsdom does not implement `window.matchMedia` at all (11C-R0). Installed
// once, globally, so every test — not just ones that opt into
// `renderAtWidth` — gets a safe, non-throwing `matchMedia` by default.
installMatchMediaShim();

/**
 * jsdom implements neither `URL.createObjectURL` nor `URL.revokeObjectURL`, so
 * any component that previews a picked file throws in tests while working
 * fine in a browser. Worse, the throw lands AFTER the surrounding state update
 * is queued, so a test can still pass while never reaching the state it meant
 * to exercise — a false positive plus a run-failing unhandled error.
 *
 * Installed globally and non-throwing, so a component under test behaves as it
 * would for a real operator. A test that wants to ASSERT on the object-URL
 * lifecycle (created vs revoked) installs its own tracking stub in a local
 * `beforeEach`, which simply overwrites these — see
 * `SeriesPosterManager.test.tsx`.
 */
let objectUrlCounter = 0;
Object.defineProperty(URL, 'createObjectURL', {
  configurable: true,
  writable: true,
  value: () => {
    objectUrlCounter += 1;
    return `blob:vitest/${objectUrlCounter}`;
  },
});
Object.defineProperty(URL, 'revokeObjectURL', {
  configurable: true,
  writable: true,
  value: () => {},
});

// MSW: a single mock API server shared by every test. Handlers are seeded in
// `src/test/handlers.ts`. Any request that is not explicitly handled fails
// the test loudly, so no test can silently reach a real backend.
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  // The access token lives in a module-level variable and the refresh token
  // in `sessionStorage`, both outside React state, so they must be reset
  // explicitly between tests or a session would leak across test cases.
  clearTokens();
  // Likewise, the simulated viewport width set by `renderAtWidth`/
  // `setViewport` is module-level state outside React, so it must be reset
  // between tests too or a test's chosen breakpoint would leak into the
  // next one.
  resetViewport();
});

afterAll(() => {
  server.close();
});
