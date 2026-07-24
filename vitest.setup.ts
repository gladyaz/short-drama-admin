import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { clearTokens } from './src/lib/auth/token-store';
import { server } from './src/test/server';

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
});

afterAll(() => {
  server.close();
});
