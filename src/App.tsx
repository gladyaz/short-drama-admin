import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthProvider';
import { createQueryClient } from './lib/query-client';
import { AppRoutes } from './routes/AppRoutes';

/**
 * Application root: the top-level error boundary wraps the TanStack Query
 * provider, the router, and the auth session provider, so a render error
 * anywhere degrades to the global error convention rather than a blank page.
 * The query client is created once per mount via `useState`. `AuthProvider`
 * is nested inside `BrowserRouter` because the login/redirect flow it backs
 * (`RequireAdmin`, `LoginPage`) depends on router hooks.
 */
export default function App() {
  const [queryClient] = useState(createQueryClient);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
