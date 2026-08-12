/**
 * Shared operational page layout for department-specific queues and workflows.
 * Used across Finance, Bank, Employee, Manager, Admin, Partner, Customer pages.
 */
import { motion } from "motion/react";
import { cn } from "@/lib/utils.ts";
import type { LucideIcon } from "lucide-react";
import { InboxIcon, Filter, Search, RefreshCw, Download, Plus } from "lucide-react";

// ── Page Header ───────────────────────────────────────────────────────────────
type PageHeaderProps = {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  iconColor?: string;
  actions?: React.ReactNode;
};

export function PageHeader({ title, subtitle, icon: Icon, iconColor = "oklch(0.38 0.12 245)", actions }: PageHeaderProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32 }}
      className="flex items-start justify-between gap-4 flex-wrap"
    >
      <div className="flex items-center gap-3">
        <div
          className="w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0"
          style={{ background: `${iconColor}18`, border: `1.5px solid ${iconColor}28` }}
        >
          <Icon className="w-5 h-5" style={{ color: iconColor }} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-foreground tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </motion.div>
  );
}

// ── Status Badge ──────────────────────────────────────────────────────────────
type StatusBadgeProps = {
  label: string;
  color: "blue" | "green" | "amber" | "red" | "slate" | "purple" | "cyan";
};

const STATUS_COLORS: Record<StatusBadgeProps["color"], string> = {
  blue:   "bg-blue-50 text-blue-700 border-blue-100",
  green:  "bg-emerald-50 text-emerald-700 border-emerald-100",
  amber:  "bg-amber-50 text-amber-700 border-amber-100",
  red:    "bg-red-50 text-red-600 border-red-100",
  slate:  "bg-slate-100 text-slate-600 border-slate-200",
  purple: "bg-purple-50 text-purple-700 border-purple-100",
  cyan:   "bg-cyan-50 text-cyan-700 border-cyan-100",
};

export function StatusBadge({ label, color }: StatusBadgeProps) {
  return (
    <span className={cn("inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border", STATUS_COLORS[color])}>
      <span className="w-1.5 h-1.5 rounded-full mr-1.5 opacity-80" style={{ background: "currentColor" }} />
      {label}
    </span>
  );
}

// ── Queue Stats Row ───────────────────────────────────────────────────────────
type QueueStatProps = {
  label: string;
  count: number | string;
  color?: string;
  delay?: number;
};

export function QueueStat({ label, count, color = "oklch(0.38 0.12 245)", delay = 0 }: QueueStatProps) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, delay }}
      className="flex-1 min-w-0 rounded-2xl p-4 text-center hover:shadow-md transition-all duration-200"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 1px 6px oklch(0 0 0 / 3%)",
      }}
    >
      <div className="text-2xl font-black" style={{ color }}>
        {typeof count === "number" && count === 0 ? "—" : count}
      </div>
      <div className="text-xs text-muted-foreground mt-0.5 font-medium">{label}</div>
    </motion.div>
  );
}

// ── Search & Filter Bar ───────────────────────────────────────────────────────
type SearchFilterBarProps = {
  placeholder?: string;
  filters?: string[];
  activeFilter?: string;
  onFilterChange?: (f: string) => void;
  delay?: number;
};

export function SearchFilterBar({
  placeholder = "Search...",
  filters = [],
  activeFilter,
  onFilterChange,
  delay = 0,
}: SearchFilterBarProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="flex items-center gap-3 flex-wrap"
    >
      <div
        className="flex items-center gap-2 flex-1 min-w-[200px] rounded-xl px-3 py-2 border"
        style={{ background: "oklch(0.97 0.005 230)", borderColor: "oklch(0.89 0.015 230)" }}
      >
        <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
        <input
          className="flex-1 text-sm bg-transparent outline-none placeholder:text-muted-foreground/60"
          placeholder={placeholder}
          readOnly
        />
      </div>
      {filters.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <Filter className="w-3.5 h-3.5 text-muted-foreground" />
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => onFilterChange?.(f)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer",
                activeFilter === f
                  ? "text-white border-transparent"
                  : "bg-white text-muted-foreground border-border hover:text-foreground hover:border-foreground/20",
              )}
              style={
                activeFilter === f
                  ? { background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))", borderColor: "transparent" }
                  : {}
              }
            >
              {f}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}

// ── Empty Queue ───────────────────────────────────────────────────────────────
type EmptyQueueProps = {
  title: string;
  description: string;
  icon?: LucideIcon;
  delay?: number;
};

export function EmptyQueue({ title, description, icon: Icon = InboxIcon, delay = 0 }: EmptyQueueProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4, delay }}
      className="flex flex-col items-center justify-center py-16 text-center"
    >
      <div
        className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
        style={{ background: "oklch(0.38 0.12 245 / 7%)" }}
      >
        <Icon className="w-7 h-7" style={{ color: "oklch(0.38 0.12 245 / 50%)" }} />
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1 max-w-xs">{description}</p>
    </motion.div>
  );
}

// ── Operational Table ─────────────────────────────────────────────────────────
type OperationalTableProps = {
  title: string;
  subtitle?: string;
  columns: string[];
  emptyTitle: string;
  emptyDescription: string;
  emptyIcon?: LucideIcon;
  actions?: React.ReactNode;
  delay?: number;
};

export function OperationalTable({
  title, subtitle, columns, emptyTitle, emptyDescription, emptyIcon, actions, delay = 0,
}: OperationalTableProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay }}
      className="rounded-2xl overflow-hidden"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 2px 12px oklch(0.38 0.12 245 / 4%)",
      }}
    >
      {/* Table header */}
      <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <button
            className="w-8 h-8 flex items-center justify-center rounded-lg border hover:bg-secondary transition-colors cursor-pointer"
            style={{ borderColor: "oklch(0.89 0.015 230)" }}
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      </div>

      {/* Column headers */}
      <div
        className="grid px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70"
        style={{
          gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
          borderBottom: "1px solid oklch(0.95 0.008 230)",
          background: "oklch(0.98 0.005 230)",
        }}
      >
        {columns.map((c) => <span key={c}>{c}</span>)}
      </div>

      {/* Empty state */}
      <EmptyQueue title={emptyTitle} description={emptyDescription} icon={emptyIcon} />
    </motion.div>
  );
}

// ── Action Button ─────────────────────────────────────────────────────────────
type ActionButtonProps = {
  label: string;
  icon?: LucideIcon;
  variant?: "primary" | "secondary";
  onClick?: () => void;
};

export function ActionButton({ label, icon: Icon, variant = "secondary", onClick }: ActionButtonProps) {
  if (variant === "primary") {
    return (
      <button
        onClick={onClick}
        className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
        style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}
      >
        {Icon && <Icon className="w-3.5 h-3.5" />} {label}
      </button>
    );
  }
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer bg-white"
    >
      {Icon && <Icon className="w-3.5 h-3.5" />} {label}
    </button>
  );
}

// ── Info Card ─────────────────────────────────────────────────────────────────
type InfoCardProps = {
  title: string;
  items: { label: string; value: string; color?: string }[];
  delay?: number;
};

export function InfoCard({ title, items, delay = 0 }: InfoCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className="rounded-2xl p-5"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
      }}
    >
      <p className="text-sm font-semibold text-foreground mb-3">{title}</p>
      <div className="space-y-2.5">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{item.label}</span>
            <span className="text-xs font-semibold" style={{ color: item.color ?? "inherit" }}>{item.value}</span>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export { Download, Plus };
