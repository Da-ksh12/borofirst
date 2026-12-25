/**
 * Shared dashboard UI primitives
 * KPI cards, chart placeholders, table placeholders, filter bars, quick action lists
 */
import { motion } from "motion/react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils.ts";
import {
  ArrowUpRight, ArrowDownRight, ArrowRight, ChevronDown, CheckCircle2,
  type LucideIcon, InboxIcon,
} from "lucide-react";

// ── KPI Card ─────────────────────────────────────────────────────────────────

type KpiProps = {
  label: string;
  value?: string;
  change?: string;
  positive?: boolean;
  icon: LucideIcon;
  iconColor?: string;
  delay?: number;
  sub?: string;
};

export function KpiCard({ label, value, change, positive = true, icon: Icon, iconColor, delay = 0, sub }: KpiProps) {
  const isEmpty = !value || value === "--" || value === "-";
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay }}
      className="rounded-2xl p-5 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 cursor-default"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 2px 10px oklch(0.38 0.12 245 / 4%)",
      }}
    >
      <div className="flex items-start justify-between mb-3">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{ background: iconColor ? `${iconColor}18` : "oklch(0.38 0.12 245 / 8%)" }}
        >
          <Icon className="w-5 h-5" style={{ color: iconColor ?? "oklch(0.38 0.12 245)" }} />
        </div>
        {!isEmpty && change && (
          <span
            className={cn(
              "flex items-center gap-0.5 text-[11px] font-semibold px-2 py-1 rounded-lg",
              positive ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-danger",
            )}
          >
            {positive ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {change}
          </span>
        )}
      </div>
      {isEmpty ? (
        <div>
          <div className="h-7 w-12 rounded-lg bg-secondary mb-1.5" />
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-[10px] text-muted-foreground/60 mt-0.5">No data yet</p>
        </div>
      ) : (
        <div>
          <p className="text-2xl font-bold text-foreground tracking-tight">{value}</p>
          <p className="text-sm text-muted-foreground mt-0.5">{label}</p>
          {sub && <p className="text-xs text-muted-foreground/70 mt-1">{sub}</p>}
        </div>
      )}
    </motion.div>
  );
}

// ── Section Header ────────────────────────────────────────────────────────────

type SectionHeaderProps = {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  delay?: number;
};

export function SectionHeader({ title, subtitle, actions, delay = 0 }: SectionHeaderProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className="flex items-start justify-between gap-4 flex-wrap"
    >
      <div>
        <h2 className="text-xl font-bold text-foreground">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
    </motion.div>
  );
}

// ── Chart Placeholder ─────────────────────────────────────────────────────────

type ChartPlaceholderProps = {
  title: string;
  subtitle?: string;
  height?: string;
  type?: "bar" | "line" | "area" | "donut";
  delay?: number;
};

export function ChartPlaceholder({ title, subtitle, height = "h-52", type = "bar", delay = 0 }: ChartPlaceholderProps) {
  const bars = [40, 55, 35, 60, 45, 70, 50, 65, 38, 72, 42, 58];
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay }}
      className={cn("rounded-2xl p-5 flex flex-col relative overflow-hidden", height)}
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 2px 10px oklch(0.38 0.12 245 / 4%)",
      }}
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        <span
          className="text-[10px] font-semibold px-2.5 py-1 rounded-lg"
          style={{ background: "oklch(0.94 0.02 220)", color: "oklch(0.52 0.04 240)" }}
        >
          Awaiting data
        </span>
      </div>
      <div className="flex-1 relative overflow-hidden opacity-30">
        {(type === "bar" || type === "area" || type === "line") && (
          <div className="absolute inset-0 flex items-end gap-1.5 px-2 pb-1">
            {bars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-sm"
                style={{
                  height: `${h}%`,
                  background:
                    type === "area"
                      ? `linear-gradient(to top, oklch(0.54 0.15 155 / 60%), oklch(0.54 0.15 155 / 20%))`
                      : `linear-gradient(to top, oklch(0.38 0.12 245 / 80%), oklch(0.50 0.12 245 / 40%))`,
                }}
              />
            ))}
          </div>
        )}
        {type === "donut" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="relative w-28 h-28">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="oklch(0.89 0.015 230)" strokeWidth="3.8" />
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="oklch(0.38 0.12 245 / 60%)" strokeWidth="3.8" strokeDasharray="62 38" />
                <circle cx="18" cy="18" r="15.9" fill="none" stroke="oklch(0.54 0.15 155 / 60%)" strokeWidth="3.8" strokeDasharray="22 78" strokeDashoffset="-62" />
              </svg>
            </div>
          </div>
        )}
      </div>
      {/* No data overlay */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="text-center">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center mx-auto mb-1.5"
            style={{ background: "oklch(0.94 0.02 220)" }}
          >
            <InboxIcon className="w-4 h-4 text-muted-foreground" />
          </div>
          <p className="text-xs text-muted-foreground font-medium">No data available yet</p>
        </div>
      </div>
    </motion.div>
  );
}

