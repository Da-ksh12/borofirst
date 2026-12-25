/**
 * Add a product in six steps: basics, conditions, documents, banks, process and
 * commission, review. Everything after "basics" is optional and can be filled in
 * later on the product's own page.
 */
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field, FormError } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";
import { useProductCategories, useProducts } from "@/data/products.ts";
import { useLenders } from "@/data/lenders.ts";
import {
  NO_CONDITIONS, addCommissionTerm, approveProduct, conditionErrors, saveConditions, saveDocuments, useLoanWorkflows,
  type Conditions, type WrittenCondition,
} from "@/data/product-detail.ts";
import { ConditionFields, CustomerTypePicker, DocumentPicker, Panel, WrittenConditions, money, range, customerTypeLabel } from "../_components/parts.tsx";

const STEPS = ["Basics", "Conditions", "Documents", "Banks", "Process & commission", "Review"];

type BankRow = { key: number; lenderId: string; rateMin: string; rateMax: string; maxAmount: string; fee: string; sanctionDays: string; disbursalDays: string };
const blankBank = (): BankRow => ({ key: Math.random(), lenderId: "", rateMin: "", rateMax: "", maxAmount: "", fee: "", sanctionDays: "", disbursalDays: "" });
const num = (s: string) => (s.trim() ? Number(s) : null);
const badNumber = (s: string, max = 1e12) => !!s.trim() && (!Number.isFinite(Number(s)) || Number(s) <= 0 || Number(s) > max);

