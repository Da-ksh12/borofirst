/**
 * Customer KYC.
 *
 * `customer_kyc` (0006) — real RLS already in production: `kyc.view`
 * permission for staff (queue-wide, no department/org scoping beyond the
 * permission itself), `customer_id = auth_customer_id()` for a customer's own
 * record. No prior UI ever queried this table — see
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

const KYC_COLUMNS =
  "id,customer_id,status,pan_status,aadhaar_status,address_status,photo_status," +
  "reviewed_at,approved_at,created_at,updated_at";

export type KycRecord = {
  id: string;
  customer_id: string;
  status: string;
  pan_status: string;
  aadhaar_status: string;
  address_status: string;
  photo_status: string;
  reviewed_at: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

type KycQueueQueryRow = KycRecord & {
  customers: { first_name: string; last_name: string | null; customer_code: string } | null;
};

export type KycQueueRow = KycRecord & {
  customer_name: string;
  customer_code: string;
};

export function useKycQueue(status?: string, limit = 200) {
  return useQuery({
    queryKey: ["kyc", "queue", status ?? null, limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<KycQueueRow[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("customer_kyc")
        .select(`${KYC_COLUMNS},customers(first_name,last_name,customer_code)`)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (status && status !== "All") q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      const rows = (data ?? []) as unknown as KycQueueQueryRow[];
      return rows.map((r) => ({
        ...r,
        customer_name: r.customers ? `${r.customers.first_name} ${r.customers.last_name ?? ""}`.trim() : "—",
        customer_code: r.customers?.customer_code ?? "—",
      }));
    },
  });
}

/** The caller's own KYC record — null if they haven't started KYC yet. */
export function useMyKyc(customerId: string | null | undefined) {
  return useQuery({
    queryKey: ["kyc", "mine", customerId],
    enabled: isSupabaseConfigured && Boolean(customerId),
    queryFn: async (): Promise<KycRecord | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("customer_kyc")
        .select(KYC_COLUMNS)
        .eq("customer_id", customerId!)
        .maybeSingle();
      if (error) throw toAppError(error);
      return (data ?? null) as KycRecord | null;
    },
  });
}
