/**
 * Supabase Storage — bucket definitions and helpers.
 *
 * Phase 03 scope: DEFINITIONS ONLY. Nothing is uploaded here. The buckets
 * themselves are created by `supabase/migrations/0001_storage_buckets.sql`,
 * which is the single source of truth; this file mirrors it for typed access
 * from the client.
 */
import { requireSupabase } from "./client.ts";

// ── Buckets ──────────────────────────────────────────────────────────────────

export const BUCKETS = {
  CUSTOMER_DOCUMENTS: "customer-documents",
  PARTNER_DOCUMENTS: "partner-documents",
  EMPLOYEE_DOCUMENTS: "employee-documents",
  KYC: "kyc",
  PROPERTY: "property",
  LOAN: "loan",
  PROFILE_IMAGES: "profile-images",
  REPORTS: "reports",
} as const;

export type BucketName = (typeof BUCKETS)[keyof typeof BUCKETS];

export type BucketPolicy = {
  name: BucketName;
  /** Public buckets are readable without a signed URL. */
  public: boolean;
  fileSizeLimitBytes: number;
  allowedMimeTypes: string[];
  description: string;
};

const MB = 1024 * 1024;

const DOC_MIME = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const SHEET_MIME = [
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
];

/** Mirrors `supabase/migrations/0001_storage_buckets.sql`. */
export const BUCKET_POLICIES: Record<BucketName, BucketPolicy> = {
  [BUCKETS.CUSTOMER_DOCUMENTS]: {
    name: BUCKETS.CUSTOMER_DOCUMENTS,
    public: false,
    fileSizeLimitBytes: 25 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "Customer income, identity and application documents.",
  },
  [BUCKETS.PARTNER_DOCUMENTS]: {
    name: BUCKETS.PARTNER_DOCUMENTS,
    public: false,
    fileSizeLimitBytes: 25 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "DSA/partner agreements, KYC and empanelment documents.",
  },
  [BUCKETS.EMPLOYEE_DOCUMENTS]: {
    name: BUCKETS.EMPLOYEE_DOCUMENTS,
    public: false,
    fileSizeLimitBytes: 25 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "Employee HR records, offer letters and ID proofs.",
  },
  [BUCKETS.KYC]: {
    name: BUCKETS.KYC,
    public: false,
    fileSizeLimitBytes: 15 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "Aadhaar, PAN and selfie/liveness artefacts. Highly sensitive.",
  },
  [BUCKETS.PROPERTY]: {
    name: BUCKETS.PROPERTY,
    public: false,
    fileSizeLimitBytes: 50 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "Title deeds, approved plans, legal and technical reports.",
  },
  [BUCKETS.LOAN]: {
    name: BUCKETS.LOAN,
    public: false,
    fileSizeLimitBytes: 50 * MB,
    allowedMimeTypes: DOC_MIME,
    description: "Sanction letters, agreements and disbursement records.",
  },
  [BUCKETS.PROFILE_IMAGES]: {
    name: BUCKETS.PROFILE_IMAGES,
    public: true,
    fileSizeLimitBytes: 2 * MB,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    description: "User avatars. Public — never store sensitive imagery here.",
  },
  [BUCKETS.REPORTS]: {
    name: BUCKETS.REPORTS,
    public: false,
    fileSizeLimitBytes: 100 * MB,
    allowedMimeTypes: [...DOC_MIME, ...SHEET_MIME],
    description: "Generated MIS exports and scheduled report artefacts.",
  },
};

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Signed URL for reading a private object.
 * Replaces Convex's `ctx.storage.getUrl()`.
 */
export async function createSignedDownloadUrl(
  bucket: BucketName,
  path: string,
  expiresInSeconds = 60 * 10,
): Promise<string> {
  const { data, error } = await requireSupabase()
    .storage.from(bucket)
    .createSignedUrl(path, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}

/**
 * Signed URL for a direct browser upload.
 * Replaces Convex's `ctx.storage.generateUploadUrl()`.
 */
export async function createSignedUploadUrl(
  bucket: BucketName,
  path: string,
): Promise<{ signedUrl: string; token: string; path: string }> {
  const { data, error } = await requireSupabase()
    .storage.from(bucket)
    .createSignedUploadUrl(path);
  if (error) throw error;
  return data;
}
