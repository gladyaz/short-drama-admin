import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { createQueryClient } from './lib/query-client';
import { AppRoutes } from './routes/AppRoutes';

/**
 * Application root: the top-level error boundary wraps the TanStack Query
 * provider and the router, so a render error anywhere degrades to the global
 * error convention rather than a blank page. The query client is created once
 * per mount via `useState`.
 */
export default function App() {
  const [queryClient] = useState(createQueryClient);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
