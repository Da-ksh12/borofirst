/**
 * The two steps nothing else in the app triggered: work out commission for
 * disbursed files, and turn approved partner commission into payouts.
 */
import { useState } from "react";
import { Calculator, Wallet } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { rpc } from "@/data/client.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { usePermissions } from "@/hooks/use-iam.ts";

export default function CommissionRun() {
  const perms = usePermissions();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"calc" | "pay" | null>(null);
  const canCalculate = perms.isSuperAdmin || perms.can("commissions", "create");
  const canPay = perms.isSuperAdmin || perms.can("payouts", "create");
  const refresh = () => void qc.invalidateQueries();

  const calculate = async () => {
    setBusy("calc");
    try {
      const sb = requireSupabase();
      const [files, done] = await Promise.all([
        sb.from("disbursements").select("id").is("deleted_at", null).limit(1000),
        sb.from("commission_earnings").select("disbursement_id").limit(5000),
      ]);
      if (files.error) throw toAppError(files.error);
      if (done.error) throw toAppError(done.error);
      const have = new Set(((done.data ?? []) as { disbursement_id: string | null }[]).map((r) => r.disbursement_id));
      const todo = ((files.data ?? []) as { id: string }[]).filter((d) => !have.has(d.id));
      let worked = 0;
      const problems = new Map<string, number>();
      for (const d of todo) {
        try {
          await rpc("calculate_commissions", { p_disbursement_id: d.id });
          worked++;
        } catch (e) {
          // The database's "no approved rule" refusal reaches the browser as a
          // bare "Something went wrong", so say what to do about it.
          const raw = toAppError(e).message;
          const m = /something went wrong/i.test(raw)
            ? "No approved commission term applies. Add it on the product's Commission tab, dated on or before the disbursement, and approve it."
            : raw;
          problems.set(m, (problems.get(m) ?? 0) + 1);
        }
      }
      refresh();
      if (!todo.length) notify.success("Every disbursement already has its commission.");
      else if (worked) notify.success(`Commission calculated for ${worked} of ${todo.length} disbursement(s)`);
      for (const [message, n] of problems) notify.error(message, `${n} disbursement(s) not calculated`);
    } catch (e) {
      notify.error(e, "Could not calculate commission");
    } finally {
      setBusy(null);
    }
  };

  const preparePayouts = async () => {
    setBusy("pay");
    try {
      const { data, error } = await requireSupabase().from("commission_earnings")
        .select("id,partner_id,employee_id,rule_kind").eq("status", "approved").in("rule_kind", ["partner_payable", "employee_incentive"]);
      if (error) throw toAppError(error);
      const groups = new Map<string, { type: "partner" | "employee"; id: string; earnings: string[] }>();
      for (const r of (data ?? []) as { id: string; partner_id: string | null; employee_id: string | null; rule_kind: string }[]) {
        const type = r.rule_kind === "partner_payable" ? "partner" : "employee";
        const id = type === "partner" ? r.partner_id : r.employee_id;
        if (!id) continue;
        const g = groups.get(type + id) ?? { type, id, earnings: [] };
        g.earnings.push(r.id);
        groups.set(type + id, g);
      }
      if (!groups.size) return notify.error("Approve partner commission or staff incentive first.", "Nothing to pay out");
      let made = 0;
      for (const g of groups.values()) {
        try {
          await rpc("create_payout", { p_beneficiary_type: g.type, p_beneficiary_id: g.id, p_earning_ids: g.earnings });
          made++;
        } catch (e) {
          notify.error(e, "A payout could not be prepared");
        }
      }
      refresh();
      if (made) notify.success(`${made} payout(s) prepared — approve them in Payout Management`);
    } catch (e) {
      notify.error(e, "Could not prepare payouts");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {canCalculate && (
        <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!!busy} onClick={() => void calculate()}>
          <Calculator className="size-3.5" /> {busy === "calc" ? "Calculating…" : "Calculate from disbursements"}
        </Button>
      )}
      {canPay && (
        <Button size="sm" className="gap-1.5 text-xs cursor-pointer" disabled={!!busy} onClick={() => void preparePayouts()}>
          <Wallet className="size-3.5" /> {busy === "pay" ? "Preparing…" : "Prepare payouts"}
        </Button>
      )}
    </>
  );
}