// ── Table Placeholder (empty state) ──────────────────────────────────────────

type TablePlaceholderProps = {
  title: string;
  subtitle?: string;
  columns: string[];
  rowCount?: number;
  delay?: number;
  actions?: React.ReactNode;
  emptyMessage?: string;
  emptyDetail?: string;
};

export function TablePlaceholder({
  title,
  subtitle,
  columns,
  delay = 0,
  actions,
  emptyMessage = "No records yet",
  emptyDetail = "Data will appear here once available",
}: TablePlaceholderProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="rounded-2xl overflow-hidden"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 2px 10px oklch(0.38 0.12 245 / 4%)",
      }}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-border">
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <FilterPill label="All" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: "oklch(0.975 0.005 220)" }}>
              {columns.map((col) => (
                <th
                  key={col}
                  className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground whitespace-nowrap"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
        </table>
      </div>
      {/* Empty state */}
      <div className="flex flex-col items-center justify-center py-12 px-5">
        <div
          className="w-11 h-11 rounded-2xl flex items-center justify-center mb-3"
          style={{ background: "oklch(0.94 0.02 220)" }}
        >
          <InboxIcon className="w-5 h-5 text-muted-foreground" />
        </div>
        <p className="text-sm font-semibold text-foreground mb-1">{emptyMessage}</p>
        <p className="text-xs text-muted-foreground text-center max-w-[220px]">{emptyDetail}</p>
      </div>
      <div className="px-5 py-3 border-t border-border">
        <p className="text-xs text-muted-foreground">No results to display</p>
      </div>
    </motion.div>
  );
}

// ── Filter Bar ────────────────────────────────────────────────────────────────

type FilterBarProps = {
  filters: string[];
  active?: string;
  delay?: number;
};

export function FilterBar({ filters, active, delay = 0 }: FilterBarProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, delay }}
      className="flex items-center gap-1.5 flex-wrap"
    >
      {filters.map((f) => (
        <button
          key={f}
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer",
            f === (active ?? filters[0])
              ? "text-white shadow-sm"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary",
          )}
          style={
            f === (active ?? filters[0])
              ? { background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }
              : {}
          }
        >
          {f}
        </button>
      ))}
    </motion.div>
  );
}

// ── Filter Pill ───────────────────────────────────────────────────────────────

export function FilterPill({ label }: { label: string }) {
  return (
    <button className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary hover:bg-secondary/80 px-2.5 py-1 rounded-lg transition-colors cursor-pointer">
      {label}
      <ChevronDown className="w-3 h-3" />
    </button>
  );
}

// ── Quick Action Button ───────────────────────────────────────────────────────

type QuickActionProps = {
  icon: LucideIcon;
  label: string;
  description?: string;
  iconColor?: string;
  onClick?: () => void;
};

export function QuickAction({ icon: Icon, label, description, iconColor, onClick }: QuickActionProps) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 p-3 rounded-xl hover:bg-secondary/70 transition-all duration-150 group cursor-pointer text-left w-full"
    >
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform"
        style={{ background: iconColor ? `${iconColor}18` : "oklch(0.38 0.12 245 / 8%)" }}
      >
        <Icon className="w-4 h-4" style={{ color: iconColor ?? "oklch(0.38 0.12 245)" }} />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        {description && <p className="text-xs text-muted-foreground truncate">{description}</p>}
      </div>
    </button>
  );
}

// ── Status Badge ──────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  active:    "bg-emerald-50 text-emerald-700",
  pending:   "bg-amber-50 text-amber-600",
  inactive:  "bg-muted text-muted-foreground",
  approved:  "bg-blue-50 text-blue-700",
  rejected:  "bg-red-50 text-danger",
  completed: "bg-emerald-50 text-emerald-700",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize", STATUS_STYLES[status] ?? "bg-secondary text-muted-foreground")}>
      {status}
    </span>
  );
}

