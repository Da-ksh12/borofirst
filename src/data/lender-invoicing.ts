/**
 * How invoices to ONE bank are made: its billing offices by state (GST state code, GSTIN,
 * address) and its defaults (GST rate, SAC, due days, reverse charge, business-unit name,
 * partner code, standing note). Migration 0095. The new-invoice screen fills itself from
 * these; until the database update is run both lists simply read as "nothing set up yet".
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { needsUpdate, NeedsUpdateError } from "@/data/invoices.ts";

const db = () => requireSupabase() as any;
const must = <T,>(r: { data: T; error: any }): T => {
  if (r.error) {
    if (needsUpdate(r.error)) throw new NeedsUpdateError("needs-update");
    throw toAppError(r.error);
  }
  return r.data;
};

export type InvoiceSettings = {
  lender_id: string;
  gst_rate: number | null;
  sac_code: string | null;
  due_days: number | null;
  reverse_charge: boolean;
  business_unit: string | null;
  partner_code: string | null;
  invoice_note: string | null;
};

export type BillingAddress = {
  id: string;
  lender_id: string;
  state_code: string;
  label: string | null;
  gstin: string | null;
  address: string;
  is_default: boolean;
  is_active: boolean;
};

const invalidate = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["lender-invoicing"] });

/** The bank's invoice defaults, or null when none are saved. Errors with `needsUpdate` before the database update. */
export function useLenderInvoiceSettings(lenderId: string | undefined) {
  return useQuery({
    queryKey: ["lender-invoicing", "settings", lenderId],
    enabled: isSupabaseConfigured && !!lenderId,
    retry: false,
    queryFn: async (): Promise<InvoiceSettings | null> => {
      const row = must<any>(await db().from("lender_invoice_settings").select("*").eq("lender_id", lenderId).maybeSingle());
      return row ? { ...row, gst_rate: row.gst_rate == null ? null : Number(row.gst_rate) } : null;
    },
  });
}

export function useSaveInvoiceSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: InvoiceSettings) => {
      must(await db().from("lender_invoice_settings").upsert(v, { onConflict: "lender_id" }).select("lender_id"));
    },
    onSuccess: () => void invalidate(qc),
  });
}

export function useBillingAddresses(lenderId: string | undefined) {
  return useQuery({
    queryKey: ["lender-invoicing", "addresses", lenderId],
    enabled: isSupabaseConfigured && !!lenderId,
    retry: false,
    queryFn: async (): Promise<BillingAddress[]> =>
      must<any[]>(await db().from("lender_billing_addresses")
        .select("id,lender_id,state_code,label,gstin,address,is_default,is_active")
        .eq("lender_id", lenderId).is("deleted_at", null).order("is_default", { ascending: false }).order("state_code")),
  });
}

export type BillingAddressInput = {
  lender_id: string; state_code: string; label: string | null; gstin: string | null; address: string; is_default: boolean; is_active: boolean;
};

export function useSaveBillingAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: BillingAddressInput }) => {
      if (id) {
        const rows = must<any[]>(await db().from("lender_billing_addresses").update(input).eq("id", id).select("id"));
        if (!rows.length) throw new Error("You do not have permission to change this billing office.");
      } else {
        must(await db().from("lender_billing_addresses").insert(input).select("id"));
      }
    },
    onSuccess: () => void invalidate(qc),
  });
}

export function useRemoveBillingAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = must<any[]>(await db().from("lender_billing_addresses").update({ deleted_at: new Date().toISOString(), is_active: false, is_default: false }).eq("id", id).select("id"));
      if (!rows.length) throw new Error("You do not have permission to remove this billing office.");
    },
    onSuccess: () => void invalidate(qc),
  });
}

/** What the new-invoice screen picks for a bank: the default office (or the one for a state) plus the defaults. */
export function pickBillingOffice(addresses: BillingAddress[] | undefined, stateCode?: string): BillingAddress | undefined {
  const live = (addresses ?? []).filter((a) => a.is_active);
  return (stateCode ? live.find((a) => a.state_code === stateCode) : undefined) ?? live.find((a) => a.is_default) ?? live[0];
}
