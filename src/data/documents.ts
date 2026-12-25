/**
 * Documents.
 *
 * Replaces `api.documents.*`. The upload model changed shape completely:
 *
 *   Convex   generateUploadUrl() → POST the file → saveDocument(storageId)
 *   Supabase upload to a Storage bucket → INSERT the metadata row
 *
 * The order matters and is the reverse of what feels natural. The file is
 * uploaded FIRST and the row written second, because a row pointing at an
 * object that does not exist is a broken document in every list and every
 * checklist. An orphaned object with no row is invisible and cleanable.
 *
 * Verification is not done here. `verify_document()` (0041) enforces the
 * permission, validates the status transition through `change_status()`, keeps
 * the checklist in step and raises a deficiency on a correction request. Doing
 * any of that with a client-side UPDATE would bypass all four.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError, AppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";
import { rpc } from "./client.ts";

export type DocumentRow = {
  id: string;
  title: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  status: string;
  bucket: string;
  object_path: string;
  expires_on: string | null;
  verified_at: string | null;
  rejection_notes: string | null;
  created_at: string;
  document_type: string | null;
  category_code: string | null;
  category_name: string | null;
};

const DOC_SELECT =
  "id,title,file_name,mime_type,file_size_bytes,status,bucket,object_path," +
  "expires_on,verified_at,rejection_notes,created_at," +
  "document_types(name,document_categories(code,name))";

type DocRaw = Omit<DocumentRow, "document_type" | "category_code" | "category_name"> & {
  document_types: { name: string; document_categories: { code: string; name: string } | null } | null;
};

function mapDoc(r: DocRaw): DocumentRow {
  const { document_types, ...rest } = r;
  return {
    ...rest,
    document_type: document_types?.name ?? null,
    category_code: document_types?.document_categories?.code ?? null,
    category_name: document_types?.document_categories?.name ?? null,
  };
}

export function useDocuments(applicationId?: string) {
  return useQuery({
    queryKey: [...QK.documents, applicationId ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<DocumentRow[]> => {
      const supabase = requireSupabase();

      if (applicationId) {
        // Documents reach an application through `document_links`, so the
        // filter goes through the join rather than a column on `documents`.
        const { data, error } = await supabase
          .from("documents")
          .select(`${DOC_SELECT},document_links!inner(application_id)`)
          .eq("document_links.application_id", applicationId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false });
        if (error) throw toAppError(error);
        return ((data ?? []) as unknown as DocRaw[]).map(mapDoc);
      }

      const { data, error } = await supabase
        .from("documents")
        .select(DOC_SELECT)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as DocRaw[]).map(mapDoc);
    },
  });
}

// ── Upload ───────────────────────────────────────────────────────────────────

export type UploadInput = {
  file: File;
  documentTypeId: string;
  title?: string;
  applicationId?: string;
  propertyId?: string;
  customerId?: string;
  partnerId?: string;
  /** 0–100. */
  onProgress?: (percent: number) => void;
};

/**
 * Buckets provisioned by `supabase/migrations/0001_storage_buckets.sql`:
 *   customer-documents  partner-documents  employee-documents
 *   kyc  property  loan  profile-images  reports
 *
 * All private, 25 MB cap, PDF/JPEG/PNG/WebP only — the same limits enforced
 * client-side below, so a rejection is immediate rather than after the upload.
 */
export const BUCKETS = {
  customer: "customer-documents",
  partner: "partner-documents",
  employee: "employee-documents",
  kyc: "kyc",
  property: "property",
  loan: "loan",
  avatar: "profile-images",
  reports: "reports",
} as const;

function resolveBucket(scope: {
  applicationId?: string;
  propertyId?: string;
  customerId?: string;
  partnerId?: string;
}): string {
  if (scope.propertyId) return BUCKETS.property;
  if (scope.applicationId) return BUCKETS.loan;
  if (scope.customerId) return BUCKETS.customer;
  if (scope.partnerId) return BUCKETS.partner;
  return BUCKETS.loan;
}

/** Reject before uploading rather than after. */
const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_DOC_BYTES = MAX_BYTES;
const ALLOWED = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
]);

export const ALLOWED_DOC_TYPES = ALLOWED;

