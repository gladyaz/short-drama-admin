import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

const HTTP_UNAUTHORIZED = 401;
const DEFAULT_REDIRECT_PATH = '/';

interface LoginLocationState {
  from?: { pathname: string };
}

function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.status === HTTP_UNAUTHORIZED
      ? 'Invalid email or password.'
      : error.message;
  }
  return 'Something went wrong. Please try again.';
}

/**
 * Admin login form (11C-A2). Calls `useAuth().login()`, which performs
 * `POST /auth/login`, stores the access token in memory and the refresh
 * token in `sessionStorage`, and verifies the admin role via
 * `GET /admin/whoami`. On failure, no token is stored and a clear error is
 * shown; credentials and tokens are never logged.
 */
export default function LoginPage() {
  const { login, isAuthenticated, status } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (status === 'ready' && isAuthenticated) {
    const state = location.state as LoginLocationState | null;
    const redirectTo = state?.from?.pathname ?? DEFAULT_REDIRECT_PATH;
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email, password);
    } catch (submitError) {
      setError(errorMessageFor(submitError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <div>
        <h1 className="text-2xl font-bold text-text">Admin Login</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Sign in with your admin account to manage content.
        </p>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex w-full max-w-sm flex-col gap-4 text-left"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium text-text">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="text-sm font-medium text-text">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="rounded-md border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>

        {error ? (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