export default function NewProductPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const perms = usePermissions();
  const auth = useAuthContext();
  const company = useMyCompanyId();
  const categories = useProductCategories();
  const products = useProducts();
  const lenders = useLenders();
  const flows = useLoanWorkflows();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure");
  const canCommission = perms.can("financials", "edit");

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [basics, setBasics] = useState({ categoryId: params.get("category") ?? "", name: "", code: "", description: "", minAmount: "", maxAmount: "", minTenure: "", maxTenure: "" });
  const [types, setTypes] = useState<string[]>([]);
  const [cond, setCond] = useState<Conditions>(NO_CONDITIONS);
  const [written, setWritten] = useState<WrittenCondition[]>([]);
  const [docs, setDocs] = useState<Record<string, boolean>>({});
  const [banks, setBanks] = useState<BankRow[]>([]);
  const [checks, setChecks] = useState({ legal: false, technical: false, property: false, insurance: false });
  const [workflowId, setWorkflowId] = useState("");
  const [commission, setCommission] = useState({ bank: "", partner: "" });

  const category = categories.data?.find((c) => c.id === basics.categoryId);
  const suggested = useMemo(() => {
    if (!category) return "";
    const prefix = `${category.code}-`;
    const used = (products.data ?? []).map((p) => (p.code.startsWith(prefix) ? Number(p.code.slice(prefix.length)) : 0)).filter(Number.isFinite);
    return prefix + String(Math.max(0, ...used) + 1).padStart(2, "0");
  }, [category, products.data]);
  const code = (basics.code.trim() || suggested).toUpperCase();
  const set = (patch: Partial<typeof basics>) => setBasics((b) => ({ ...b, ...patch }));

  if (!canWrite) {
    return <div className="content-container p-6"><FormError>Only an administrator can add products.</FormError></div>;
  }

  /** Why the current step can't be left, or null. */
  const problem = (s: number): string | null => {
    if (s === 0) {
      if (!basics.categoryId) return "Pick a category.";
      if (basics.name.trim().length < 2) return "Enter the product name.";
      if ((products.data ?? []).some((p) => p.code.toUpperCase() === code)) return `The code ${code} is already used.`;
      if ([basics.minAmount, basics.maxAmount].some((v) => badNumber(v))) return "Amounts must be numbers above zero.";
      if ([basics.minTenure, basics.maxTenure].some((v) => badNumber(v, 600))) return "Tenure must be a number of months.";
      if (num(basics.minAmount) && num(basics.maxAmount) && Number(basics.maxAmount) < Number(basics.minAmount)) return "Maximum amount is below the minimum.";
      if (num(basics.minTenure) && num(basics.maxTenure) && Number(basics.maxTenure) < Number(basics.minTenure)) return "Maximum tenure is below the minimum.";
    }
    if (s === 1) {
      const first = Object.values(conditionErrors(cond))[0];
      if (first) return first;
    }
    if (s === 3) {
      if (banks.some((b) => !b.lenderId)) return "Pick the bank on every row, or remove the row.";
      if (new Set(banks.map((b) => b.lenderId)).size !== banks.length) return "The same bank is listed twice.";
      if (banks.some((b) => badNumber(b.rateMin, 100) || badNumber(b.rateMax, 100) || badNumber(b.fee, 100))) return "Rates and fees are percentages up to 100.";
      if (banks.some((b) => badNumber(b.maxAmount) || badNumber(b.sanctionDays, 365) || badNumber(b.disbursalDays, 365))) return "Check the amounts and days.";
      if (banks.some((b) => b.rateMin && b.rateMax && Number(b.rateMax) < Number(b.rateMin))) return "A bank's highest rate is below its lowest.";
    }
    if (s === 4 && (badNumber(commission.bank, 100) || badNumber(commission.partner, 100))) return "Commission is a percentage up to 100.";
    return null;
  };

  const next = () => {
    const p = problem(step);
    setError(p);
    if (p) return;
    if (step === 0 && category?.requires_property) setChecks((c) => ({ ...c, property: true, legal: true, technical: true }));
    setStep(step + 1);
  };

  const save = async (approve: boolean) => {
    for (let s = 0; s < 5; s++) {
      const p = problem(s);
      if (p) { setStep(s); setError(p); return; }
    }
    setBusy(true);
    setError(null);
    const sb = requireSupabase();
    const userId = auth!.user.id;
    const { data, error: failed } = await sb.from("products").insert({
      category_id: basics.categoryId, code, name: basics.name.trim(), description: basics.description.trim() || null,
      min_amount: num(basics.minAmount), max_amount: num(basics.maxAmount),
      min_tenure_months: num(basics.minTenure), max_tenure_months: num(basics.maxTenure),
      applicable_categories: types, requires_legal_review: checks.legal, requires_technical_review: checks.technical,
      requires_property: checks.property, requires_insurance: checks.insurance,
      workflow_definition_id: workflowId || null, created_by: userId,
    } as never).select("id").single();
    if (failed) { setBusy(false); setError(toAppError(failed).message); return; }
    const id = (data as unknown as { id: string }).id;

    const missed: string[] = [];
    const attempt = async (what: string, run: () => Promise<unknown>) => {
      try { await run(); } catch (e) { missed.push(`${what}: ${toAppError(e).message}`); }
    };
    await attempt("Conditions", () => saveConditions(id, cond, written, userId));
    if (Object.keys(docs).length) await attempt("Documents", () => saveDocuments(id, docs, userId));
    if (banks.length) {
      await attempt("Banks", async () => {
        const r = await sb.from("lender_products").insert(banks.map((b) => ({
          lender_id: b.lenderId, product_id: id, interest_rate_min: num(b.rateMin), interest_rate_max: num(b.rateMax),
          max_amount: num(b.maxAmount), processing_fee_percent: num(b.fee),
          login_to_sanction_tat_days: num(b.sanctionDays), sanction_to_disbursement_tat_days: num(b.disbursalDays),
          requires_legal_review: checks.legal, requires_technical_review: checks.technical, created_by: userId,
        })) as never);
        if (r.error) throw r.error;
      });
    }
    for (const [kind, value] of [["lender_receivable", commission.bank], ["partner_payable", commission.partner]] as const) {
      if (canCommission && num(value)) {
        await attempt("Commission", () => addCommissionTerm({
          productId: id, productCode: code, productName: basics.name.trim(), companyId: company.data!, userId,
          kind, lenderId: null, ratePercent: Number(value), fixedAmount: null, from: new Date().toISOString().slice(0, 10),
        }));
      }
    }
    if (approve && !missed.length) await attempt("Approval", () => approveProduct(id, userId));
    await qc.invalidateQueries({ queryKey: ["products"] });
    await qc.invalidateQueries({ queryKey: ["lenders"] });
    if (missed.length) notify.error(missed.join(" · "), "Product saved, but some parts were not");
    else notify.success(approve ? "Product created and approved" : "Product saved as a draft");
    void navigate(`/products/${id}`);
  };

  return (
    <div className="content-container max-w-4xl space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to="/products" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> All products</Link>
      <PageHeader title="Add product" subtitle="Six short steps. Only the first is required." icon={ShoppingBag} iconColor="oklch(0.38 0.12 245)" />

      <ol className="flex flex-wrap gap-2" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button type="button" disabled={i > step} onClick={() => { setError(null); setStep(i); }} aria-current={i === step ? "step" : undefined}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${i === step ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"} ${i < step ? "cursor-pointer" : ""}`}>
              <span className="flex size-4 items-center justify-center rounded-full bg-muted text-[10px]">{i < step ? <Check className="size-3" /> : i + 1}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>

      {error && <FormError>{error}</FormError>}

      {step === 0 && (
        <Panel title="Basics">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category" required>
              <Select value={basics.categoryId || undefined} onValueChange={(v) => set({ categoryId: v })}>
                <SelectTrigger className="h-9 w-full text-sm" aria-label="Category"><SelectValue placeholder="Select a category" /></SelectTrigger>
                <SelectContent className="max-h-72">{(categories.data ?? []).filter((c) => c.is_active).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Product code" hint="Filled in for you; change it if you like">
              <Input value={basics.code} placeholder={suggested} onChange={(e) => set({ code: e.target.value })} aria-label="Product code" className="h-9 text-sm" />
            </Field>
            <Field label="Product name" required className="sm:col-span-2">
              <Input value={basics.name} onChange={(e) => set({ name: e.target.value })} aria-label="Product name" placeholder="Home Purchase Loan" className="h-9 text-sm" />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Textarea value={basics.description} onChange={(e) => set({ description: e.target.value })} className="min-h-20 text-sm" />
            </Field>
            <Field label="Minimum amount (₹)"><Input inputMode="decimal" value={basics.minAmount} onChange={(e) => set({ minAmount: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Maximum amount (₹)"><Input inputMode="decimal" value={basics.maxAmount} onChange={(e) => set({ maxAmount: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Minimum tenure (months)"><Input inputMode="numeric" value={basics.minTenure} onChange={(e) => set({ minTenure: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Maximum tenure (months)"><Input inputMode="numeric" value={basics.maxTenure} onChange={(e) => set({ maxTenure: e.target.value })} className="h-9 text-sm" /></Field>
          </div>
          {categories.data?.length === 0 && <p className="mt-3 text-xs text-muted-foreground">There are no categories yet. Import the client's catalogue from the Products page first.</p>}
        </Panel>
      )}

      {step === 1 && (
        <Panel title="Conditions" hint="Who can get this loan">
          <div className="space-y-4">
            <CustomerTypePicker value={types} onChange={setTypes} />
            <ConditionFields values={cond} onChange={setCond} errors={conditionErrors(cond)} />
            <WrittenConditions value={written} onChange={setWritten} />
          </div>
        </Panel>
      )}

      {step === 2 && (
        <Panel title="Documents" hint="Tick what the customer must give. Click the tag to switch between required and optional.">
          <DocumentPicker value={docs} onChange={setDocs} />
        </Panel>
      )}

      {step === 3 && (
        <Panel title="Banks" hint="Each bank has its own rate, limit, fee and approval time. More detail can be added later."
          action={<Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setBanks([...banks, blankBank()])}><Plus className="size-3.5" /> Add bank</Button>}>
          {banks.length === 0 && <p className="text-sm text-muted-foreground">No banks added. You can add them later.</p>}
          <div className="space-y-3">
            {banks.map((b) => {
              const patch = (p: Partial<BankRow>) => setBanks(banks.map((x) => (x.key === b.key ? { ...x, ...p } : x)));
              const small = (k: keyof BankRow, label: string) => (
                <Field label={label}><Input inputMode="decimal" aria-label={label} value={String(b[k])} onChange={(e) => patch({ [k]: e.target.value })} className="h-9 text-sm" /></Field>
              );
              return (
                <div key={b.key} className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-end gap-2">
                    <Field label="Bank or lender" required className="flex-1">
                      <Combobox options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name, hint: l.code }))} value={b.lenderId} onChange={(v) => patch({ lenderId: v })}
                        loading={lenders.isLoading} placeholder="Select the bank" searchPlaceholder="Search banks…" emptyText="No banks yet — add them in Bank Master." />
                    </Field>
                    <Button type="button" size="icon" variant="ghost" aria-label="Remove bank" className="cursor-pointer text-danger hover:text-danger" onClick={() => setBanks(banks.filter((x) => x.key !== b.key))}><Trash2 className="size-4" /></Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {small("rateMin", "Interest from (%)")}
                    {small("rateMax", "Interest up to (%)")}
                    {small("maxAmount", "Maximum loan (₹)")}
                    {small("fee", "Processing fee (%)")}
                    {small("sanctionDays", "Days to sanction")}
                    {small("disbursalDays", "Days to disburse")}
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      {step === 4 && (
        <>
          <Panel title="Process">
            <div className="grid gap-2 sm:grid-cols-2">
              {([["legal", "Legal review"], ["technical", "Technical review (valuation)"], ["property", "Property as security"], ["insurance", "Insurance"]] as const).map(([k, label]) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <Checkbox checked={checks[k]} onCheckedChange={(v) => setChecks({ ...checks, [k]: v === true })} /> {label}
                </label>
              ))}
            </div>
            {(flows.data?.length ?? 0) > 0 && (
              <div className="mt-3 max-w-sm">
                <Field label="Processing steps">
                  <Select value={workflowId || "__default"} onValueChange={(v) => setWorkflowId(v === "__default" ? "" : v)}>
                    <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default">Standard loan process</SelectItem>
                      {flows.data!.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            )}
          </Panel>
          <Panel title="Commission" hint="Applies to every bank. Bank-specific rates can be added on the product page.">
            {canCommission ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Bank pays Borofirst (% of loan)"><Input inputMode="decimal" aria-label="Bank pays Borofirst" value={commission.bank} onChange={(e) => setCommission({ ...commission, bank: e.target.value })} className="h-9 text-sm" /></Field>
                <Field label="Borofirst pays partner (% of loan)"><Input inputMode="decimal" aria-label="Borofirst pays partner" value={commission.partner} onChange={(e) => setCommission({ ...commission, partner: e.target.value })} className="h-9 text-sm" /></Field>
              </div>
            ) : <p className="text-sm text-muted-foreground">The finance team sets commission on the product page.</p>}
          </Panel>
        </>
      )}

      {step === 5 && (
        <Panel title="Review">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {([
              ["Product", `${basics.name} (${code})`],
              ["Category", category?.name ?? "—"],
              ["Loan amount", range(money(num(basics.minAmount)), money(num(basics.maxAmount)))],
              ["Tenure", range(basics.minTenure || null, basics.maxTenure || null, " months")],
              ["Who can apply", types.length ? types.map(customerTypeLabel).join(", ") : "Anyone"],
              ["Conditions", [cond.minAge && `age ${cond.minAge}+`, cond.maxAge && `up to ${cond.maxAge}`, cond.minIncome && `income ₹${cond.minIncome}+`, cond.minCibil && `CIBIL ${cond.minCibil}+`, cond.maxLtv && `LTV ${cond.maxLtv}%`, written.length && `${written.length} written`].filter(Boolean).join(", ") || "None"],
              ["Documents", `${Object.keys(docs).length} (${Object.values(docs).filter(Boolean).length} required)`],
              ["Banks", banks.map((b) => lenders.data?.find((l) => l.id === b.lenderId)?.name).filter(Boolean).join(", ") || "None yet"],
              ["Commission", [commission.bank && `bank pays ${commission.bank}%`, commission.partner && `partner ${commission.partner}%`].filter(Boolean).join(", ") || "Not set"],
            ] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
        </Panel>
      )}

      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" className="gap-1.5 cursor-pointer" disabled={busy} onClick={() => { setError(null); if (step === 0) void navigate("/products"); else setStep(step - 1); }}>
          <ArrowLeft className="size-4" /> {step === 0 ? "Cancel" : "Back"}
        </Button>
        {step < 5 ? (
          <Button type="button" className="gap-1.5 cursor-pointer" onClick={next}>Next <ArrowRight className="size-4" /></Button>
        ) : (
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="cursor-pointer" disabled={busy || !auth} onClick={() => void save(false)}>{busy ? "Saving…" : "Save as draft"}</Button>
            <Button type="button" className="cursor-pointer" disabled={busy || !auth} onClick={() => void save(true)}>Save and approve</Button>
          </div>
        )}
      </div>
    </div>
  );
}
