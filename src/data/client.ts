/**
 * Data-access helpers shared by every module under `src/data`.
 *
 * Two conventions everything here follows:
 *
 *  1. RPC-FIRST. Borofirst's business logic lives in PostgreSQL — 412 functions
 *     across Phases 04–09. `credit_queue()`, `legal_dashboard()`,
 *     `verification_queue()` and the rest are the API. Reimplementing any of
 *     that as client-side table queries would duplicate logic the database
 *     already owns and enforce none of the invariants it enforces.
 *
 *  2. ERRORS ARE NORMALISED. Every call funnels through `toAppError`, so the UI
 *     handles one error shape rather than PostgrestError, AuthError and
 *     StorageError separately.
 */
import { requireSupabase } from "@/supabase/client.ts";
import { AppError, toAppError } from "@/lib/errors.ts";

/**
 * Call a PostgreSQL function.
 *
 * The generated `Database` type does not describe our RPCs until types are
 * regenerated against the live project, so the client is cast at this single
 * seam rather than at every call site. Return types are supplied by each
 * module's own hand-written interface, which is checked against the SQL
 * signature in `src/data/README.md`.
 */
export async function rpc<T>(
  fn: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const supabase = requireSupabase();
  try {
    const { data, error } = await (
      supabase.rpc as unknown as (
        f: string,
        a: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: unknown }>
    )(fn, args);

    if (error) throw error;
    return data as T;
  } catch (e) {
    throw toAppError(e);
  }
}

/**
 * The database returns at most 1,000 rows per request, whatever limit is asked for. A total added up from one
 * request is therefore wrong once a table passes 1,000 rows. This reads every page (in a stable order) so
 * counts and sums stay right. `page` builds ONE page of the query, ordered by a unique column.
 */
export async function readAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  maxRows = 50_000,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw toAppError(error);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

/** Read rows from a table. Prefer an RPC when one exists. */
export async function selectFrom<T>(
  table: string,
  build: (q: ReturnType<ReturnType<typeof requireSupabase>["from"]>) => unknown,
): Promise<T> {
  const supabase = requireSupabase();
  try {
    const { data, error } = (await build(supabase.from(table))) as {
      data: unknown;
      error: unknown;
    };
    if (error) throw error;
    return data as T;
  } catch (e) {
    throw toAppError(e);
  }
}

/**
 * Format a numeric as Indian currency.
 *
 * `en-IN` grouping is lakh/crore (12,34,567), not thousands — using the
 * default locale would render every amount in a form Indian users misread.
 */
const INR = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return INR.format(value);
}

/** Compact form for dashboard tiles: ₹1.2 Cr, ₹45.0 L, ₹8,500. */
export function formatCurrencyCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_00_00_000) return `₹${(value / 1_00_00_000).toFixed(2)} Cr`;
  if (abs >= 1_00_000) return `₹${(value / 1_00_000).toFixed(1)} L`;
  return INR.format(value);
}

const NUM = new Intl.NumberFormat("en-IN");
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return NUM.format(value);
}

export function formatPercent(
  value: number | null | undefined,
  digits = 1,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

/**
 * A row-level-security policy that hides a row does not make an UPDATE fail —
 * it silently matches zero rows, and the screen would say "Saved" while nothing
 * changed. Update calls ask for the affected ids back (`.select("id")`) and pass
 * them here so that case becomes a clear message instead of a false success.
 */
export function assertUpdated(rows: unknown[] | null, what = "this"): void {
  if (!rows || rows.length === 0) {
    throw new AppError(
      "FORBIDDEN",
      `Nothing was saved. You may not have permission to change ${what}, or it was already removed. Refresh the page and try again.`,
      undefined,
      true,
    );
  }
}
