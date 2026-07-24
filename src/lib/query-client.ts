import { QueryClient } from '@tanstack/react-query';

const DEFAULT_STALE_TIME_MS = 30_000;

/**
 * Factory for the app-wide TanStack Query client. A factory (rather than a
 * module singleton) lets the app own one instance via `useState` and keeps
 * tests isolated — each mounted `<App />` gets its own cache.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: DEFAULT_STALE_TIME_MS,
        refetchOnWindowFocus: false,
      },
    },
  });
}
