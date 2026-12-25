/**
 * Document Management (staff-facing).
 *
 * ── What this page used to be ────────────────────────────────────────────
 * `MOCK_DOCS` — eight fabricated rows with invented owners and review
 * history. `handleUpload` was `toast.success(...)` with no Supabase call.
 * Download, View Full and Re-upload had no `onClick` at all. The real
 * service (`data/documents.ts`) already existed, complete: real storage
 * upload with orphan cleanup, real signed URLs, real `verify_document()` —
 * this page simply never called any of it.
 *
 * ── What was also broken underneath, found while wiring this ────────────
 * Three bugs in the data layer itself, none related to this page's code:
 *   1. `documents`/`document_links` RLS recursed infinitely (0050).
 *   2. `useUploadDocument()`'s insert set no ownership column, so a document
 *      was invisible to its own uploader the instant it was created (0051,
 *      0052 — the fix needed a second migration because the first one hit a
 *      genuine Postgres RETURNING/self-reference quirk, reproduced and
 *      documented in 0052).
 *   3. `storage.objects` had RLS policies for `profile-images` only — no
 *      bucket used by this page had a write policy at all, so no upload
 *      through this page could ever have reached storage regardless of what
 *      the UI did (0054).
 * All four verified live via REST before this page was written, using the
 * exact payload shapes the hooks below actually send.
 */
import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Upload, Search, FileText, Image as ImageIcon,
  CheckCircle2, Clock, XCircle, AlertCircle, Eye,
  Download, FolderOpen, Shield, X, RefreshCw, ExternalLink, Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import FileDropZone, { type UploadedFile } from "@/components/ui/file-drop-zone.tsx";
import { notify } from "@/lib/toast.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import {
  useDocuments, useUploadDocument, useDocumentTypes, useDocumentUrl,
  useVerifyDocument, type DocumentRow,
} from "@/data/documents.ts";

// `document_status` — 9 real values (public.document_status). The mock's
// four-value pending/under_review/approved/rejected vocabulary did not match
// this at all.
const STATUS_CONFIG: Record<
  string,
  { label: string; icon: React.ElementType; color: string; bg: string; ring: string }
> = {
  requested:            { label: "Requested",            icon: Clock,        color: "text-muted-foreground",   bg: "bg-muted/50",   ring: "ring-border"   },
  uploaded:              { label: "Uploaded",              icon: Clock,        color: "text-blue-700",    bg: "bg-blue-50",    ring: "ring-blue-200"    },
  under_review:          { label: "Under Review",          icon: Shield,       color: "text-amber-700",   bg: "bg-amber-50",   ring: "ring-amber-200"   },
  approved:              { label: "Approved",              icon: CheckCircle2, color: "text-emerald-700", bg: "bg-emerald-50", ring: "ring-emerald-200" },
  rejected:              { label: "Rejected",              icon: XCircle,      color: "text-red-700",     bg: "bg-red-50",     ring: "ring-red-200"     },
  correction_required:   { label: "Correction Required",   icon: AlertCircle,  color: "text-orange-700",  bg: "bg-orange-50",  ring: "ring-orange-200"  },
  expired:               { label: "Expired",               icon: XCircle,      color: "text-muted-foreground",   bg: "bg-muted/50",   ring: "ring-border"   },
  archived:              { label: "Archived",              icon: FolderOpen,   color: "text-muted-foreground",   bg: "bg-muted/50",   ring: "ring-border"   },
  superseded:            { label: "Superseded",             icon: RefreshCw,    color: "text-muted-foreground",   bg: "bg-muted/50",   ring: "ring-border"   },
};

function statusConfig(status: string) {
  return STATUS_CONFIG[status] ?? { label: status, icon: FileText, color: "text-muted-foreground", bg: "bg-muted/50", ring: "ring-border" };
}

