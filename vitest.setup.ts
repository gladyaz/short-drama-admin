import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './src/test/server';

// MSW: a single mock API server shared by every test. Handlers are seeded in
// `src/test/handlers.ts` (empty and ready for A2+). Any request that is not
// explicitly handled fails the test loudly, so no test can silently reach a
// real backend.
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});
