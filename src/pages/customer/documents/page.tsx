import { useState, useRef } from "react";
import { useDocuments, useDocumentTypes, useUploadDocument, useDocumentUrl } from "@/data/documents.ts";
import { Authenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { motion, AnimatePresence } from "motion/react";
import {
  FileText, Upload, CheckCircle, Clock, XCircle, AlertCircle,
  CloudUpload, File, Trash2, RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { CUSTOMER_DOC_CODES } from "@/lib/customer-documents.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { cn } from "@/lib/utils.ts";
import { formatDistanceToNow } from "date-fns";

// ── Document categories ───────────────────────────────────────────────────────

const DOC_CATEGORIES = [
  { key: "identity",         label: "Identity Proof",     desc: "Aadhaar, Passport, Voter ID",     required: true  },
  { key: "pan",              label: "PAN Card",            desc: "Permanent Account Number",        required: true  },
  { key: "income",           label: "Income Proof",        desc: "Salary slips, Form 16, ITR",      required: true  },
  { key: "bank_statement",   label: "Bank Statement",      desc: "Last 6 months statement",         required: true  },
  { key: "address",          label: "Address Proof",       desc: "Utility bill, rent agreement",    required: true  },
  { key: "employment",       label: "Employment Letter",   desc: "From current employer",           required: false },
  { key: "business",         label: "Business Proof",      desc: "For self-employed applicants",    required: false },
];

const STATUS_CONFIG = {
  pending:      { label: "Pending Review", icon: Clock,        bg: "oklch(0.96 0.02 50)",   color: "oklch(0.60 0.16 50)"  },
  under_review: { label: "Under Review",   icon: RefreshCw,    bg: "oklch(0.96 0.02 245)",  color: "oklch(0.38 0.12 245)" },
  approved:     { label: "Approved",       icon: CheckCircle,  bg: "oklch(0.96 0.04 155)",  color: "oklch(0.54 0.15 155)" },
  rejected:     { label: "Rejected",       icon: XCircle,      bg: "oklch(0.96 0.03 20)",   color: "oklch(0.55 0.18 25)"  },
  expired:      { label: "Expired",        icon: AlertCircle,  bg: "oklch(0.94 0.01 230)",  color: "oklch(0.55 0.04 230)" },
};

type DocStatus = keyof typeof STATUS_CONFIG;

// ── Upload state per category ─────────────────────────────────────────────────

type UploadState = {
  progress: number;   // 0-100
  uploading: boolean;
};

// ── Upload zone component ─────────────────────────────────────────────────────

function UploadZone({
  categoryKey,
  categoryLabel,
  onUpload,
  uploadState,
}: {
  categoryKey: string;
  categoryLabel: string;
  onUpload: (file: File, category: string) => Promise<void>;
  uploadState?: UploadState;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFile = async (file: File) => {
    const maxSize = 10 * 1024 * 1024; // 10 MB
    if (file.size > maxSize) { toast.error("File too large. Max 10 MB."); return; }
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    if (!allowed.includes(file.type)) { toast.error("Only PDF, JPG, PNG allowed."); return; }
    await onUpload(file, categoryKey);
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) await handleFile(file);
      }}
      onClick={() => inputRef.current?.click()}
      className={cn(
        "border-2 border-dashed rounded-xl p-4 flex flex-col items-center gap-2 cursor-pointer transition-all",
        dragging ? "border-blue-400 bg-blue-50" : "hover:border-blue-300 hover:bg-blue-50/40",
      )}
      style={{
        borderColor: dragging ? "oklch(0.54 0.15 245)" : "oklch(0.88 0.015 230)",
        background: dragging ? "oklch(0.97 0.015 245)" : undefined,
      }}
    >
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) await handleFile(file);
          e.target.value = "";
        }}
      />
      {uploadState?.uploading ? (
        <>
          <div className="w-8 h-8 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" style={{ borderColor: "oklch(0.38 0.12 245)", borderTopColor: "transparent" }} />
          <p className="text-xs text-muted-foreground">Uploading {categoryLabel}…</p>
          <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ background: "linear-gradient(90deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
              initial={{ width: "0%" }}
              animate={{ width: `${uploadState.progress}%` }}
            />
          </div>
        </>
      ) : (
        <>
          <CloudUpload className="w-6 h-6" style={{ color: "oklch(0.55 0.08 245)" }} />
          <p className="text-xs text-center text-muted-foreground">
            Drop file here or <span className="font-semibold" style={{ color: "oklch(0.38 0.12 245)" }}>browse</span>
          </p>
          <p className="text-[10px] text-muted-foreground">PDF, JPG, PNG · Max 10 MB</p>
        </>
      )}
    </div>
  );
}

// ── Inner page (authenticated) ────────────────────────────────────────────────

