/**
 * Empty states.
 *
 * An empty screen is a fork in the road, and there are three quite different
 * roads. Conflating them is the most common empty-state mistake:
 *
 *   FIRST_RUN   nothing exists yet          → explain + primary action
 *   NO_RESULTS  things exist, filter hid them → offer to clear the filter
 *   ERROR       we could not tell            → explain + retry
 *
 * Telling a user "Create your first lead" when they have 4,000 leads and a bad
 * date filter is actively misleading, so `variant` is required rather than
 * defaulted.
 *
 * Illustrations are inline SVG built from currentColor and the theme tokens —
 * no raster assets, no external requests, correct in both themes.
 */
import * as React from "react";
import { cn } from "@/lib/utils.ts";
import { Button } from "./button.tsx";
import type { LucideIcon } from "lucide-react";

// ── Illustrations ────────────────────────────────────────────────────────────

type IllustrationProps = { className?: string };

function FrameBase({ children, className }: React.PropsWithChildren<IllustrationProps>) {
  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      role="presentation"
      aria-hidden="true"
      className={cn("h-24 w-30 shrink-0", className)}
    >
      {children}
    </svg>
  );
}

/** Stacked sheets — used for records that do not exist yet. */
export function EmptyDocsIllustration({ className }: IllustrationProps) {
  return (
    <FrameBase className={className}>
      <rect x="26" y="20" width="56" height="66" rx="6"
        className="fill-muted stroke-border" strokeWidth="1.5" />
      <rect x="34" y="12" width="56" height="66" rx="6"
        className="fill-card stroke-border" strokeWidth="1.5" />
      <rect x="44" y="28" width="36" height="4" rx="2" className="fill-muted-foreground/25" />
      <rect x="44" y="38" width="26" height="4" rx="2" className="fill-muted-foreground/20" />
      <rect x="44" y="48" width="32" height="4" rx="2" className="fill-muted-foreground/15" />
      <circle cx="88" cy="66" r="14" className="fill-primary/10 stroke-primary/35" strokeWidth="1.5" />
      <path d="M88 60v12M82 66h12" className="stroke-primary" strokeWidth="2" strokeLinecap="round" />
    </FrameBase>
  );
}

/** Magnifier over a struck-through list — used when a filter hid everything. */
export function EmptySearchIllustration({ className }: IllustrationProps) {
  return (
    <FrameBase className={className}>
      <rect x="18" y="18" width="58" height="60" rx="6"
        className="fill-card stroke-border" strokeWidth="1.5" />
      <rect x="28" y="30" width="30" height="4" rx="2" className="fill-muted-foreground/20" />
      <rect x="28" y="42" width="22" height="4" rx="2" className="fill-muted-foreground/15" />
      <rect x="28" y="54" width="26" height="4" rx="2" className="fill-muted-foreground/10" />
      <circle cx="80" cy="56" r="18"
        className="fill-background stroke-muted-foreground/45" strokeWidth="2.5" />
      <path d="M93 69l9 9" className="stroke-muted-foreground/45"
        strokeWidth="3" strokeLinecap="round" />
      <path d="M74 50l12 12M86 50l-12 12"
        className="stroke-muted-foreground/40" strokeWidth="2" strokeLinecap="round" />
    </FrameBase>
  );
}

/** Broken connection — used for errors. */
export function EmptyErrorIllustration({ className }: IllustrationProps) {
  return (
    <FrameBase className={className}>
      <circle cx="60" cy="48" r="30" className="fill-danger-bg stroke-danger-border" strokeWidth="1.5" />
      <path d="M60 34v20" className="stroke-danger" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="60" cy="63" r="2.5" className="fill-danger" />
      <path d="M20 76h22M78 76h22" className="stroke-border" strokeWidth="2" strokeLinecap="round" />
    </FrameBase>
  );
}

/** All-clear tick — used when an empty queue is the GOOD outcome. */
export function EmptyDoneIllustration({ className }: IllustrationProps) {
  return (
    <FrameBase className={className}>
      <circle cx="60" cy="48" r="30" className="fill-success-bg stroke-success-border" strokeWidth="1.5" />
      <path d="M47 49l9 9 18-18" className="stroke-success"
        strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </FrameBase>
  );
}

// ── Component ────────────────────────────────────────────────────────────────

export type EmptyVariant = "first-run" | "no-results" | "error" | "all-clear";

const ILLUSTRATION: Record<EmptyVariant, (p: IllustrationProps) => React.ReactElement> = {
  "first-run": EmptyDocsIllustration,
  "no-results": EmptySearchIllustration,
  error: EmptyErrorIllustration,
  "all-clear": EmptyDoneIllustration,
};

export type EmptyStateAction = {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: LucideIcon;
};

type EmptyStateProps = {
  variant: EmptyVariant;
  title: string;
  description?: string;
  /** Primary call to action. Omit when the user genuinely cannot act. */
  action?: EmptyStateAction;
  /** Secondary escape hatch — "Clear filters", "View docs". */
  secondaryAction?: EmptyStateAction;
  /** Replaces the built-in illustration. */
  illustration?: React.ReactNode;
  /** `sm` for inline table bodies; `md` for a whole panel. */
  size?: "sm" | "md";
  className?: string;
};

