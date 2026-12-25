/**
 * Add / edit a lender's policy for one sub product: the amount and tenure it will lend, who it
 * will lend to (age, CIBIL, vintage, income), its FOIR and LTV limits — a single maximum and/or
 * slabs by income or loan amount, each with a percent and a tenure — the extra income it counts,
 * what it charges, how fast it moves, and what it pays Borofirst (payout slabs by loan amount).
 * These are the numbers the lender matching engine compares an application against
 * (Phase 7 → Lender Master → Policy Details; Phase 3 → Credit Masters).
 */
import { useEffect, useRef, useState } from "react";
import { FileSliders } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import {
  extraToRows, num, slabsToRows, validateExtraIncome, validatePolicy, validateSlabRows,
  type ExtraIncomeRow, type PolicyForm, type SlabRow,
} from "@/lib/lender-validation.ts";
import {
  useLenderPayoutSlabs, useLenders, useProductChoices, useSaveLenderProduct, type LenderProduct, type LenderProductInput,
} from "@/data/lenders.ts";
import ProductCascade from "./ProductCascade.tsx";
import SlabEditor from "./SlabEditor.tsx";
import ExtraIncomeEditor from "./ExtraIncomeEditor.tsx";

/** Opened from a bank (`lenderId` set, pick the product) or from a product (`productId` set, pick the bank). */
type Props = { open: boolean; onClose: () => void; lenderId?: string; productId?: string; policy?: LenderProduct | null };

const today = () => new Date().toISOString().slice(0, 10);
const str = (v: number | null | undefined) => (v == null ? "" : String(v));

const blank = (): PolicyForm => ({
  productId: "", minAmount: "", maxAmount: "", minTenure: "", maxTenure: "", ltv: "", foir: "", cibil: "", minAge: "", maxAge: "",
  vintage: "", income: "", roiMin: "", roiMax: "", feePct: "", feeMin: "", feeMax: "", legal: "", technical: "", tatSanction: "", tatDisb: "",
  from: today(), to: "",
});

type Errs = (string | undefined)[];

function Num({ f, k, set, errors, label, placeholder, hint, suffix }: {
  f: PolicyForm; k: keyof PolicyForm; set: (p: Partial<PolicyForm>) => void; errors: Partial<Record<keyof PolicyForm, string>>;
  label: string; placeholder?: string; hint?: string; suffix?: string;
}) {
  return (
    <Field label={label} error={errors[k]} hint={hint}>
      <div className="relative">
        <Input value={f[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<PolicyForm>)} placeholder={placeholder}
          inputMode="decimal" className={`h-9 text-sm ${suffix ? "pr-9" : ""}`} aria-invalid={!!errors[k]} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </Field>
  );
}