export default function DocumentsPage() {
  const perms = usePermissions();
  const canVerify = perms.can("documents", "approve") || perms.can("documents", "edit");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedDoc, setSelectedDoc] = useState<DocumentRow | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  // A document uploaded, verified or rejected by anyone this caller can see
  // shows up here without a refresh.
  useRealtime("documents");

  const docs = useDocuments();
  const rows = useMemo(() => docs.data ?? [], [docs.data]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const d of rows) {
      if (d.category_code && !seen.has(d.category_code)) seen.set(d.category_code, d.category_name ?? d.category_code);
    }
    return [...seen.entries()].map(([code, name]) => ({ code, name }));
  }, [rows]);

  const filtered = useMemo(
    () =>
      rows.filter((d) => {
        const matchesSearch =
          !search ||
          d.title.toLowerCase().includes(search.toLowerCase()) ||
          d.file_name.toLowerCase().includes(search.toLowerCase());
        const matchesCategory = categoryFilter === "all" || d.category_code === categoryFilter;
        const matchesStatus = statusFilter === "all" || d.status === statusFilter;
        return matchesSearch && matchesCategory && matchesStatus;
      }),
    [rows, search, categoryFilter, statusFilter],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const d of rows) c[d.status] = (c[d.status] ?? 0) + 1;
    return c;
  }, [rows]);

  return (
    <div className="flex flex-col gap-5 min-h-full p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">Document Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {docs.isLoading ? "Loading…" : `${filtered.length} of ${rows.length} document${rows.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setShowUpload(true)}
          disabled={!perms.can("documents", "create")}
          title={perms.can("documents", "create") ? undefined : "You don't have permission to upload documents"}
          className="gap-2 cursor-pointer self-start sm:self-auto"
        >
          <Upload className="w-4 h-4" />
          Upload Document
        </Button>
      </div>

      {/* Status summary bar — real counts, not the fixed four the mock had */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={cn(
            "flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
            statusFilter === "all" ? "bg-slate-800 text-white border-slate-800" : "bg-card text-muted-foreground border-border hover:border-border",
          )}
        >
          All ({rows.length})
        </button>
        {Object.entries(STATUS_CONFIG).map(([key, cfg]) => {
          const count = counts[key] ?? 0;
          if (!count) return null;
          const Icon = cfg.icon;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(statusFilter === key ? "all" : key)}
              className={cn(
                "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
                statusFilter === key ? `${cfg.bg} ${cfg.color} ring-1 ${cfg.ring} border-transparent` : "bg-card text-muted-foreground border-border hover:border-border",
              )}
            >
              <Icon className="w-3 h-3" />
              {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Category tabs — real categories present in the caller's own visible documents */}
      {categories.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={cn(
              "flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
              categoryFilter === "all" ? "bg-slate-800 text-white border-slate-800" : "bg-card text-muted-foreground border-border hover:border-border",
            )}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.code}
              type="button"
              onClick={() => setCategoryFilter(cat.code)}
              className={cn(
                "flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
                categoryFilter === cat.code ? "bg-slate-800 text-white border-slate-800" : "bg-card text-muted-foreground border-border hover:border-border",
              )}
            >
              {cat.name}
            </button>
          ))}
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search documents..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 text-sm" />
        {search && (
          <button type="button" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer">
            <X className="w-3.5 h-3.5 text-muted-foreground hover:text-muted-foreground" />
          </button>
        )}
      </div>

      {/* Documents grid */}
      {docs.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 w-full rounded-xl" />)}
        </div>
      ) : docs.error ? (
        <div role="alert" className="flex flex-col items-center justify-center py-16 text-center">
          <AlertCircle className="w-8 h-8 text-danger mb-3" />
          <p className="text-foreground font-semibold">Could not load documents</p>
          <p className="text-sm text-muted-foreground mt-1">{(docs.error as Error).message}</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => void docs.refetch()}>Try again</Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <FolderOpen className="w-7 h-7 text-muted-foreground/60" />
          </div>
          <p className="text-muted-foreground font-semibold">{rows.length === 0 ? "No documents yet" : "No documents found"}</p>
          <p className="text-sm text-muted-foreground mt-1">{rows.length === 0 ? "Upload the first document to get started." : "Try adjusting your filters or search."}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filtered.map((doc, idx) => (
            <DocCard key={doc.id} doc={doc} idx={idx} onClick={() => setSelectedDoc(doc)} />
          ))}
        </div>
      )}

      <AnimatePresence>
        {selectedDoc && (
          <DocDetailPanel
            doc={selectedDoc}
            canVerify={canVerify}
            onClose={() => setSelectedDoc(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showUpload && <UploadModal onClose={() => setShowUpload(false)} />}
      </AnimatePresence>
    </div>
  );
}

// ── Doc Card ──────────────────────────────────────────────────────────────────
function DocCard({ doc, idx, onClick }: { doc: DocumentRow; idx: number; onClick: () => void }) {
  const cfg = statusConfig(doc.status);
  const StatusIcon = cfg.icon;
  const FileIcon = doc.mime_type.startsWith("image/") ? ImageIcon : FileText;
  const sizeMb = (doc.file_size_bytes / (1024 * 1024)).toFixed(doc.file_size_bytes < 1024 * 1024 ? 2 : 1);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: idx * 0.04, duration: 0.2 }}
      className="bg-card rounded-xl border border-border overflow-hidden hover:shadow-md hover:border-blue-200 transition-all cursor-pointer group"
      onClick={onClick}
    >
      <div
        className="h-28 flex items-center justify-center relative"
        style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}
      >
        <FileIcon className="w-10 h-10 text-muted-foreground/60" />
        <div className={cn("absolute top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1", cfg.bg, cfg.color, cfg.ring)}>
          <StatusIcon className="w-2.5 h-2.5" />
          {cfg.label}
        </div>
      </div>
      <div className="p-3">
        <p className="text-xs font-semibold text-foreground truncate">{doc.title}</p>
        <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{doc.file_name}</p>
        <div className="flex items-center justify-between mt-2">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground truncate max-w-[100px]">
            {doc.category_name ?? doc.document_type ?? "—"}
          </span>
          <span className="text-[10px] text-muted-foreground flex-shrink-0">{sizeMb}MB</span>
        </div>
      </div>
    </motion.div>
  );
}

// ── Doc Detail Panel ──────────────────────────────────────────────────────────
function DocDetailPanel({ doc, canVerify, onClose }: { doc: DocumentRow; canVerify: boolean; onClose: () => void }) {
  const cfg = statusConfig(doc.status);
  const StatusIcon = cfg.icon;
  const perms = usePermissions();
  const canDownload = perms.allow("documents.download", "documents.view");
  const canPrint = perms.allow("documents.print", "documents.view");
  const canReject = perms.allow("documents.reject", canVerify);
  const canDelete = perms.allow("documents.delete", false) && perms.wired;
  const getUrl = useDocumentUrl();
  const verify = useVerifyDocument();
  const [busy, setBusy] = useState<"download" | "view" | "verify" | "reject" | null>(null);

  const openSigned = async (mode: "download" | "view") => {
    setBusy(mode);
    try {
      const url = await getUrl.mutateAsync({ bucket: doc.bucket, path: doc.object_path, expiresIn: 60 });
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      if (mode === "download") a.download = doc.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      notify.error(e, `Could not ${mode === "download" ? "download" : "open"} the document`);
    } finally {
      setBusy(null);
    }
  };

  // Print: pictures print straight away; for a PDF the browser's own viewer opens in a new tab, where Print is one click away.
  const printDoc = async () => {
    setBusy("view");
    try {
      const url = await getUrl.mutateAsync({ bucket: doc.bucket, path: doc.object_path, expiresIn: 120 });
      if (/^image\//.test(doc.mime_type ?? "")) {
        const w = window.open("", "_blank");
        if (w) { w.document.write(`<img src="${url}" style="max-width:100%" onload="window.print()">`); w.document.close(); }
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
        notify.info("Opened in a new tab", "Press Ctrl+P there to print it.");
      }
    } catch (e) {
      notify.error(e, "Could not open the document for printing");
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = (decision: "verify" | "reject") => {
    const notes = decision === "reject" ? window.prompt("Rejection reason (required):") : undefined;
    if (decision === "reject" && !notes) return;
    setBusy(decision === "verify" ? "verify" : "reject");
    verify.mutate(
      { documentId: doc.id, decision, notes: notes ?? undefined },
      {
        onSuccess: () => {
          notify.success(decision === "verify" ? "Document approved" : "Document rejected");
          onClose();
        },
        onError: (e) => notify.error(e, "Could not update document status"),
        onSettled: () => setBusy(null),
      },
    );
  };

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] as const }}
        className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-lg flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-border flex-shrink-0" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-foreground truncate pr-2">{doc.title}</p>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer flex-shrink-0">
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>
          <div className={cn("mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1", cfg.bg, cfg.color, cfg.ring)}>
            <StatusIcon className="w-3 h-3" />
            {cfg.label}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="w-full h-44 rounded-xl flex flex-col items-center justify-center gap-2 border border-border" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
            <FileText className="w-12 h-12 text-muted-foreground/60" />
            <p className="text-xs text-muted-foreground">Private bucket — preview opens a short-lived signed link</p>
            <Button size="sm" variant="outline" className="cursor-pointer gap-1.5 text-xs mt-1" onClick={() => void openSigned("view")} disabled={busy !== null}>
              {busy === "view" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
              View Full <ExternalLink className="w-3 h-3" />
            </Button>
          </div>

          <div className="space-y-2.5">
            {[
              { label: "File Name", value: doc.file_name },
              { label: "Category", value: doc.category_name ?? "—" },
              { label: "Document Type", value: doc.document_type ?? "—" },
              { label: "File Size", value: `${(doc.file_size_bytes / 1024).toFixed(1)} KB` },
              { label: "Uploaded", value: new Date(doc.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) },
              doc.verified_at ? { label: "Reviewed", value: new Date(doc.verified_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) } : null,
            ].filter((x): x is { label: string; value: string } => x !== null).map((item) => (
              <div key={item.label} className="flex items-start justify-between py-1.5 border-b border-border last:border-0">
                <span className="text-xs text-muted-foreground">{item.label}</span>
                <span className="text-xs font-medium text-foreground text-right ml-4 max-w-[150px] truncate">{item.value}</span>
              </div>
            ))}
          </div>

          {doc.status === "rejected" && doc.rejection_notes && (
            <div className="p-3 bg-red-50 border border-red-100 rounded-xl">
              <p className="text-xs font-semibold text-red-700 mb-1">Rejection Reason</p>
              <p className="text-xs text-red-600">{doc.rejection_notes}</p>
            </div>
          )}
        </div>

        <div className="flex-shrink-0 px-5 py-4 border-t border-border flex flex-col gap-2.5">
          {canDownload && (
            <Button variant="outline" size="sm" className="w-full cursor-pointer gap-1.5" onClick={() => void openSigned("download")} disabled={busy !== null}>
              {busy === "download" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Download
            </Button>
          )}
          {canPrint && (
            <Button variant="outline" size="sm" className="w-full cursor-pointer gap-1.5" onClick={() => void printDoc()} disabled={busy !== null}>
              <Printer className="w-3.5 h-3.5" /> Print
            </Button>
          )}
          {canDelete && <DeleteRecordButton table="documents" id={doc.id} what="this document" className="w-full" onDone={onClose} />}
          {canVerify && !["approved", "rejected", "archived", "superseded"].includes(doc.status) && (
            <div className="flex gap-2.5">
              {canReject && (
              <Button
                size="sm"
                variant="destructive"
                className="flex-1 cursor-pointer gap-1.5"
                onClick={() => handleVerify("reject")}
                disabled={busy !== null}
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </Button>
              )}
              <Button
                size="sm"
                className="flex-1 cursor-pointer gap-1.5"
                onClick={() => handleVerify("verify")}
                disabled={busy !== null}
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
              </Button>
            </div>
          )}
        </div>
      </motion.div>
    </>
  );
}

// ── Upload Modal ─────────────────────────────────────────────────────────────
function UploadModal({ onClose }: { onClose: () => void }) {
  const types = useDocumentTypes();
  const upload = useUploadDocument();
  const [documentTypeId, setDocumentTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<UploadedFile | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const byCat = new Map<string, { code: string; name: string; types: typeof types.data }>();
    for (const t of types.data ?? []) {
      const cat = t.document_categories;
      const key = cat?.code ?? "OTHER";
      if (!byCat.has(key)) byCat.set(key, { code: key, name: cat?.name ?? "Other", types: [] });
      byCat.get(key)!.types!.push(t);
    }
    return [...byCat.values()];
  }, [types]);

  const handleUpload = async () => {
    setServerError(null);
    if (!file || !documentTypeId) {
      notify.error("Select a document type and a file", "Missing information");
      return;
    }
    try {
      await upload.mutateAsync({
        file: file.file,
        documentTypeId,
        title: title || file.name,
      });
      notify.success(`"${title || file.name}" uploaded`);
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Upload failed";
      setServerError(message);
      notify.error(e, "Upload failed");
    }
  };

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
      >
        <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md pointer-events-auto overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}>
                <Upload className="w-3.5 h-3.5 text-white" />
              </div>
              <p className="text-sm font-bold text-foreground">Upload Document</p>
            </div>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer">
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {serverError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Document Type *</label>
              <Select value={documentTypeId} onValueChange={setDocumentTypeId}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder={types.isLoading ? "Loading…" : "Select document type"} />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {grouped.map((group) => (
                    <div key={group.code}>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{group.name}</p>
                      {(group.types ?? []).map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </div>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Title</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Defaults to file name" className="h-9 text-sm" />
            </div>

            <FileDropZone
              label="Select File"
              accept="image/*,.pdf"
              maxSizeMb={25}
              value={file}
              onChange={setFile}
              required
            />

            <div className="flex gap-3">
              <Button variant="outline" onClick={onClose} className="cursor-pointer flex-1" disabled={upload.isPending}>Cancel</Button>
              <Button
                className="flex-1 cursor-pointer"
                onClick={() => void handleUpload()}
                disabled={upload.isPending || !file || !documentTypeId}
              >
                {upload.isPending ? "Uploading…" : "Upload"}
              </Button>
            </div>
          </div>
        </div>
      </motion.div>
    </>
  );
}
