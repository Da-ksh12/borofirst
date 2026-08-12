/**
 * Per-route error boundary.
 *
 * Distinct from the app-level `ErrorBoundary`: a failure inside one page should
 * not blank the shell. The sidebar, top nav and navigation stay usable, so the
 * user can move somewhere else instead of reloading.
 *
 * It also handles the specific failure mode that lazy routes introduce: a
 * deploy during an open session replaces the hashed chunk filenames, so the
 * next navigation requests a file that no longer exists. That is not a bug to
 * report — it is a stale tab, and the fix is a reload.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "./ui/button.tsx";
import { createLogger } from "@/lib/logger.ts";

const log = createLogger("route-boundary");

/**
 * A failed dynamic import. Message text varies by browser, so match on the
 * several known shapes rather than one.
 */
function isChunkLoadError(error: Error): boolean {
  const msg = `${error.name} ${error.message}`;
  return (
    /ChunkLoadError/i.test(msg) ||
    /Loading chunk [\d]+ failed/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
}

type Props = { children: ReactNode };
type State = { error: Error | null };

export class RouteBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    log.error("Route failed", { message: error.message, stack: info.componentStack });
  }

  private reset = () => this.setState({ error: null });
  private reload = () => window.location.reload();

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    // Stale tab after a deploy. Say so plainly and offer the one fix.
    if (isChunkLoadError(error)) {
      return (
        <div
          role="alert"
          className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center"
        >
          <div className="flex size-12 items-center justify-center rounded-2xl bg-info-bg text-info">
            <RefreshCw className="size-6" aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h2 className="text-base font-semibold">A new version is available</h2>
            <p className="text-sm text-muted-foreground">
              This page was updated while your tab was open. Reload to continue.
            </p>
          </div>
          <Button size="sm" onClick={this.reload}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Reload
          </Button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <div className="flex size-12 items-center justify-center rounded-2xl bg-danger-bg text-danger">
          <AlertTriangle className="size-6" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="text-base font-semibold">This page could not be displayed</h2>
          <p className="text-sm text-muted-foreground">
            Something went wrong while rendering. The rest of the application is
            unaffected — you can retry, or navigate elsewhere.
          </p>
        </div>

        {import.meta.env.DEV && (
          <pre className="max-w-full overflow-x-auto rounded-lg bg-muted p-3 text-left font-mono text-xs text-muted-foreground">
            {error.message}
          </pre>
        )}

        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={this.reset}>
            <RotateCcw className="size-4" aria-hidden="true" />
            Try again
          </Button>
          <Button size="sm" onClick={this.reload}>
            Reload page
          </Button>
        </div>
      </div>
    );
  }
}
