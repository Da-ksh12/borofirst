/**
 * One product, in full: overview, conditions, documents, banks and rates,
 * commission, and process. Each tab saves on its own.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Pencil, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field, FormError, FormFooter, FormModal } from "@/components/ui/form-modal.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";
import { useProducts, useUpdateProduct, useSetProductActive, useDeleteProduct, type Product } from "@/data/products.ts";
import { useLenderProducts, useLenders, useSetLenderProductActive, type LenderProduct } from "@/data/lenders.ts";
import PolicyFormDialog from "@/pages/lenders/_components/PolicyFormDialog.tsx";
import {
  NO_CONDITIONS, COMMISSION_KINDS, addCommissionTerm, approveProduct, conditionErrors, saveConditions, saveDocuments,
  useCommissionActions, useLoanWorkflows, useProductCommission, useProductConditions, useProductDocuments,
  type CommissionKind, type Conditions, type WrittenCondition,
} from "@/data/product-detail.ts";
import { ConditionFields, CustomerTypePicker, DocumentPicker, Panel, WrittenConditions, money, range, customerTypeLabel } from "../_components/parts.tsx";

const TABS = [
  ["overview", "Overview"], ["conditions", "Conditions"], ["documents", "Documents"],
  ["banks", "Banks & rates"], ["commission", "Commission"], ["process", "Process & timelines"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function ProductPage() {
  const { id = "" } = useParams();
  const products = useProducts();
  const product = (products.data ?? []).find((p) => p.id === id);
  const perms = usePermissions();
  const auth = useAuthContext();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [approving, setApproving] = useState(false);

  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure");
  const canApprove = canWrite || perms.can("credit", "approve");

  if (products.isLoading) {
    return <div className="content-container space-y-4 p-4 sm:p-6 lg:p-8"><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!product) {
    return (
      <div className="content-container p-4 sm:p-6 lg:p-8">
        <EmptyState variant="first-run" title="Product not found" description="It may have been removed." />
        <p className="mt-3 text-center text-sm"><Link to="/products" className="text-primary underline">Back to all products</Link></p>
      </div>
    );
  }

  const approve = async () => {
    setApproving(true);
    try {
      await approveProduct(product.id, auth!.user.id);
      notify.success("Product approved — it can now be sold");
      void qc.invalidateQueries({ queryKey: ["products"] });
    } catch (e) {
      notify.error(e, "Could not approve");
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to={`/products?category=${product.category_id}`} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {product.category_name}
      </Link>
      <PageHeader title={product.name} subtitle={`${product.code} · ${product.category_name ?? ""}`} icon={ShoppingBag} iconColor="oklch(0.38 0.12 245)"
        actions={
          <>
            <StatusChip status={product.is_approved ? "approved" : "pending"} label={product.is_approved ? "Approved" : "Draft — awaiting approval"} />
            {!product.is_approved && canApprove && (
              <Button size="sm" className="gap-1.5 text-xs cursor-pointer" disabled={approving || !auth} onClick={() => void approve()}>
                <CheckCircle2 className="size-3.5" /> {approving ? "Approving…" : "Approve product"}
              </Button>
            )}
          </>
        }
      />

      <div role="tablist" aria-label="Product sections" className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
        {TABS.map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${tab === v ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview product={product} canWrite={canWrite} />}
      {tab === "conditions" && <ConditionsTab product={product} canWrite={canWrite} />}
      {tab === "documents" && <DocumentsTab product={product} canWrite={canWrite} />}
      {tab === "banks" && <BanksTab product={product} canWrite={canWrite || perms.can("banking", "edit")} />}
      {tab === "commission" && <CommissionTab product={product} />}
      {tab === "process" && <ProcessTab product={product} canWrite={canWrite} />}
    </div>
  );
}

// ── Overview ─────────────────────────────────────────────────────────────────

function Overview({ product, canWrite }: { product: Product; canWrite: boolean }) {
  const navigate = useNavigate();
  const auth = useAuthContext();
  const update = useUpdateProduct();
  const setActive = useSetProductActive();
  const remove = useDeleteProduct();
  const docs = useProductDocuments(product.id);
  const banks = useLenderProducts();
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", description: "", minAmount: "", maxAmount: "", minTenure: "", maxTenure: "" });
  const str = (n: number | null) => (n == null ? "" : String(n));
  const open = () => {
    setError(null);
    setF({ name: product.name, description: product.description ?? "", minAmount: str(product.min_amount), maxAmount: str(product.max_amount), minTenure: str(product.min_tenure_months), maxTenure: str(product.max_tenure_months) });
    setEdit(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = (s: string) => (s.trim() ? Number(s) : null);
    const values = [n(f.minAmount), n(f.maxAmount), n(f.minTenure), n(f.maxTenure)];
    if (f.name.trim().length < 2) return setError("Enter the product name.");
    if (values.some((v) => v != null && (!Number.isFinite(v) || v <= 0))) return setError("Amounts and tenure must be numbers above zero.");
    try {
      await update.mutateAsync({ id: product.id, fields: { name: f.name.trim(), description: f.description.trim() || null, min_amount: values[0], max_amount: values[1], min_tenure_months: values[2], max_tenure_months: values[3], updated_by: auth?.user.id ?? null } });
      notify.success("Product updated");
      setEdit(false);
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  const bankCount = (banks.data ?? []).filter((b) => b.product_id === product.id && b.is_active).length;
  const facts: [string, string][] = [
    ["Loan amount", range(money(product.min_amount), money(product.max_amount))],
    ["Tenure", range(product.min_tenure_months?.toString() ?? null, product.max_tenure_months?.toString() ?? null, " months")],
    ["Banks offering it", String(bankCount)],
    ["Documents listed", String(docs.data?.length ?? 0)],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {facts.map(([k, v]) => (
          <div key={k} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{k}</p>
            <p className="mt-1 text-base font-semibold">{v}</p>
          </div>
        ))}
      </div>
      <Panel title="About this product" action={canWrite && <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={open}><Pencil className="size-3.5" /> Edit</Button>}>
        <p className="text-sm text-muted-foreground">{product.description || "No description yet."}</p>
      </Panel>
      {canWrite && (
        <Panel title="Availability">
          <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
            <span>{product.is_active ? "Active — offered on new leads once approved" : "Switched off — not offered on new leads"}</span>
            <Switch checked={product.is_active} disabled={setActive.isPending}
              onCheckedChange={(v) => setActive.mutate({ id: product.id, isActive: v }, { onSuccess: () => notify.success(v ? "Product switched on" : "Product switched off"), onError: (e) => notify.error(e, "Could not change") })} />
          </label>
          <Button variant="ghost" size="sm" className="mt-3 gap-1.5 text-danger hover:text-danger cursor-pointer" onClick={() => setConfirm(true)}>
            <Trash2 className="size-3.5" /> Remove from catalogue
          </Button>
        </Panel>
      )}

      <FormModal open={edit} onClose={() => setEdit(false)} busy={update.isPending} title="Edit product" icon={Pencil}>
        <form onSubmit={(e) => void save(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && <FormError>{error}</FormError>}
          <Field label="Name" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-9 text-sm" /></Field>
          <Field label="Description"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="min-h-20 text-sm" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Minimum amount (₹)"><Input inputMode="decimal" value={f.minAmount} onChange={(e) => setF({ ...f, minAmount: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Maximum amount (₹)"><Input inputMode="decimal" value={f.maxAmount} onChange={(e) => setF({ ...f, maxAmount: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Minimum tenure (months)"><Input inputMode="numeric" value={f.minTenure} onChange={(e) => setF({ ...f, minTenure: e.target.value })} className="h-9 text-sm" /></Field>
            <Field label="Maximum tenure (months)"><Input inputMode="numeric" value={f.maxTenure} onChange={(e) => setF({ ...f, maxTenure: e.target.value })} className="h-9 text-sm" /></Field>
          </div>
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={() => setEdit(false)}>Cancel</Button>
            <Button type="submit" className="flex-1 cursor-pointer" disabled={update.isPending}>{update.isPending ? "Saving…" : "Save changes"}</Button>
          </FormFooter>
        </form>
      </FormModal>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove "{product.name}"?</AlertDialogTitle>
            <AlertDialogDescription>It leaves the catalogue and can't be picked for new files. Existing files keep it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() => remove.mutate(product.id, { onSuccess: () => { notify.success("Product removed"); void navigate("/products"); }, onError: (e) => notify.error(e, "Could not remove") })}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Conditions ───────────────────────────────────────────────────────────────

function ConditionsTab({ product, canWrite }: { product: Product; canWrite: boolean }) {
  const auth = useAuthContext();
  const qc = useQueryClient();
  const q = useProductConditions(product.id);
  const [values, setValues] = useState<Conditions>(NO_CONDITIONS);
  const [written, setWritten] = useState<WrittenCondition[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<keyof Conditions, string>>>({});
  const [busy, setBusy] = useState(false);
  const update = useUpdateProduct();

  useEffect(() => {
    if (q.data) { setValues(q.data.values); setWritten(q.data.written); }
  }, [q.data]);
  useEffect(() => { setTypes(product.applicable_categories ?? []); }, [product.applicable_categories]);

  const save = async () => {
    const errs = conditionErrors(values);
    setErrors(errs);
    if (Object.keys(errs).length) return notify.error("Please fix the highlighted fields.");
    setBusy(true);
    try {
      await saveConditions(product.id, values, written, auth!.user.id);
      await update.mutateAsync({ id: product.id, fields: { applicable_categories: types, updated_by: auth!.user.id } });
      await qc.invalidateQueries({ queryKey: ["product", product.id] });
      notify.success("Conditions saved");
    } catch (e) {
      notify.error(e, "Could not save conditions");
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error) return <FormError>{toAppError(q.error).message}</FormError>;
  return (
    <Panel title="Lending conditions" hint="The general rules for this product. A bank's own limits are set under Banks & rates."
      action={canWrite && <Button size="sm" className="text-xs cursor-pointer" disabled={busy || !auth} onClick={() => void save()}>{busy ? "Saving…" : "Save conditions"}</Button>}>
      <div className="space-y-4">
        <CustomerTypePicker value={types} onChange={setTypes} disabled={!canWrite} />
        {!canWrite && types.length > 0 && <p className="text-xs text-muted-foreground">{types.map(customerTypeLabel).join(", ")}</p>}
        <ConditionFields values={values} onChange={setValues} errors={errors} disabled={!canWrite} />
        <WrittenConditions value={written} onChange={setWritten} disabled={!canWrite} />
      </div>
    </Panel>
  );
}

// ── Documents ────────────────────────────────────────────────────────────────

function DocumentsTab({ product, canWrite }: { product: Product; canWrite: boolean }) {
  const auth = useAuthContext();
  const qc = useQueryClient();
  const q = useProductDocuments(product.id);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setChosen(Object.fromEntries(q.data.map((d) => [d.document_type_id, d.is_mandatory])));
  }, [q.data]);

  const save = async () => {
    setBusy(true);
    try {
      await saveDocuments(product.id, chosen, auth!.user.id);
      await qc.invalidateQueries({ queryKey: ["product", product.id, "documents"] });
      notify.success("Document list saved");
    } catch (e) {
      notify.error(e, "Could not save documents");
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error) return <FormError>{toAppError(q.error).message}</FormError>;
  if (!canWrite) {
    return (
      <Panel title="Documents needed">
        {q.data!.length === 0 ? <p className="text-sm text-muted-foreground">No documents listed yet.</p> : (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {q.data!.map((d) => <li key={d.id} className="flex justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"><span>{d.name}</span><span className="text-xs text-muted-foreground">{d.is_mandatory ? "Required" : "Optional"}</span></li>)}
          </ul>
        )}
      </Panel>
    );
  }
  return (
    <Panel title="Documents needed" hint="Tick what the customer must give. Click the tag to switch between required and optional."
      action={<Button size="sm" className="text-xs cursor-pointer" disabled={busy || !auth} onClick={() => void save()}>{busy ? "Saving…" : "Save document list"}</Button>}>
      <DocumentPicker value={chosen} onChange={setChosen} />
    </Panel>
  );
}

// ── Banks and rates ──────────────────────────────────────────────────────────

function BanksTab({ product, canWrite }: { product: Product; canWrite: boolean }) {
  const q = useLenderProducts();
  const setActive = useSetLenderProductActive();
  const [editing, setEditing] = useState<LenderProduct | null | "new">(null);
  const rows = (q.data ?? []).filter((b) => b.product_id === product.id);
  const pct = (a: number | null, b: number | null) => (a == null && b == null ? "—" : `${a ?? "?"}${b != null && b !== a ? ` – ${b}` : ""}%`);

  return (
    <Panel title="Banks and rates" hint="Each bank has its own rate, limits, fees and approval time."
      action={canWrite && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setEditing("new")}><Plus className="size-3.5" /> Add bank</Button>}>
      {q.isLoading ? <Skeleton className="h-32 w-full" /> : q.error ? <FormError>{toAppError(q.error).message}</FormError> : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bank is set up for this product yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>{["Bank", "Interest", "Loan amount", "CIBIL / income", "Processing fee", "Sanction + disbursal", ""].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={`border-t border-border ${r.is_active ? "" : "opacity-60"}`}>
                  <td className="py-2 pr-3 font-medium">{r.lender_name}{!r.is_active && <span className="ml-2 text-xs text-muted-foreground">(off)</span>}</td>
                  <td className="py-2 pr-3">{pct(r.interest_rate_min, r.interest_rate_max)}</td>
                  <td className="py-2 pr-3">{range(money(r.min_amount), money(r.max_amount))}</td>
                  <td className="py-2 pr-3">{r.min_cibil_score ?? "—"} / {money(r.min_monthly_income) ?? "—"}</td>
                  <td className="py-2 pr-3">{r.processing_fee_percent != null ? `${r.processing_fee_percent}%` : "—"}</td>
                  <td className="py-2 pr-3">{r.login_to_sanction_tat_days ?? "—"} + {r.sanction_to_disbursement_tat_days ?? "—"} days</td>
                  <td className="py-2 text-right">
                    {canWrite && (
                      <span className="inline-flex items-center gap-2">
                        <Button size="icon" variant="ghost" aria-label={`Edit ${r.lender_name}`} className="size-7 cursor-pointer" onClick={() => setEditing(r)}><Pencil className="size-3.5" /></Button>
                        <Switch checked={r.is_active} aria-label={`Offer through ${r.lender_name}`}
                          onCheckedChange={(v) => setActive.mutate({ id: r.id, isActive: v }, { onError: (e) => notify.error(e, "Could not change") })} />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PolicyFormDialog open={editing !== null} onClose={() => setEditing(null)} productId={product.id} policy={editing === "new" ? null : editing} />
    </Panel>
  );
}

// ── Commission ───────────────────────────────────────────────────────────────

function CommissionTab({ product }: { product: Product }) {
  const perms = usePermissions();
  const auth = useAuthContext();
  const company = useMyCompanyId();
  const lenders = useLenders();
  const canSee = perms.isSuperAdmin || perms.can("financials", "view");
  const canEdit = perms.can("financials", "edit");
  const q = useProductCommission(product.id, product.category_id, canSee);
  const { approve, retire, done } = useCommissionActions(product.id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ kind: "lender_receivable" as CommissionKind, lenderId: "", mode: "percent", value: "", from: new Date().toISOString().slice(0, 10) });

  if (!canSee) return <Panel title="Commission"><p className="text-sm text-muted-foreground">Only the finance team can see commission terms.</p></Panel>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = Number(f.value);
    if (!f.value.trim() || !Number.isFinite(n) || n <= 0 || (f.mode === "percent" && n > 100)) return setError(f.mode === "percent" ? "Enter a percentage between 0 and 100." : "Enter an amount above zero.");
    setBusy(true);
    try {
      await addCommissionTerm({
        productId: product.id, productCode: product.code, productName: product.name, companyId: company.data!, userId: auth!.user.id,
        kind: f.kind, lenderId: f.lenderId || null, ratePercent: f.mode === "percent" ? n : null, fixedAmount: f.mode === "percent" ? null : n, from: f.from,
      });
      done();
      notify.success("Commission term added — approve it to start using it");
      setOpen(false);
      setF((x) => ({ ...x, value: "" }));
    } catch (err) {
      setError(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Commission" hint="What the bank pays Borofirst, and what Borofirst shares. Only approved terms are used on invoices and payouts."
      action={canEdit && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => { setError(null); setOpen(true); }}><Plus className="size-3.5" /> Add term</Button>}>
      {q.isLoading ? <Skeleton className="h-24 w-full" /> : q.error ? <FormError>{toAppError(q.error).message}</FormError> : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">No commission terms yet.</p>
      ) : (
        <ul className="space-y-2">
          {q.data.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
              <span className="font-medium">{COMMISSION_KINDS.find((k) => k.value === t.rule_kind)?.label}</span>
              <span className="tabular-nums font-semibold">{t.rate_percent != null ? `${Number(t.rate_percent)}%` : t.fixed_amount != null ? `₹${Number(t.fixed_amount).toLocaleString("en-IN")}` : t.calc_type}</span>
              <span className="text-xs text-muted-foreground">{t.lender_name ?? "All banks"} · from {t.effective_from}{t.category_wide ? " · category-wide" : ""}</span>
              <span className="ml-auto flex items-center gap-2">
                <StatusChip status={t.approval_status} size="sm" />
                {canEdit && t.approval_status !== "approved" && (
                  <Button size="sm" variant="outline" className="h-7 text-xs cursor-pointer" disabled={approve.isPending}
                    onClick={() => approve.mutate({ id: t.id, userId: auth!.user.id }, { onSuccess: () => notify.success("Approved"), onError: (e) => notify.error(e, "Could not approve") })}>Approve</Button>
                )}
                {canEdit && !t.category_wide && (
                  <Button size="icon" variant="ghost" aria-label="Remove term" className="size-7 cursor-pointer text-danger hover:text-danger"
                    onClick={() => retire.mutate(t.id, { onSuccess: () => notify.success("Removed"), onError: (e) => notify.error(e, "Could not remove") })}><Trash2 className="size-3.5" /></Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <FormModal open={open} onClose={() => setOpen(false)} busy={busy} title="Add commission term" icon={Plus}>
        <form onSubmit={(e) => void save(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && <FormError>{error}</FormError>}
          <Field label="Who pays whom">
            <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v as CommissionKind })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{COMMISSION_KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Bank" hint="Leave empty to apply to every bank">
            <Combobox options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name }))} value={f.lenderId} onChange={(v) => setF({ ...f, lenderId: v })} placeholder="All banks" searchPlaceholder="Search banks…" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <Select value={f.mode} onValueChange={(v) => setF({ ...f, mode: v })}>
                <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="percent">Percentage of loan</SelectItem><SelectItem value="fixed">Fixed amount</SelectItem></SelectContent>
              </Select>
            </Field>
            <Field label={f.mode === "percent" ? "Rate (%)" : "Amount (₹)"} required>
              <Input value={f.value} inputMode="decimal" onChange={(e) => setF({ ...f, value: e.target.value })} className="h-9 text-sm" />
            </Field>
          </div>
          <Field label="Applies from" required><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="h-9 text-sm" /></Field>
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" className="flex-1 cursor-pointer" disabled={busy || !company.data || !auth}>{busy ? "Saving…" : "Add term"}</Button>
          </FormFooter>
        </form>
      </FormModal>
    </Panel>
  );
}

// ── Process and timelines ────────────────────────────────────────────────────

function ProcessTab({ product, canWrite }: { product: Product; canWrite: boolean }) {
  const auth = useAuthContext();
  const update = useUpdateProduct();
  const flows = useLoanWorkflows();
  const banks = useLenderProducts();
  const flow = flows.data?.find((f) => f.id === product.workflow_definition_id);
  const mine = (banks.data ?? []).filter((b) => b.product_id === product.id && b.is_active);
  const span = (values: (number | null)[]) => {
    const v = values.filter((x): x is number => x != null);
    return v.length ? (Math.min(...v) === Math.max(...v) ? `${v[0]} days` : `${Math.min(...v)} – ${Math.max(...v)} days`) : "Not set";
  };
  const set = (fields: Record<string, unknown>) =>
    update.mutate({ id: product.id, fields: { ...fields, updated_by: auth?.user.id ?? null } }, { onSuccess: () => notify.success("Saved"), onError: (e) => notify.error(e, "Could not save") });

  const checks: [keyof Product, string][] = [
    ["requires_legal_review", "Legal review"], ["requires_technical_review", "Technical review (valuation)"],
    ["requires_property", "Property as security"], ["requires_insurance", "Insurance"],
  ];

  return (
    <div className="space-y-4">
      <Panel title="Checks this product needs">
        <div className="grid gap-2 sm:grid-cols-2">
          {checks.map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <Checkbox checked={!!product[k]} disabled={!canWrite || update.isPending} onCheckedChange={(v) => set({ [k]: v === true })} /> {label}
            </label>
          ))}
        </div>
      </Panel>
      <Panel title="Usual timelines" hint="From the banks set up for this product">
        <dl className="grid gap-3 sm:grid-cols-2 text-sm">
          <div><dt className="text-xs text-muted-foreground">Login to sanction</dt><dd className="font-semibold">{span(mine.map((b) => b.login_to_sanction_tat_days))}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Sanction to disbursement</dt><dd className="font-semibold">{span(mine.map((b) => b.sanction_to_disbursement_tat_days))}</dd></div>
        </dl>
      </Panel>
      <Panel title="Processing steps" hint="The stages a file of this product moves through">
        {canWrite && (flows.data?.length ?? 0) > 0 && (
          <div className="mb-3 max-w-sm">
            <Select value={product.workflow_definition_id ?? "__default"} onValueChange={(v) => set({ workflow_definition_id: v === "__default" ? null : v })}>
              <SelectTrigger className="h-9 w-full text-sm" aria-label="Process"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__default">Standard loan process</SelectItem>
                {flows.data!.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {(() => {
          const shown = flow ?? flows.data?.find((f) => /loan application/i.test(f.name)) ?? flows.data?.[0];
          if (flows.isLoading) return <Skeleton className="h-24 w-full" />;
          if (!shown) return <p className="text-sm text-muted-foreground">No process is configured.</p>;
          return (
            <ol className="grid gap-1.5 sm:grid-cols-2">
              {shown.stages.map((s, i) => (
                <li key={s.sequence} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {s.sla_hours ? <span className="text-xs text-muted-foreground">{s.sla_hours} h</span> : null}
                </li>
              ))}
            </ol>
          );
        })()}
      </Panel>
    </div>
  );
}
