import type { RequestHandler } from 'msw';

/**
 * MSW request handlers shared across the test suite. Empty and ready: A2+ adds
 * handlers here for `/auth/login`, `/admin/whoami`, `/videos/feed`,
 * `/admin/media/*`, etc. Keeping them centralized lets individual tests
 * override per-case with `server.use(...)`.
 */
export const handlers: RequestHandler[] = [];
