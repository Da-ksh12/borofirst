/**
 * Delimited export, shared by `DataTable` and the dashboard export buttons.
 *
 * This logic lived inside `data-table.tsx` and was therefore unavailable to
 * anything that was not a table — which is why seven dashboard "Export"
 * buttons had no handler at all. Extracting it makes the button real without
 * a second, subtly different implementation of the escaping rules.
 *
 * ── Two things here are security, not formatting ────────────────────────────
 * 1. A cell beginning `=`, `+`, `-` or `@` is treated by Excel as a formula.
 *    Exported customer data must not execute when someone opens the file, so
 *    such cells are prefixed with a tab.
 * 2. The UTF-8 BOM makes Excel read the file as UTF-8 rather than the system
 *    codepage, which otherwise mangles ₹ and every non-Latin name in the book.
 */

import { notify } from "@/lib/toast.ts";

/** Registered by the signed-in shell (permissions/exports.ts): may this person download from this page? */
let exportGuard: (() => boolean) | null = null;
export function setExportGuard(fn: (() => boolean) | null): void {
  exportGuard = fn;
}

/** False (with a short message) when this person's role may not download from this page. */
export function mayExportNow(): boolean {
  if (exportGuard && !exportGuard()) {
    notify.warning("Download not allowed", "Your role does not include the Export tick for this page. Ask your administrator.");
    return false;
  }
  return true;
}

export type ExportColumn<T> = {
  header: string;
  value: (row: T) => string | number | null;
};

function escapeCell(v: string | number | null): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  const safe = /^[=+\-@]/.test(s) ? `\t${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toDelimited<T>(rows: T[], columns: ExportColumn<T>[]): string {
  const lines = [
    columns.map((c) => escapeCell(c.header)).join(","),
    ...rows.map((r) => columns.map((c) => escapeCell(c.value(r))).join(",")),
  ];
  return lines.join("\r\n");
}

/**
 * Trigger a browser download.
 *
 * The object URL is revoked on the next macrotask rather than immediately
 * after `click()`. Revoking synchronously races the browser's fetch of the
 * blob and drops the download in some builds — a bug that reproduces on slower
 * machines and never on the developer's.
 */
export function downloadDelimited(
  content: string,
  fileName: string,
  format: "csv" | "xls" = "csv",
): void {
  if (!mayExportNow()) return;
  const blob = new Blob(["﻿" + content], {
    type:
      format === "csv"
        ? "text/csv;charset=utf-8"
        : "application/vnd.ms-excel;charset=utf-8",
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}-${new Date().toISOString().slice(0, 10)}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** One-call export used by dashboard headers. */
export function exportRows<T>(
  rows: T[],
  columns: ExportColumn<T>[],
  fileName: string,
  format: "csv" | "xls" = "csv",
): void {
  downloadDelimited(toDelimited(rows, columns), fileName, format);
}

/**
 * Flatten a dashboard's KPI tiles into exportable rows.
 *
 * Dashboards show a handful of figures rather than a row set, so "export" here
 * means the metrics on screen — the same numbers the user is looking at, with
 * nothing added or recomputed. A tile with no value exports as blank, not 0:
 * the distinction between "none" and "not measured" survives into the file.
 */
export type MetricRow = { metric: string; value: string; detail?: string };

export const METRIC_COLUMNS: ExportColumn<MetricRow>[] = [
  { header: "Metric", value: (r) => r.metric },
  { header: "Value", value: (r) => r.value },
  { header: "Detail", value: (r) => r.detail ?? "" },
];

export function exportMetrics(rows: MetricRow[], fileName: string): void {
  exportRows(rows, METRIC_COLUMNS, fileName);
}
