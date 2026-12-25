import { StatusChip, type StatusTone } from "@/components/ui/status-chip.tsx";

/** Small coloured pill with an explicit tone (the tone is shown with a dot AND text, not colour alone). */
export function StatChip({ tone, children }: { tone: StatusTone; children: string }) {
  return <StatusChip status={children} tone={tone} label={children} size="sm" />;
}

/** ₹12,50,000 → "₹12.5 L"; ₹2,00,00,000 → "₹2 Cr" — the shorthand bankers read at a glance. */
export function inrShort(n: number | null | undefined): string {
  if (n == null) return "—";
  const t = (x: number) => String(Number(x.toFixed(2)));
  if (n >= 1e7) return `₹${t(n / 1e7)} Cr`;
  if (n >= 1e5) return `₹${t(n / 1e5)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

export const pct = (n: number | null | undefined) => (n == null ? "—" : `${Number(n)}%`);
export const range = (a: number | null, b: number | null, unit = "") =>
  a == null && b == null ? "—" : `${a ?? "…"} – ${b ?? "…"}${unit}`;
