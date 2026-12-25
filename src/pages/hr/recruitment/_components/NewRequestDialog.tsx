import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { toAppError } from "@/lib/errors.ts";
import { REASON_LABEL, ROLE_LABEL, useBranchUnits, useCreateRequest, waitingAt } from "@/data/hr-recruitment.ts";
import { Remarks } from "./hr-ui.tsx";

/**
 * A branch manager asks for a position. Submitting a request does NOT create a
 * vacancy — only Head Office approval does (the dialog says so).
 */
export default function NewRequestDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const branches = useBranchUnits();
  const create = useCreateRequest();
  const [branch, setBranch] = useState("");
  const [role, setRole] = useState("rm");
  const [headcount, setHeadcount] = useState("1");
  const [reason, setReason] = useState("new_business");
  const [joining, setJoining] = useState("");
  const [emp, setEmp] = useState("full_time");
  const [comp, setComp] = useState("");
  const [just, setJust] = useState("");

  const reset = () => { setBranch(""); setRole("rm"); setHeadcount("1"); setReason("new_business"); setJoining(""); setEmp(role === "commission_based" ? "commission_based" : "full_time"); setComp(""); setJust(""); };

  const submit = (asDraft: boolean) =>
    create.mutate({
      orgUnit: branch, role, headcount: Number(headcount), reason, joining: joining || null,
      employmentType: emp, compensation: comp, justification: just, submit: !asDraft,
    }, {
      onSuccess: (id) => {
        if (asDraft) toast.success("Draft saved");
        else void waitingAt("hr_manpower_requests", id).then((where) => toast.success("Request submitted", { description: where }));
        reset();
        onClose();
      },
      onError: (e) => toast.error("Could not save the request", { description: toAppError(e).message }),
    });

  const valid = !!branch && Number(headcount) >= 1 && just.trim().length > 3;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New manpower request</DialogTitle>
          <DialogDescription>
            This asks for a position — it does not create one. It goes to whoever needs to review it (RSM or NSM where there is one), and
            Head Office authorises the vacancy, headcount and compensation. You can't hire, promise a salary or issue an offer before that.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="nr-branch">Branch<span className="text-danger"> *</span></Label>
            <Select value={branch || undefined} onValueChange={setBranch}>
              <SelectTrigger id="nr-branch"><SelectValue placeholder={branches.isLoading ? "Loading…" : "Select branch"} /></SelectTrigger>
              <SelectContent>{(branches.data ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nr-role">Role</Label>
            <Select value={role} onValueChange={(v) => { setRole(v); if (v === "commission_based") setEmp("commission_based"); }}>
              <SelectTrigger id="nr-role"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ROLE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="nr-hc">Number required</Label><Input id="nr-hc" type="number" min={1} max={50} value={headcount} onChange={(e) => setHeadcount(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="nr-reason">Reason for hiring</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger id="nr-reason"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(REASON_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="nr-join">Proposed joining date</Label><Input id="nr-join" type="date" value={joining} onChange={(e) => setJoining(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="nr-emp">Employment type</Label>
            <Select value={emp} onValueChange={setEmp}>
              <SelectTrigger id="nr-emp"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[["full_time", "Full-time"], ["part_time", "Part-time"], ["fixed_term", "Fixed-term"], ["commission_based", "Commission-based arrangement"]].map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="nr-comp">Proposed compensation</Label><Input id="nr-comp" value={comp} onChange={(e) => setComp(e.target.value)} placeholder="e.g. fixed + variable / commission scheme" /></div>
          <div className="sm:col-span-2"><Remarks id="nr-just" label="Business justification" value={just} onChange={setJust} rows={3} /></div>
        </div>
        {role === "commission_based" && (
          <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
            A commission-based employee is not an external referral partner. Head Office decides the contractual model and the legal employment status — commission-based pay does not by itself decide it.
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="outline" disabled={!valid || create.isPending} onClick={() => submit(true)}>Save draft</Button>
          <Button disabled={!valid || create.isPending} onClick={() => submit(false)}>
            {create.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
