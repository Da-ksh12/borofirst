/**
 * Which tick lets a person download from which screen.
 *
 * Reading a list on screen can never be fully prevented from being copied, so this controls the
 * download buttons and the file creation itself: the Export button is hidden, and the download
 * function refuses (lib/export.ts calls the guard registered here). While the database rules are
 * not installed yet the old behaviour (everyone who can open the screen may export) stays.
 */
import { useContext, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { IamContext } from "@/providers/iam-context.ts";
import { setExportGuard } from "@/lib/export.ts";
import { useWiringReady } from "@/permissions/wiring.ts";
import { hasPermission, isSuperAdmin } from "@/permissions/engine.ts";
import type { ResolvedAuthContext } from "@/permissions/types.ts";

const under = (path: string, ...prefixes: string[]) => prefixes.some((x) => path === x || path.startsWith(x + "/"));

/** The tick that controls downloads on a page. Anything not listed falls under `reports.export`. */
export function exportCodeForPath(pathname: string): string {
  const p = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (under(p, "/leads", "/employee/leads", "/manager/pipeline", "/partner-hub", "/admin/assignments", "/ops/leads", "/followups",
    "/referrals", "/portfolio/referrals", "/login/handover", "/ops/partners")) return "leads.export";
  if (under(p, "/customers", "/kyc", "/portfolio", "/ops/customers", "/customer")) return "customers.export";
  if (under(p, "/applications", "/bank", "/bank-process", "/credit", "/login", "/ops/loans", "/ops/branches", "/ops/lenders",
    "/legal-desk", "/valuation-desk", "/my-applications", "/ops/exceptions")) return "applications.export";
  if (under(p, "/commissions", "/partner/commissions", "/channel/commission-structure")) return "commissions.export";
  if (under(p, "/payouts", "/transactions", "/partner/payouts")) return "payouts.export";
  if (under(p, "/ledger")) return "ledger.export";
  if (under(p, "/financials", "/invoices", "/finance", "/masters/payout-structure")) return "financials.export";
  if (under(p, "/analytics", "/dashboard")) return "analytics.export";
  if (under(p, "/activity")) return "audit_logs.export";
  return "reports.export";
}

function exportAllowed(ctx: ResolvedAuthContext | null, wired: boolean, code: string): boolean {
  if (!ctx) return true;
  if (isSuperAdmin(ctx) || hasPermission(ctx, code)) return true;
  return !wired;
}

/** May this person download from the page they are on (or from `code`'s page)? */
export function useCanExport(code?: string): boolean {
  const ctx = useContext(IamContext)?.context ?? null;
  const wired = useWiringReady(!!ctx);
  const { pathname } = useLocation();
  return exportAllowed(ctx, wired, code ?? exportCodeForPath(pathname));
}

/** Mounted once in the signed-in shell: makes `downloadDelimited` obey the rules whatever button called it. */
export function useExportGuard(): void {
  const ctx = useContext(IamContext)?.context ?? null;
  const wired = useWiringReady(!!ctx);
  useEffect(() => {
    setExportGuard(() => exportAllowed(ctx, wired, exportCodeForPath(window.location.pathname)));
    return () => setExportGuard(null);
  }, [ctx, wired]);
}