export function EmptyState({
  variant,
  title,
  description,
  action,
  secondaryAction,
  illustration,
  size = "md",
  className,
}: EmptyStateProps) {
  const Illustration = ILLUSTRATION[variant];

  return (
    <div
      // Errors are announced; the other variants are ordinary content and
      // announcing them would talk over the user.
      role={variant === "error" ? "alert" : undefined}
      className={cn(
        "flex flex-col items-center justify-center text-center",
        size === "sm" ? "gap-3 px-4 py-10" : "gap-4 px-6 py-16",
        className,
      )}
    >
      {illustration ?? (
        <Illustration className={size === "sm" ? "h-16 w-20" : "h-24 w-30"} />
      )}

      <div className="max-w-md space-y-1.5">
        <h3
          className={cn(
            "font-semibold text-foreground",
            size === "sm" ? "text-sm" : "text-base",
          )}
        >
          {title}
        </h3>
        {description && (
          <p
            className={cn(
              "text-muted-foreground",
              size === "sm" ? "text-xs" : "text-sm",
            )}
          >
            {description}
          </p>
        )}
      </div>

      {(action || secondaryAction) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action && <EmptyActionButton action={action} variant="default" />}
          {secondaryAction && (
            <EmptyActionButton action={secondaryAction} variant="outline" />
          )}
        </div>
      )}
    </div>
  );
}

function EmptyActionButton({
  action,
  variant,
}: {
  action: EmptyStateAction;
  variant: "default" | "outline";
}) {
  const Icon = action.icon;
  const content = (
    <>
      {Icon && <Icon className="size-4" aria-hidden="true" />}
      {action.label}
    </>
  );

  if (action.href) {
    return (
      <Button asChild variant={variant} size="sm">
        <a href={action.href}>{content}</a>
      </Button>
    );
  }
  return (
    <Button variant={variant} size="sm" onClick={action.onClick}>
      {content}
    </Button>
  );
}

// ── Presets ──────────────────────────────────────────────────────────────────

/**
 * Copy for the entities the brief names. Centralised so the same absence reads
 * identically wherever it surfaces, and so the wording can be reviewed in one
 * place rather than hunted across 31 pages.
 */
export const EMPTY_PRESETS = {
  leads: {
    title: "No leads yet",
    description:
      "Leads captured from partners, campaigns and direct enquiries will appear here.",
    actionLabel: "Add lead",
  },
  customers: {
    title: "No customers yet",
    description:
      "Customers are created when a lead is converted or an application is registered.",
    actionLabel: "Add customer",
  },
  partners: {
    title: "No partners onboarded",
    description:
      "Empanelled DSA partners and their sub-partners will be listed here.",
    actionLabel: "Onboard partner",
  },
  applications: {
    title: "No applications",
    description:
      "Loan applications appear here once a customer's file is created and submitted.",
    actionLabel: "New application",
  },
  documents: {
    title: "No documents uploaded",
    description:
      "Upload KYC, income, property and banking documents to build the file.",
    actionLabel: "Upload document",
  },
  reports: {
    title: "No data for this period",
    description:
      "Try widening the date range, or check back once activity has been recorded.",
    actionLabel: "Reset dates",
  },
  notifications: {
    title: "You're all caught up",
    description: "New assignments, approvals and query updates will land here.",
  },
  tasks: {
    title: "No open tasks",
    description: "Work assigned to you or your department will appear here.",
  },
  queue: {
    title: "Queue is clear",
    description: "Nothing is waiting on your department right now.",
  },
  deficiencies: {
    title: "No open deficiencies",
    description:
      "Missing, expired or unreadable documents raised against a file will be tracked here.",
  },
  properties: {
    title: "No properties registered",
    description:
      "Collateral registered against applications will be listed here.",
    actionLabel: "Register property",
  },
  products: {
    title: "No products yet",
    description:
      "Loan products with their commercial envelope and review requirements will appear here.",
    actionLabel: "New product",
  },
  search: {
    title: "No matches found",
    description: "Check the spelling, or try a broader term.",
  },
  targets: {
    title: "No targets set yet",
    description:
      "Branch, RSM and NSM performance targets will appear here with live achievement once one is created.",
    actionLabel: "New target",
  },
} as const;

export type EmptyPresetKey = keyof typeof EMPTY_PRESETS;

/**
 * Preset empty state. Pass `filtered` when a filter or search is active — it
 * switches both the copy and the illustration to the NO_RESULTS road.
 */
export function PresetEmptyState({
  preset,
  filtered = false,
  onAction,
  onClearFilters,
  size = "md",
  className,
}: {
  preset: EmptyPresetKey;
  filtered?: boolean;
  onAction?: () => void;
  onClearFilters?: () => void;
  size?: "sm" | "md";
  className?: string;
}) {
  const p = EMPTY_PRESETS[preset];

  if (filtered) {
    return (
      <EmptyState
        variant="no-results"
        title="No matching results"
        description="No records match the current filters. Try clearing them or widening your search."
        secondaryAction={
          onClearFilters ? { label: "Clear filters", onClick: onClearFilters } : undefined
        }
        size={size}
        className={className}
      />
    );
  }

  // A clear queue is success, not absence — it gets the tick, not the plus.
  const isGoodNews =
    preset === "notifications" ||
    preset === "tasks" ||
    preset === "queue" ||
    preset === "deficiencies";

  const actionLabel = "actionLabel" in p ? p.actionLabel : undefined;

  return (
    <EmptyState
      variant={isGoodNews ? "all-clear" : "first-run"}
      title={p.title}
      description={p.description}
      action={
        actionLabel && onAction ? { label: actionLabel, onClick: onAction } : undefined
      }
      size={size}
      className={className}
    />
  );
}
