/**
 * Convert Lead → Application.
 *
 * Closes Gap #1 from the workflow audit: nothing ever created a real
 * `applications` row from a lead, so the credit/banking/disbursement engine
 * (built and tested since Phases 06/08) never actually ran. This is the
 * button that finally calls it — through the `convert-lead-to-application`
 * Edge Function, which does the conversion AND provisions the customer's
 * portal login in one step (the database function alone cannot mint an Auth
 * identity; that needs the Admin API).
 *
 * Product is required — every product currently in the catalogue is real
 * (see docs on the empty-table gaps), never invented. Lender is deliberately
 * NOT collected here: that decision belongs to Banking during bank
 * submission, same as every application not created through this button.
 */
import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { useProducts } from "@/data/products.ts";
import { useConvertLeadToApplication, type Lead } from "@/data/leads.ts";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { ArrowRightCircle, Loader2, CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

type Props = {
  lead: Lead | null;
  open: boolean;
  onClose: () => void;
};

export default function ConvertLeadModal({ lead, open, onClose }: Props) {
  const products = useProducts();
  const convert = useConvertLeadToApplication();
  const navigate = useNavigate();

  const [productId, setProductId] = useState("");
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ applicationNumber: string; credentialsCreated: boolean } | null>(null);

  const productOptions: ComboboxOption[] = (products.data ?? [])
    .filter((p) => p.is_active && p.is_approved)
    .map((p) => ({ value: p.id, label: p.name, hint: p.code }));

  const needsEmail = lead && !lead.email;

  function reset() {
    setProductId("");
    setEmail("");
    setResult(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !productId) {
      toast.error("Select a product to continue.");
      return;
    }
    if (needsEmail && !email) {
      toast.error("This lead has no email on file — enter one so the customer can access their portal.");
      return;
    }

    try {
      const res = await convert.mutateAsync({
        leadId: lead.id,
        productId,
        customerEmail: needsEmail ? email : undefined,
      });
      setResult({ applicationNumber: res.applicationNumber, credentialsCreated: res.customerCredentialsCreated });
      toast.success(`Converted to application ${res.applicationNumber}`);
    } catch (err) {
      toast.error("Could not convert lead", { description: toAppError(err).message });
    }
  }

  function handleClose() {
    reset();
    onClose();
  }

  if (!lead) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "oklch(0.54 0.15 155 / 12%)" }}>
              <ArrowRightCircle className="w-5 h-5" style={{ color: "oklch(0.54 0.15 155)" }} />
            </div>
            <div>
              <DialogTitle>Convert to Application</DialogTitle>
              <DialogDescription>
                {lead.first_name} {lead.last_name} · {lead.lead_number}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {result ? (
          <div className="space-y-4 py-2">
            <div className="flex flex-col items-center text-center py-4">
              <CheckCircle2 className="w-10 h-10 mb-3" style={{ color: "oklch(0.54 0.15 155)" }} />
              <p className="text-sm font-semibold text-foreground">Application {result.applicationNumber} created</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                {result.credentialsCreated
                  ? "The customer's portal login has been created — an invite email was sent so they can track this application, upload documents, and see status updates live."
                  : "The application is live and moving through the workflow. The customer's portal invite could not be sent right now — retry from their customer record once email delivery is fixed."}
              </p>
            </div>
            <div className="flex gap-3">
              <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={handleClose}>
                Close
              </Button>
              <Button
                type="button"
                className="flex-1 cursor-pointer"
                style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))", color: "white", border: "none" }}
                onClick={() => { handleClose(); navigate("/admin/workflow"); }}
              >
                View in Workflow Monitor
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <Label>Product *</Label>
              <Combobox
                options={productOptions}
                value={productId}
                onChange={setProductId}
                placeholder={productOptions.length ? "Select product" : "No approved products yet"}
                searchPlaceholder="Search products…"
                loading={products.isLoading}
              />
            </div>

            {needsEmail && (
              <div className="space-y-1.5">
                <Label>Customer Email *</Label>
                <Input
                  type="email"
                  placeholder="customer@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  This lead has no email on file. One is required to create the customer's portal login.
                </p>
              </div>
            )}

            <div
              className="rounded-xl p-4 text-sm"
              style={{ background: "oklch(0.54 0.15 155 / 8%)", border: "1px solid oklch(0.54 0.15 155 / 18%)" }}
            >
              <p className="font-semibold text-foreground mb-1">What happens next</p>
              <ul className="text-muted-foreground text-xs leading-relaxed list-disc pl-4 space-y-0.5">
                <li>A real loan application opens and enters the workflow's real initial stage and department queue.</li>
                <li>A customer record is created (or reused, if this lead already has one).</li>
                <li>The customer gets a real portal login — they can sign in, track status live, and upload documents.</li>
              </ul>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
              <Button
                type="submit"
                disabled={convert.isPending || !productId}
                className="gap-2 cursor-pointer"
                style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))", color: "white", border: "none" }}
              >
                {convert.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightCircle className="w-4 h-4" />}
                {convert.isPending ? "Converting…" : "Convert to Application"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
