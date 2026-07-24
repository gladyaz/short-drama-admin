import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { CenteredMessage } from './CenteredMessage';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Top-level error boundary. Catches render/lifecycle errors anywhere in the
 * tree and shows the global error convention instead of a blank screen.
 *
 * A2+: forward captured errors to the backend analytics/error pipeline. Error
 * objects are logged, never auth tokens.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Genuine error reporting (not debug output); the analytics/error pipeline
    // replaces this in a later work unit. Logs the error, never auth tokens.
    console.error('Unhandled UI error', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <CenteredMessage
          variant="error"
          title="Something went wrong"
          detail="An unexpected error occurred. Reload the page to try again."
        />
      );
    }
    return this.props.children;
  }
}