// ── Dark Stats Card (for accent panels) ──────────────────────────────────────

type DarkStatProps = {
  label: string;
  value?: string;
  icon: LucideIcon;
  delay?: number;
};

export function DarkStatCard({ label, value, icon: Icon, delay = 0 }: DarkStatProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay }}
      className="rounded-2xl p-4 hover:opacity-90 transition-opacity cursor-default"
      style={{
        background: "linear-gradient(135deg, oklch(0.22 0.08 245), oklch(0.18 0.065 252))",
        border: "1px solid oklch(1 0 0 / 8%)",
      }}
    >
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center mb-3"
        style={{ background: "oklch(1 0 0 / 10%)" }}
      >
        <Icon className="w-4 h-4 text-white/70" />
      </div>
      {value ? (
        <p className="text-lg font-bold text-white">{value}</p>
      ) : (
        <div className="h-5 w-10 rounded bg-white/10 mb-0.5" />
      )}
      <p className="text-xs text-white/50 mt-0.5">{label}</p>
    </motion.div>
  );
}

// ── Operational Panel (empty state card) ─────────────────────────────────────

type OperationalPanelProps = {
  title: string;
  subtitle?: string;
  message: string;
  detail?: string;
  icon: LucideIcon;
  iconColor?: string;
  delay?: number;
  actions?: React.ReactNode;
};

export function OperationalPanel({
  title, subtitle, message, detail, icon: Icon, iconColor, delay = 0, actions,
}: OperationalPanelProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="bg-card rounded-2xl border border-border shadow-sm p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-sm font-bold text-foreground">{title}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        {actions}
      </div>
      <div className="flex flex-col items-center py-8 text-center">
        <div
          className="w-11 h-11 rounded-2xl flex items-center justify-center mb-3"
          style={{ background: iconColor ? `${iconColor}12` : "oklch(0.94 0.02 220)" }}
        >
          <Icon className="w-5 h-5" style={{ color: iconColor ?? "oklch(0.52 0.04 240)" }} />
        </div>
        <p className="text-sm font-semibold text-foreground mb-1">{message}</p>
        {detail && <p className="text-xs text-muted-foreground max-w-[200px] leading-relaxed">{detail}</p>}
      </div>
    </motion.div>
  );
}

// ── Attention Panel (real, actionable counts — not an empty state) ──────────

export type AttentionItem = {
  label: string;
  count: number;
  href: string;
  icon: LucideIcon;
  iconColor?: string;
};

type AttentionPanelProps = {
  title: string;
  subtitle?: string;
  items: AttentionItem[];
  isLoading?: boolean;
  delay?: number;
};

/** Only items with a count > 0 render — a zero-count row is not "attention",
 *  it is noise. `isLoading` shows skeleton rows rather than a misleading 0. */
export function AttentionPanel({ title, subtitle, items, isLoading, delay = 0 }: AttentionPanelProps) {
  const total = items.reduce((a, i) => a + i.count, 0);
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="bg-card rounded-2xl border border-border shadow-sm p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-sm font-bold text-foreground">{title}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
        {!isLoading && total > 0 && (
          <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-amber-50 text-amber-700">
            {total} to review
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.label} className="h-12 rounded-xl bg-secondary animate-pulse" />
          ))}
        </div>
      ) : total === 0 ? (
        <div className="flex flex-col items-center py-8 text-center">
          <div
            className="w-11 h-11 rounded-2xl flex items-center justify-center mb-3"
            style={{ background: "oklch(0.54 0.15 155 / 10%)" }}
          >
            <CheckCircle2 className="w-5 h-5" style={{ color: "oklch(0.42 0.15 155)" }} />
          </div>
          <p className="text-sm font-semibold text-foreground mb-1">All caught up</p>
          <p className="text-xs text-muted-foreground">Nothing needs your attention right now.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {items
            .filter((item) => item.count > 0)
            .map((item) => (
              <Link
                key={item.label}
                to={item.href}
                className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-secondary/70 transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: item.iconColor ? `${item.iconColor}18` : "oklch(0.55 0.18 30 / 10%)" }}
                  >
                    <item.icon className="w-4 h-4" style={{ color: item.iconColor ?? "oklch(0.55 0.18 30)" }} />
                  </div>
                  <p className="text-sm font-medium text-foreground truncate">{item.label}</p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className="text-sm font-bold text-foreground">{item.count}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            ))}
        </div>
      )}
    </motion.div>
  );
}
