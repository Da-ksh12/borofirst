/**
 * The documents on a partner's application: open, mark verified or rejected, add or replace a file, delete.
 * Files live in a private store; opening one makes a link that works for two minutes.
 */
import { useRef, useState } from "react";
import { ExternalLink, FileText, Loader2, Replace, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { OPTIONAL_DOCS, REQUIRED_DOCS, onboardingDocUrl, useOnboardingDocs, useSetDocStatus } from "@/data/onboarding.ts";
import { useAdminDeleteDoc, useAdminSaveDoc, type PartnerApplication } from "@/data/partner-admin.ts";

const ALL_TYPES = [...REQUIRED_DOCS, ...OPTIONAL_DOCS];
const label = (key: string) => ALL_TYPES.find((d) => d.key === key)?.label ?? key.replace(/_/g, " ");
const size = (n: number | null) => (n == null ? "" : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function PartnerDocsTab({ app, loading, canEdit }: { app: PartnerApplication | null; loading: boolean; canEdit: boolean }) {
  const perms = usePermissions();
  const docs = useOnboardingDocs(app?.id);
  const save = useAdminSaveDoc();
  const del = useAdminDeleteDoc();
  const setStatus = useSetDocStatus();
  const pick = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string>("");   // the document type being added or replaced
  const [newType, setNewType] = useState<string>(ALL_TYPES[0]!.key);
  const canVerify = perms.can("onboarding", "edit");

  if (loading) return <Skeleton className="h-32 w-full" />;
  if (!app) {
    return <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">This partner has no application, so there are no uploaded documents to manage. Partners added directly by an administrator start without documents.</p>;
  }

  const open = async (path: string) => {
    try { window.open(await onboardingDocUrl(path), "_blank", "noopener,noreferrer"); } catch (e) { toast.error("Could not open the file", { description: toAppError(e).message }); }
  };
  const choose = (type: string) => { setTarget(type); pick.current?.click(); };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !target) return;
    save.mutate({ appId: app.id, docType: target, file }, {
      onSuccess: () => toast.success(`${label(target)} saved`),
      onError: (x) => toast.error("Could not save the document", { description: toAppError(x).message }),
    });
  };
  const list = docs.data ?? [];
  const missing = REQUIRED_DOCS.filter((r) => !list.some((d) => d.doc_type === r.key));

  return (
    <div className="space-y-4">
      <input ref={pick} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />
      {missing.length > 0 && <p role="status" className="rounded-xl border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">Missing: {missing.map((m) => m.label).join(", ")}</p>}
      {docs.isLoading ? <Skeleton className="h-24 w-full" /> : list.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No documents uploaded yet.</p> : (
        <ul className="divide-y rounded-xl border">
          {list.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{label(d.doc_type)}</p>
                <p className="truncate text-xs text-muted-foreground">{d.file_name} {size(d.size_bytes) && `· ${size(d.size_bytes)}`}{d.remarks ? ` · ${d.remarks}` : ""}</p>
              </div>
              <StatusChip status={d.status} size="sm" />
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs" onClick={() => void open(d.object_path)}><ExternalLink className="size-3.5" aria-hidden="true" /> Open</Button>
                {canVerify && d.status !== "verified" && <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ docId: d.id, status: "verified" }, { onSuccess: () => toast.success("Marked verified"), onError: (x) => toast.error("Could not update", { description: toAppError(x).message }) })}>Verify</Button>}
                {canEdit && <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs" disabled={save.isPending} onClick={() => choose(d.doc_type)}><Replace className="size-3.5" aria-hidden="true" /> Replace</Button>}
                {canEdit && <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs text-danger hover:text-danger" disabled={del.isPending}
                  onClick={() => { if (window.confirm(`Delete ${label(d.doc_type)}? The partner would have to upload it again.`)) del.mutate(d.id, { onSuccess: () => toast.success("Document deleted"), onError: (x) => toast.error("Could not delete", { description: toAppError(x).message }) }); }}><Trash2 className="size-3.5" aria-hidden="true" /> Delete</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border p-3">
          <div className="min-w-56">
            <p className="mb-1 text-xs font-medium">Add a document</p>
            <Select value={newType} onValueChange={setNewType}>
              <SelectTrigger className="h-9 text-sm" aria-label="Document type"><SelectValue /></SelectTrigger>
              <SelectContent>{ALL_TYPES.map((d) => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button size="sm" className="h-9 gap-1.5" disabled={save.isPending} onClick={() => choose(newType)}>
            {save.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />} Choose file
          </Button>
          <p className="text-xs text-muted-foreground">PDF, JPG, PNG or WebP, up to 15 MB. A file of the same type replaces the old one.</p>
        </div>
      )}
    </div>
  );
}
