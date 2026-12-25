/**
 * Attach the actual documents while filling in the Loan Application Form.
 *
 * Files are held in the form until "Create application" is pressed (the file needs an application to belong to);
 * they are then uploaded to that application and its customer, exactly like a document added from the application.
 * Pick a common document with one tap, or choose any type from the list.
 */
import { useRef, useState } from "react";
import { FileText, Loader2, Paperclip, Plus, X, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import { notify } from "@/lib/toast.ts";
import { ALLOWED_DOC_TYPES, MAX_DOC_BYTES } from "@/data/documents.ts";

export type DocType = { id: string; code: string; name: string; document_categories: { code: string; name: string } | null };

export type UploadItem = {
  key: string;
  typeCode: string;
  file: File;
  state: "ready" | "uploading" | "done" | "failed";
  error?: string;
};

/** One-tap choices: the documents almost every file needs, then the ones that depend on how the applicant earns. */
function suggestions(occupation: string): string[] {
  const common = ["PAN_CARD", "AADHAAR", "PHOTOGRAPH", "ELECTRICITY_BILL"];
  const salaried = ["SALARY_SLIP", "FORM_16", "SALARY_ACCT_STMT"];
  const selfEmployed = ["ITR", "BIZ_BANK_STMT", "GST_CERTIFICATE"];
  if (occupation === "Salaried") return [...common, ...salaried];
  if (["Self-employed", "Business", "Professional"].includes(occupation)) return [...common, ...selfEmployed];
  return [...common, ...salaried.slice(0, 1), ...selfEmployed.slice(0, 1)];
}

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function DocumentUploads({
  items, onChange, types, occupation, locked, suggested,
}: {
  items: UploadItem[];
  onChange: (next: UploadItem[]) => void;
  types: DocType[] | undefined;
  occupation: string;
  /** Replaces the one-tap suggestions (document type codes), e.g. for a partner instead of a loan applicant. */
  suggested?: string[];
  /** True once the application exists — files can no longer be added or removed here. */
  locked?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const pendingType = useRef<string>("");
  const [anyType, setAnyType] = useState("");

  const nameOf = (code: string) => types?.find((t) => t.code === code)?.name ?? code.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  const known = (code: string) => !types || types.some((t) => t.code === code);

  const ask = (code: string) => { pendingType.current = code; input.current?.click(); };

  const add = (files: FileList | null) => {
    if (!files?.length || !pendingType.current) return;
    const next = [...items];
    for (const file of Array.from(files)) {
      if (file.size > MAX_DOC_BYTES) { notify.error(`${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB — the limit is 25 MB.`, "File too large"); continue; }
      if (!ALLOWED_DOC_TYPES.has(file.type)) { notify.error(`${file.name}: only PDF, JPEG, PNG, WebP and HEIC files can be uploaded.`, "Wrong file type"); continue; }
      next.push({ key: crypto.randomUUID(), typeCode: pendingType.current, file, state: "ready" });
    }
    onChange(next);
    if (input.current) input.current.value = "";
  };

  const grouped = (() => {
    const m = new Map<string, DocType[]>();
    for (const t of types ?? []) {
      const g = t.document_categories?.name ?? "Other";
      m.set(g, [...(m.get(g) ?? []), t]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  })();

  return (
    <section className="space-y-3 border-t border-border pt-4" data-testid="document-uploads">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Attach documents</h3>
        <p className="text-xs text-muted-foreground">
          Optional — add the files you already have (PDF, JPG, PNG, WebP or HEIC, up to 25 MB each). They are saved on the application when you create it.
        </p>
      </div>

      <input ref={input} type="file" multiple className="sr-only" aria-label="Choose document files" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" onChange={(e) => add(e.target.files)} />

      {!locked && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick add">
            {(suggested ?? suggestions(occupation)).filter(known).map((code) => (
              <button
                key={code} type="button" onClick={() => ask(code)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground/80 transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
              >
                <Plus className="size-3.5" aria-hidden="true" /> {nameOf(code)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={anyType || undefined} onValueChange={setAnyType}>
              <SelectTrigger className="h-9 w-full max-w-xs text-sm" aria-label="Another document type"><SelectValue placeholder="Another document type…" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {grouped.map(([group, list]) => (
                  <div key={group}>
                    <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{group}</p>
                    {list.map((t) => <SelectItem key={t.id} value={t.code}>{t.name}</SelectItem>)}
                  </div>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" size="sm" disabled={!anyType} className="cursor-pointer gap-1.5" onClick={() => ask(anyType)}>
              <Paperclip className="size-4" aria-hidden="true" /> Choose file
            </Button>
          </div>
        </>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card" aria-label="Attached documents">
          {items.map((it) => (
            <li key={it.key} className="flex items-center gap-3 px-3 py-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{nameOf(it.typeCode)}</p>
                <p className="truncate text-xs text-muted-foreground">{it.file.name} · {size(it.file.size)}</p>
                {it.state === "failed" && it.error && <p className="text-xs text-danger">{it.error}</p>}
              </div>
              <span className={cn("flex shrink-0 items-center gap-1 text-xs", it.state === "done" ? "text-success" : it.state === "failed" ? "text-danger" : "text-muted-foreground")}>
                {it.state === "uploading" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                {it.state === "done" && <CheckCircle2 className="size-3.5" aria-hidden="true" />}
                {it.state === "failed" && <AlertTriangle className="size-3.5" aria-hidden="true" />}
                {it.state === "ready" ? "Ready" : it.state === "uploading" ? "Uploading…" : it.state === "done" ? "Uploaded" : "Failed"}
              </span>
              {!locked && (
                <button type="button" aria-label={`Remove ${it.file.name}`} onClick={() => onChange(items.filter((x) => x.key !== it.key))} className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-danger">
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