export default function PolicyFormDialog({ open, onClose, lenderId, productId, policy }: Props) {
  const save = useSaveLenderProduct();
  const products = useProductChoices();
  const payoutData = useLenderPayoutSlabs();
  const [f, setF] = useState<PolicyForm>(blank());
  const [categoryId, setCategoryId] = useState("");
  const [categoryError, setCategoryError] = useState<string>();
  const [bankId, setBankId] = useState("");
  const [bankError, setBankError] = useState<string>();
  const lenders = useLenders();
  const [legalReview, setLegalReview] = useState(true);
  const [techReview, setTechReview] = useState(true);
  const [foirRows, setFoirRows] = useState<SlabRow[]>([]);
  const [ltvRows, setLtvRows] = useState<SlabRow[]>([]);
  const [payoutRows, setPayoutRows] = useState<SlabRow[]>([]);
  const [extraRows, setExtraRows] = useState<ExtraIncomeRow[]>([]);
  const [slabErrors, setSlabErrors] = useState<{ foir: Errs; ltv: Errs; payout: Errs; extra: Errs }>({ foir: [], ltv: [], payout: [], extra: [] });
  const [errors, setErrors] = useState<Partial<Record<keyof PolicyForm, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const payoutHydrated = useRef(false);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null); setBankError(undefined); setCategoryError(undefined);
    setSlabErrors({ foir: [], ltv: [], payout: [], extra: [] });
    payoutHydrated.current = false;
    setBankId(policy?.lender_id ?? lenderId ?? "");
    if (policy) {
      setF({
        productId: policy.product_id, minAmount: str(policy.min_amount), maxAmount: str(policy.max_amount),
        minTenure: str(policy.min_tenure_months), maxTenure: str(policy.max_tenure_months), ltv: str(policy.max_ltv_percent),
        foir: str(policy.max_foir_percent), cibil: str(policy.min_cibil_score), minAge: str(policy.min_age_years), maxAge: str(policy.max_age_years),
        vintage: str(policy.min_business_vintage_months), income: str(policy.min_monthly_income), roiMin: str(policy.interest_rate_min), roiMax: str(policy.interest_rate_max),
        feePct: str(policy.processing_fee_percent), feeMin: str(policy.processing_fee_min), feeMax: str(policy.processing_fee_max),
        legal: str(policy.legal_charges), technical: str(policy.technical_charges), tatSanction: str(policy.login_to_sanction_tat_days),
        tatDisb: str(policy.sanction_to_disbursement_tat_days), from: policy.effective_from, to: policy.effective_to ?? "",
      });
      setCategoryId(policy.category_id ?? "");
      setLegalReview(policy.requires_legal_review); setTechReview(policy.requires_technical_review);
      setFoirRows(slabsToRows(policy.foir_slabs)); setLtvRows(slabsToRows(policy.ltv_slabs)); setExtraRows(extraToRows(policy.additional_income));
      setPayoutRows([]);
    } else {
      setF({ ...blank(), productId: productId ?? "" });
      setCategoryId(products.data?.find((p) => p.id === productId)?.category_id ?? "");
      setLegalReview(true); setTechReview(true);
      setFoirRows([]); setLtvRows([]); setPayoutRows([]); setExtraRows([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, policy, lenderId, productId]);

  // The payout slabs arrive from their own (staff-only) table; fill them in once, without overwriting what is being typed.
  useEffect(() => {
    if (!open || !policy || payoutHydrated.current || !payoutData.isSuccess) return;
    payoutHydrated.current = true;
    setPayoutRows(slabsToRows(payoutData.data.get(policy.id)));
  }, [open, policy, payoutData.isSuccess, payoutData.data]);

  useEffect(() => {
    if (open && !policy && productId && !categoryId) setCategoryId(products.data?.find((p) => p.id === productId)?.category_id ?? "");
  }, [open, policy, productId, categoryId, products.data]);

  const set = (patch: Partial<PolicyForm>) => {
    setF((x) => ({ ...x, ...patch }));
    setErrors((e) => { const n = { ...e }; for (const k of Object.keys(patch)) delete n[k as keyof PolicyForm]; return n; });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const { errors: errs } = validatePolicy(f);
    const foir = validateSlabRows(foirRows, "foir");
    const ltv = validateSlabRows(ltvRows, "ltv");
    const payout = validateSlabRows(payoutRows, "payout");
    const extra = validateExtraIncome(extraRows);
    setErrors(errs);
    setSlabErrors({ foir: foir.errors, ltv: ltv.errors, payout: payout.errors, extra: extra.errors });
    setBankError(bankId ? undefined : "Pick the bank");
    setCategoryError(!productId && !categoryId ? "Pick the product" : undefined);
    const slabBad = [foir.errors, ltv.errors, payout.errors, extra.errors].some((l) => l.some(Boolean));
    if (Object.keys(errs).length || !bankId || (!productId && !categoryId) || slabBad) { setError("Please fix the highlighted fields."); return; }

    // The slab columns only exist after the database update: send them when there is something to say
    // (or the policy already has them), so a policy without slabs still saves on an older database.
    const hasSlabColumns = !!policy && "foir_slabs" in policy;
    const wantsSlabs = foir.clean.length + ltv.clean.length + extra.clean.length > 0;
    const hadPayout = !!policy && (payoutData.data?.get(policy.id)?.length ?? 0) > 0;
    try {
      await save.mutateAsync({
        id: policy?.id,
        input: {
          lender_id: bankId, product_id: f.productId,
          min_amount: num(f.minAmount), max_amount: num(f.maxAmount),
          min_tenure_months: num(f.minTenure), max_tenure_months: num(f.maxTenure),
          max_ltv_percent: num(f.ltv), max_foir_percent: num(f.foir), min_cibil_score: num(f.cibil),
          min_age_years: num(f.minAge), max_age_years: num(f.maxAge), min_business_vintage_months: num(f.vintage),
          ...(num(f.income) !== null ? { min_monthly_income: num(f.income) } : policy && "min_monthly_income" in policy ? { min_monthly_income: null } : {}),
          ...(wantsSlabs || hasSlabColumns ? { foir_slabs: foir.clean, ltv_slabs: ltv.clean, additional_income: extra.clean } : {}),
          interest_rate_min: num(f.roiMin), interest_rate_max: num(f.roiMax),
          processing_fee_percent: num(f.feePct), processing_fee_min: num(f.feeMin), processing_fee_max: num(f.feeMax),
          legal_charges: num(f.legal), technical_charges: num(f.technical),
          login_to_sanction_tat_days: num(f.tatSanction), sanction_to_disbursement_tat_days: num(f.tatDisb),
          requires_legal_review: legalReview, requires_technical_review: techReview,
          effective_from: f.from, effective_to: f.to || null, is_active: policy?.is_active ?? true,
        } as LenderProductInput,
        payout: payout.clean.length || hadPayout ? payout.clean : undefined,
      });
      notify.success(policy ? "Policy updated" : "Policy added");
      onClose();
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  const p = { f, set, errors };
  const clearSlabErr = (k: keyof typeof slabErrors) => setSlabErrors((s) => ({ ...s, [k]: [] }));

  return (
    <FormModal open={open} onClose={onClose} busy={save.isPending} size="xl" icon={FileSliders}
      title={policy ? "Edit product policy" : "Add product policy"}
      subtitle="What this lender will lend, to whom, at what price and how fast">
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}

        <div className="grid gap-3 sm:grid-cols-2">
          {productId ? (
            <Field label="Bank or lender" required error={bankError} className="sm:col-span-2">
              <Combobox options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name, hint: l.code }))} value={bankId}
                onChange={(v) => { setBankId(v); setBankError(undefined); }} loading={lenders.isLoading} disabled={!!policy}
                placeholder="Select the bank" searchPlaceholder="Search banks…" emptyText="No banks yet — add them in Bank Master first." />
            </Field>
          ) : (
            <ProductCascade mode="form" className="grid gap-3 sm:col-span-2 sm:grid-cols-2" categoryId={categoryId} productId={f.productId}
              onCategory={(id) => { setCategoryId(id); setCategoryError(undefined); if (f.productId && products.data?.find((x) => x.id === f.productId)?.category_id !== id) set({ productId: "" }); }}
              onProduct={(id, cat) => { set({ productId: id }); if (cat) setCategoryId(cat); setCategoryError(undefined); }}
              categoryError={categoryError} productError={errors.productId} />
          )}
          <Field label="Policy starts" required error={errors.from}>
            <Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.from} />
          </Field>
          <Field label="Policy ends" error={errors.to} hint="Leave empty while it is current">
            <Input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.to} />
          </Field>
        </div>

        <Group title="Loan size">
          <Num {...p} k="minAmount" label="Minimum amount" placeholder="500000" suffix="₹" />
          <Num {...p} k="maxAmount" label="Maximum amount" placeholder="50000000" suffix="₹" />
          <Num {...p} k="minTenure" label="Minimum tenure" placeholder="12" suffix="months" />
          <Num {...p} k="maxTenure" label="Maximum tenure" placeholder="240" suffix="months" />
        </Group>

        <Group title="Who the lender will lend to">
          <Num {...p} k="minAge" label="Minimum age" placeholder="21" suffix="years" />
          <Num {...p} k="maxAge" label="Maximum age (at maturity)" placeholder="65" suffix="years" />
          <Num {...p} k="cibil" label="Minimum CIBIL score" placeholder="700" hint="300 – 900" />
          <Num {...p} k="vintage" label="Business vintage" placeholder="36" suffix="months" hint="For self-employed applicants" />
          <Num {...p} k="income" label="Minimum monthly income" placeholder="25000" suffix="₹" hint="Net income the lender requires" />
        </Group>

        <Section title="FOIR — fixed obligations ÷ income" hint="Add slabs when the limit changes with the applicant's monthly income. Each slab gives the FOIR percent and the longest tenure allowed in it.">
          <div className="sm:max-w-xs"><Num {...p} k="foir" label="Maximum FOIR (single limit)" placeholder="60" suffix="%" hint="Used when no slab below covers the applicant" /></div>
          <SlabEditor kind="foir" label="FOIR slabs" rows={foirRows} errors={slabErrors.foir} onChange={(r) => { setFoirRows(r); clearSlabErr("foir"); }} />
        </Section>

        <Section title="LTV — loan ÷ property value" hint="Add slabs when the limit changes with the loan amount. Each slab gives the LTV percent and the longest tenure allowed in it.">
          <div className="sm:max-w-xs"><Num {...p} k="ltv" label="Maximum LTV (single limit)" placeholder="80" suffix="%" hint="Used when no slab below covers the loan" /></div>
          <SlabEditor kind="ltv" label="LTV slabs" rows={ltvRows} errors={slabErrors.ltv} onChange={(r) => { setLtvRows(r); clearSlabErr("ltv"); }} />
        </Section>

        <Section title="Additional income the bank counts" hint="Income besides salary or business profit that this bank adds to the applicant's income, and the share of it that it counts.">
          <ExtraIncomeEditor rows={extraRows} errors={slabErrors.extra} onChange={(r) => { setExtraRows(r); clearSlabErr("extra"); }} />
        </Section>

        <Group title="Price and charges">
          <Num {...p} k="roiMin" label="Interest from" placeholder="8.5" suffix="% p.a." />
          <Num {...p} k="roiMax" label="Interest up to" placeholder="11.5" suffix="% p.a." />
          <Num {...p} k="feePct" label="Processing fee" placeholder="0.5" suffix="%" />
          <Num {...p} k="feeMin" label="Fee minimum" placeholder="5000" suffix="₹" />
          <Num {...p} k="feeMax" label="Fee maximum" placeholder="25000" suffix="₹" />
          <Num {...p} k="legal" label="Legal charges" placeholder="3000" suffix="₹" />
          <Num {...p} k="technical" label="Technical charges" placeholder="2500" suffix="₹" />
        </Group>

        <Section title="Payout — what this bank pays Borofirst" hint="Slabs by loan amount: a percent of the loan, or a flat amount. Only staff see this. When you invoice this bank, the commission rate is filled in from the slab that covers the loan.">
          <SlabEditor kind="payout" label="Payout slabs" rows={payoutRows} errors={slabErrors.payout} onChange={(r) => { setPayoutRows(r); clearSlabErr("payout"); }} />
        </Section>

        <Group title="Turnaround (working days)">
          <Num {...p} k="tatSanction" label="Login → sanction" placeholder="7" suffix="days" />
          <Num {...p} k="tatDisb" label="Sanction → disbursement" placeholder="5" suffix="days" />
        </Group>

        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle label="Needs a legal review" hint="Title and documents are checked for this product" checked={legalReview} onChange={setLegalReview} />
          <Toggle label="Needs a technical review" hint="Property is inspected and valued" checked={techReview} onChange={setTechReview} />
        </div>

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={save.isPending} className="flex-1 cursor-pointer">{save.isPending ? "Saving…" : policy ? "Save changes" : "Add policy"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
    <legend className="px-1 text-xs font-semibold text-muted-foreground">{title}</legend>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </fieldset>
);

/** A block whose content is not a grid of boxes (slab tables and the like). */
const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
    <legend className="px-1 text-xs font-semibold text-muted-foreground">{title}</legend>
    {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    {children}
  </fieldset>
);

const Toggle = ({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
    <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
    <Switch checked={checked} onCheckedChange={onChange} />
  </label>
);