export function useUploadDocument() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: UploadInput): Promise<string> => {
      const { file, documentTypeId, title, applicationId, propertyId, customerId, partnerId } =
        input;

      if (file.size > MAX_BYTES) {
        throw new AppError(
          "VALIDATION",
          `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 25 MB.`,
        );
      }
      if (!ALLOWED.has(file.type)) {
        throw new AppError(
          "VALIDATION",
          "Only PDF, JPEG, PNG, WebP and HEIC files can be uploaded.",
        );
      }

      const supabase = requireSupabase();

      // Buckets are domain-scoped (0001_storage_buckets.sql), not one shared
      // "documents" bucket — Storage policies are written per bucket, so
      // property papers and KYC land in different places with different rules.
      const bucket = resolveBucket({ applicationId, propertyId, customerId, partnerId });

      // Path carries the owning entity so policies can authorise on the
      // prefix, and so an orphan is traceable to where it belonged.
      const scope = applicationId
        ? `applications/${applicationId}`
        : propertyId
          ? `properties/${propertyId}`
          : customerId
            ? `customers/${customerId}`
            : partnerId
              ? `partners/${partnerId}`
              : "unfiled";

      const safeName = file.name.replace(/[^\w.-]/g, "_");
      const objectPath = `${scope}/${crypto.randomUUID()}-${safeName}`;

      // 1. Object first. A row pointing at a missing object is a broken
      //    document everywhere it is listed; an orphaned object is invisible.
      const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(objectPath, file, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadError) throw toAppError(uploadError);

      input.onProgress?.(100);

      // 2. Metadata row.
      const { data, error } = await supabase
        .from("documents")
        .insert({
          document_type_id: documentTypeId,
          title: title ?? file.name,
          bucket,
          object_path: objectPath,
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
          status: "uploaded",
          ...(propertyId ? { property_id: propertyId } : {}),
          ...(customerId ? { customer_id: customerId } : {}),
          ...(partnerId ? { partner_id: partnerId } : {}),
        })
        .select("id")
        .single();

      if (error) {
        // The row failed, so the object is now an orphan. Remove it rather
        // than leaving storage to accumulate files nothing references.
        await supabase.storage.from(bucket).remove([objectPath]);
        throw toAppError(error);
      }

      const documentId = (data as { id: string }).id;

      if (applicationId) {
        const { error: linkError } = await supabase
          .from("document_links")
          .insert({ document_id: documentId, application_id: applicationId });
        if (linkError) throw toAppError(linkError);
      }

      return documentId;
    },

    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.documents });
      void qc.invalidateQueries({ queryKey: QK.applications });
    },
  });
}

/**
 * Document types, for populating pickers and resolving a code to an id.
 *
 * Seeded by `0038_property_and_document_masters.sql` — 73 types across 10
 * categories, every one of which appears verbatim in the Phase 15 DMS
 * documentation. Cached for the session: this is reference data that changes
 * on a deploy, not per request.
 */
export function useDocumentTypes() {
  return useQuery({
    queryKey: ["document-types"],
    enabled: isSupabaseConfigured,
    staleTime: Infinity,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("document_types")
        .select("id, code, name, document_categories(code, name)")
        .eq("is_active", true)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as Array<{
        id: string;
        code: string;
        name: string;
        document_categories: { code: string; name: string } | null;
      }>;
    },
  });
}

/**
 * Signed URL for viewing or downloading.
 *
 * The bucket is private, so there is no public URL. Links are short-lived by
 * design: loan documents contain PAN, Aadhaar and bank statements, and a URL
 * that stays valid is a URL that gets forwarded.
 */
export function useDocumentUrl() {
  return useMutation({
    mutationFn: async ({
      bucket,
      path,
      expiresIn = 60,
    }: {
      bucket: string;
      path: string;
      expiresIn?: number;
    }): Promise<string> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(path, expiresIn);
      if (error) throw toAppError(error);
      return data.signedUrl;
    },
  });
}

// ── Verification (Phase 09) ──────────────────────────────────────────────────

export type VerifyDecision =
  | "verify"
  | "reject"
  | "request_correction"
  | "start_review";

export function useVerifyDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      documentId: string;
      decision: VerifyDecision;
      notes?: string;
      reasonCode?: string;
      deficiencyType?: string;
    }) =>
      rpc<{ document_id: string; status: string; deficiency_id: string | null }>(
        "verify_document",
        {
          p_document_id: args.documentId,
          p_decision: args.decision,
          p_notes: args.notes ?? null,
          p_reason_code: args.reasonCode ?? null,
          p_deficiency_type: args.deficiencyType ?? null,
        },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.documents });
      void qc.invalidateQueries({ queryKey: QK.deficiencies });
    },
  });
}

/** Bulk verification. Reports per-document outcomes; one failure does not abort. */
export function useVerifyDocumentsBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      documentIds: string[];
      decision: VerifyDecision;
      notes?: string;
    }) =>
      rpc<{
        succeeded: number;
        failed: number;
        errors: Array<{ document_id: string; error: string }>;
      }>("verify_documents_bulk", {
        p_document_ids: args.documentIds,
        p_decision: args.decision,
        p_notes: args.notes ?? null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.documents });
      void qc.invalidateQueries({ queryKey: QK.deficiencies });
    },
  });
}
