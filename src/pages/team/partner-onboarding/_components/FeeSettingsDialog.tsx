import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { toAppError } from "@/lib/errors.ts";
import { PARTNER_TYPE_LABEL, previewFee, useFeeConfigs, useSetFeeConfig, type FeeConfig } from "@/data/onboarding.ts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";

/**
 * The fee is OFF everywhere until Head Office both sets the approved amount and
 * records the refund / waiver policy — the document is explicit that an amount
 * is never invented or hard-coded, and a fee must not be presented as a
 * guarantee of selection.
 */
export default function FeeSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const configs = useFeeConfigs();
  const types = Object.keys(PARTNER_TYPE_LABEL);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Application fee settings</DialogTitle>
          <DialogDescription>
            By default no fee is charged. Enable a fee for a partner type only after Head Office has approved the amount and the refund / waiver policy.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {types.map((t) => <Row key={t} type={t} cfg={configs.data?.find((c) => c.partner_type === t)} />)}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ type, cfg }: { type: string; cfg?: FeeConfig }) {
  const set = useSetFeeConfig();
  const [on, setOn] = useState(cfg?.is_applicable ?? false);
  const [amount, setAmount] = useState(cfg?.amount ? String(cfg.amount) : "");
  const [policy, setPolicy] = useState(cfg?.refund_policy ?? "");
  const [gstOn, setGstOn] = useState(cfg?.gst_applicable ?? false);
  const [rate, setRate] = useState(String(cfg?.gst_rate ?? 18));
  const [inclusive, setInclusive] = useState(cfg?.gst_inclusive ?? false);
  const [sac, setSac] = useState(cfg?.sac_code ?? "9971");
  useEffect(() => {
    setOn(cfg?.is_applicable ?? false);
    setAmount(cfg?.amount ? String(cfg.amount) : "");
    setPolicy(cfg?.refund_policy ?? "");
    setGstOn(cfg?.gst_applicable ?? false);
    setRate(String(cfg?.gst_rate ?? 18));
    setInclusive(cfg?.gst_inclusive ?? false);
    setSac(cfg?.sac_code ?? "9971");
  }, [cfg?.is_applicable, cfg?.amount, cfg?.refund_policy, cfg?.gst_applicable, cfg?.gst_rate, cfg?.gst_inclusive, cfg?.sac_code]);
  const shown = previewFee(Number(amount) || 0, gstOn, Number(rate), inclusive);

  const save = () =>
    set.mutate({ type, applicable: on, amount: amount ? Number(amount) : null, policy, gst: on && gstOn ? { rate: Number(rate), inclusive, sac: sac.trim() || "9971" } : null }, {
      onSuccess: () => toast.success(`${PARTNER_TYPE_LABEL[type]} fee ${on ? "enabled" : "disabled"}`),
      onError: (e) => toast.error("Could not save", { description: toAppError(e).message }),
    });

  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex items-center justify-between">
        <Label htmlFor={`fee-on-${type}`} className="font-medium">{PARTNER_TYPE_LABEL[type]}</Label>
        <Switch id={`fee-on-${type}`} checked={on} onCheckedChange={setOn} aria-label={`Charge a fee for ${PARTNER_TYPE_LABEL[type]}`} />
      </div>
      {on && (
        <>
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <div className="space-y-1.5"><Label htmlFor={`fee-amt-${type}`}>Amount (₹)</Label><Input id={`fee-amt-${type}`} type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor={`fee-pol-${type}`}>Approved refund / waiver policy</Label><Textarea id={`fee-pol-${type}`} rows={2} value={policy} onChange={(e) => setPolicy(e.target.value)} /></div>
        </div>
        <div className="space-y-3 rounded-lg bg-muted/40 p-3">
          <div className="flex items-center justify-between">
            <Label htmlFor={`fee-gst-${type}`} className="font-medium">Charge GST on this fee (for the invoice)</Label>
            <Switch id={`fee-gst-${type}`} checked={gstOn} onCheckedChange={setGstOn} aria-label="Charge GST on this fee" />
          </div>
          {gstOn && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>GST rate</Label>
                <Select value={rate} onValueChange={setRate}>
                  <SelectTrigger aria-label="GST rate"><SelectValue /></SelectTrigger>
                  <SelectContent>{["5", "12", "18", "28"].map((r) => <SelectItem key={r} value={r}>{r}%</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>The amount above is</Label>
                <Select value={inclusive ? "incl" : "excl"} onValueChange={(v) => setInclusive(v === "incl")}>
                  <SelectTrigger aria-label="Amount includes GST"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="excl">Without GST (add GST on top)</SelectItem>
                    <SelectItem value="incl">With GST already included</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label htmlFor={`fee-sac-${type}`}>SAC code</Label><Input id={`fee-sac-${type}`} value={sac} maxLength={8} onChange={(e) => setSac(e.target.value.replace(/\D/g, ""))} /></div>
            </div>
          )}
          {Number(amount) > 0 && (
            <p className="text-xs text-muted-foreground">
              The applicant pays <b className="text-foreground">₹{shown.total.toLocaleString("en-IN")}</b>
              {gstOn ? <> — fee ₹{shown.base.toLocaleString("en-IN")} + GST ₹{shown.gst.toLocaleString("en-IN")}</> : " (no GST)"}
            </p>
          )}
        </div>
        </>
      )}
      <Button size="sm" variant="outline" disabled={set.isPending} onClick={save}>
        {set.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Save
      </Button>
    </div>
  );
}