function CustomerDocumentsInner() {
  // RLS scopes `documents` to the caller, so this is "my documents".
  const { data: myDocs } = useDocuments();
  const { data: docTypes } = useDocumentTypes();
  const upload = useUploadDocument();
  const customerId = useAuthContext()?.customerId ?? undefined;
  const signUrl = useDocumentUrl();

  const [uploadStates, setUploadStates] = useState<Record<string, UploadState>>({});

  const handleUpload = async (file: File, category: string) => {
    setUploadStates((prev) => ({ ...prev, [category]: { progress: 10, uploading: true } }));
    const categoryLabel = DOC_CATEGORIES.find((c) => c.key === category)?.label ?? category;
    try {
      // Convex's three-step dance (get URL → POST → save record) collapses to
      // one call: `useUploadDocument` puts the object in Storage and writes the
      // metadata row, removing the object if the row fails.
      const docType = docTypes?.find((t) => t.code === CUSTOMER_DOC_CODES[category]?.[0]);
      if (!docType) throw new Error("This document type is not set up yet. Please contact Borofirst.");

      await upload.mutateAsync({
        file,
        documentTypeId: docType.id,
        title: categoryLabel,
        customerId,
        onProgress: (progress) =>
          setUploadStates((prev) => ({ ...prev, [category]: { progress, uploading: true } })),
      });

      setUploadStates((prev) => ({ ...prev, [category]: { progress: 100, uploading: false } }));
      toast.success(`${categoryLabel} uploaded successfully`);
    } catch (err) {
      setUploadStates((prev) => ({ ...prev, [category]: { progress: 0, uploading: false } }));
      toast.error("Upload failed", { description: toAppError(err).message });
    }
  };

  // Which box each uploaded document belongs in: by its type.
  const boxOfType = new Map<string, string>();
  for (const cat of DOC_CATEGORIES) {
    for (const code of CUSTOMER_DOC_CODES[cat.key] ?? []) {
      const name = docTypes?.find((t) => t.code === code)?.name;
      if (name && !boxOfType.has(name)) boxOfType.set(name, cat.key);
    }
  }
  const docsByCategory = (myDocs ?? []).reduce<Record<string, typeof myDocs>>((acc, doc) => {
    const key = boxOfType.get(doc.document_type ?? "") ?? "other";
    if (!acc[key]) acc[key] = [];
    acc[key]!.push(doc);
    return acc;
  }, {});

  const totalUploaded = (myDocs ?? []).length;
  const approvedCount = (myDocs ?? []).filter((d) => d.status === "approved").length;
  const pendingCount = (myDocs ?? []).filter((d) => d.status === "pending" || d.status === "under_review").length;

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total Uploaded", value: totalUploaded, color: "oklch(0.38 0.12 245)" },
          { label: "Approved", value: approvedCount, color: "oklch(0.54 0.15 155)" },
          { label: "Pending Review", value: pendingCount, color: "oklch(0.60 0.16 50)" },
        ].map((stat) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-4 rounded-2xl text-center"
            style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
          >
            <p className="text-2xl font-black" style={{ color: stat.color }}>{stat.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{stat.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Document categories */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {DOC_CATEGORIES.map((cat, i) => {
          const uploaded = docsByCategory[cat.key] ?? [];
          const latestDoc = uploaded[0];
          const statusKey = (latestDoc?.status ?? null) as DocStatus | null;
          const statusCfg = statusKey ? STATUS_CONFIG[statusKey] : null;

          return (
            <motion.div
              key={cat.key}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.06 + i * 0.05 }}
              className="rounded-2xl overflow-hidden"
              style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
            >
              <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "oklch(0.70 0.12 175 / 12%)" }}>
                    <FileText className="w-4 h-4" style={{ color: "oklch(0.70 0.12 175)" }} />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-foreground">{cat.label}</p>
                      {cat.required && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md" style={{ background: "oklch(0.55 0.18 25 / 10%)", color: "oklch(0.55 0.18 25)" }}>
                          Required
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{cat.desc}</p>
                  </div>
                </div>
                {statusCfg && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg" style={{ background: statusCfg.bg }}>
                    <statusCfg.icon className="w-3 h-3" style={{ color: statusCfg.color }} />
                    <span className="text-[11px] font-semibold" style={{ color: statusCfg.color }}>{statusCfg.label}</span>
                  </div>
                )}
              </div>

              <div className="p-5 space-y-4">
                {/* Previously uploaded files */}
                <AnimatePresence>
                  {uploaded.length > 0 && (
                    <div className="space-y-2">
                      {uploaded.slice(0, 3).map((doc) => (
                        <motion.div
                          key={doc.id}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="flex items-center gap-3 p-2.5 rounded-xl"
                          style={{ background: "oklch(0.985 0.003 230)", border: "1px solid oklch(0.93 0.01 230)" }}
                        >
                          <File className="w-4 h-4 flex-shrink-0" style={{ color: "oklch(0.55 0.04 230)" }} />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-foreground truncate">{doc.file_name ?? doc.title}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {doc.file_size_bytes ? `${(doc.file_size_bytes / 1024).toFixed(0)} KB · ` : ""}
                              {formatDistanceToNow(new Date(doc.created_at), { addSuffix: true })}
                            </p>
                          </div>
                          {/* Buckets are private, so there is no durable URL.
                              The tab is opened SYNCHRONOUSLY and its location
                              set once the signed URL resolves — opening after
                              the await would be swallowed by popup blockers. */}
                          <button
                            type="button"
                            className="text-[11px] font-semibold transition-opacity hover:opacity-80"
                            style={{ color: "oklch(0.38 0.12 245)" }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const tab = window.open("", "_blank", "noopener,noreferrer");
                              signUrl.mutate(
                                { bucket: doc.bucket, path: doc.object_path },
                                {
                                  onSuccess: (url) => {
                                    if (tab) tab.location.href = url;
                                  },
                                  onError: (err) => {
                                    tab?.close();
                                    toast.error("Could not open document", {
                                      description: toAppError(err).message,
                                    });
                                  },
                                },
                              );
                            }}
                          >
                            View
                          </button>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </AnimatePresence>

                {/* Upload zone */}
                <UploadZone
                  categoryKey={cat.key}
                  categoryLabel={cat.label}
                  onUpload={handleUpload}
                  uploadState={uploadStates[cat.key]}
                />
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function CustomerDocumentsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1200px] mx-auto">
      <PageHeader
        title="My Documents"
        subtitle="Upload and manage your verification documents securely."
        icon={Upload}
        iconColor="oklch(0.70 0.12 175)"
      />
      <AuthLoading>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      </AuthLoading>
      <Authenticated>
        <CustomerDocumentsInner />
      </Authenticated>
    </div>
  );
}
