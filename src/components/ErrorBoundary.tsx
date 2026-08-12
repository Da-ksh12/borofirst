/**
 * Application error boundary.
 *
 * Catches render-time exceptions so a single failing subtree cannot blank the
 * whole app. Styling intentionally reuses existing tokens — this phase must not
 * introduce new visual language.
 *
 * STATUS: built, not yet mounted. Wrapping the tree is a Phase 03b step.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button.tsx";
import { logger } from "@/lib/logger.ts";

type Props = {
  children: ReactNode;
  fallback?: ReactNode;
};

type State = {
  error: Error | null;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error("Uncaught render error", error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback;

    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-8 text-center">
        <p className="text-destructive font-medium">Something went wrong</p>
        <p className="text-sm text-muted-foreground max-w-md">
          {error.message}
        </p>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => window.location.assign("/")}>
            Return home
          </Button>
          <Button onClick={this.reset}>Try again</Button>
        </div>
      </div>
    );
  }
}
