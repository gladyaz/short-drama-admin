import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/**
 * The MSW mock server used by every test (wired in `vitest.setup.ts`). Tests
 * can register per-case handlers with `server.use(...)`.
 */
export const server = setupServer(...handlers);
