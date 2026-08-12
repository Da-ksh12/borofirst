# 20 — Storage Architecture

Borofirst Corporate DSA Platform · Supabase Storage
Ref: Phase 15 DMS; Phase 19 §3 Data Classification, §4 Data Protection

---

## 1. Buckets

Eight buckets, created by `supabase/migrations/0001_storage_buckets.sql`
(written in Phase 03) and mirrored for typed client access in
`src/supabase/storage.ts`.

| Bucket | Public | Size limit | MIME types | Contents |
|---|---|---|---|---|
| `customer-documents` | No | 25 MB | PDF, JPEG, PNG, WebP | Income, identity, application documents |
| `partner-documents` | No | 25 MB | PDF, JPEG, PNG, WebP | DSA agreements, empanelment, partner KYC |
| `employee-documents` | No | 25 MB | PDF, JPEG, PNG, WebP | HR records, offer letters, ID proofs |
| `kyc` | No | 15 MB | PDF, JPEG, PNG, WebP | Aadhaar artefacts, PAN, selfie/liveness, **bureau reports** |
| `property` | No | 50 MB | PDF, JPEG, PNG, WebP | Title deeds, approved plans, legal & technical reports, site photos |
| `loan` | No | 50 MB | PDF, JPEG, PNG, WebP | Sanction letters, agreements, disbursement advices |
| `profile-images` | **Yes** | 2 MB | JPEG, PNG, WebP | Avatars only |
| `reports` | No | 100 MB | PDF, images, XLS/XLSX, CSV | Generated MIS exports |

**`profile-images` is the only public bucket.** Everything else requires a
signed URL. Avatars are rendered by `<img>` tags across the app; making them
private would mean minting a signed URL per avatar per page load.

> **Rule:** never store anything but an avatar in `profile-images`. It is
> world-readable to anyone who guesses the path.

---

## 2. Folder structure

Paths are deterministic, derived from the owning entity, and always start with
the owner's UUID so a storage policy can authorise on the first path segment.

```
customer-documents/
  {customer_id}/
    {document_type_code}/
      {document_id}_v{version}.{ext}

partner-documents/
  {partner_id}/
    agreements/{document_id}_v{version}.pdf
    kyc/{document_id}_v{version}.{ext}

employee-documents/
  {employee_id}/
    {document_type_code}/{document_id}_v{version}.{ext}

kyc/
  customer/{customer_id}/{document_type_code}/{document_id}_v{version}.{ext}
  partner/{partner_id}/{document_type_code}/{document_id}_v{version}.{ext}
  bureau/{customer_id}/{bureau}/{report_id}.pdf

property/
  {property_id}/
    legal/{document_id}_v{version}.pdf
    technical/{document_id}_v{version}.pdf
    photos/{technical_review_id}/{photo_type}_{n}.jpg

loan/
  {application_id}/
    sanction/{document_id}_v{version}.pdf
    agreement/{document_id}_v{version}.pdf
    disbursement/{disbursement_id}_{tranche}.pdf

profile-images/
  {user_id}/avatar.{ext}

reports/
  {yyyy}/{mm}/{report_definition_code}/{report_run_id}.{ext}
```

### Why the owner UUID leads

Supabase storage policies operate on the object path via
`storage.foldername(name)`. Leading with the owner id makes the check
`(storage.foldername(name))[1] = auth.uid()::text` — an O(1) string comparison —
possible for self-service buckets. A path like
`documents/2026/07/pan-card-ravi.pdf` cannot be authorised without a database
lookup on every object.

### Why not the customer's name

Object paths appear in logs, CDN caches and browser history. A path containing a
person's name plus "aadhaar" leaks personal data before the file is even opened.
UUIDs leak nothing.

---

## 3. File naming and versioning

Phase 15: *"No document should be permanently overwritten."*

- Filename always contains `{document_id}_v{version}`.
- Replacing a document creates a **new** `documents` row with
  `version = previous + 1`, `supersedes_id` pointing at the old row, and a
  `replacement_reason`. The old object stays in the bucket.
- The old `documents` row moves to `status = 'superseded'`; it is not deleted.
- `documents.content_hash` (SHA-256) supports the duplicate-document detection
  required by Phase 15 quality controls — the same PAN card uploaded twice is
  detected before it consumes storage.

**Consequence:** storage grows monotonically. Deletion is governed by retention
(§6), not by replacement.

---

## 4. Access control

Two layers, both required.

### Layer 1 — Storage policies (who may touch the object)

Current state, set in Phase 03:

| Bucket | Policy |
|---|---|
| `profile-images` | Public SELECT; INSERT/UPDATE only within `{auth.uid()}/` |
| All seven private buckets | **No client policy at all** — RLS is enabled on `storage.objects` and no permissive policy exists, so all anon/authenticated access is denied |

Private buckets are therefore reachable only via:

1. **A signed URL** minted server-side after a database authorisation check, or
2. **An Edge Function** using `service_role`.

This is deliberate. Writing storage policies that duplicate the RLS logic in
`documents` would create two sources of truth that drift apart. Instead the
database decides, and storage merely honours a short-lived signed URL.

### Layer 2 — The `documents` table (whether the user may know it exists)

`documents_read` (migration 0021) grants visibility only if the caller can
access the owning customer/partner/employee, or an application the document is
linked to. HR documents carry a *separate* policy requiring `hr.view`, so a line
manager who can see an employee cannot read their HR file.

### The download flow

```
Client requests document
        ↓
Edge Function verifies the caller can SELECT the documents row (RLS)
        ↓
Writes audit.document_access_logs (user, action, ip, basis)
        ↓
Mints a signed URL, TTL 10 minutes
        ↓
Client fetches the object directly from storage
```

The audit write happens **before** the URL is issued, so an access record exists
even if the download is abandoned. Ref: Phase 15 §Audit Trail.

### The upload flow

```
Client requests an upload slot for {document_type, subject}
        ↓
Edge Function checks the document_requirements checklist and permission
        ↓
Computes the deterministic object path
        ↓
Returns a signed upload URL (createSignedUploadUrl)
        ↓
Client PUTs the file directly to storage
        ↓
Client confirms; Edge Function inserts the documents row, updates
application_document_checklist, and queues OCR if configured
```

Files never transit the application server — the client uploads straight to
storage — but the `documents` row only exists after server-side confirmation, so
an orphaned object can never masquerade as a verified document.

---

## 5. Classification and bucket selection

`document_types.classification` (`public` / `internal` / `confidential` /
`restricted`) drives bucket choice:

| Classification | Bucket | Extra handling |
|---|---|---|
| `restricted` | `kyc` | Shortest signed-URL TTL; every access logged; `requires_masking` respected in the UI |
| `confidential` | `customer-documents`, `partner-documents`, `property`, `loan` | Signed URL, access logged |
| `internal` | `employee-documents`, `reports` | Signed URL |
| `public` | `profile-images` | Direct URL |

Bureau reports live in `kyc`, not `customer-documents` — Phase 19 §3 classifies
them as Restricted alongside Aadhaar.

---

## 6. Retention

`documents.retention_until` and `documents.is_legal_hold` exist and are honoured
by the (future) purge job:

```
purge candidate  ⟺  retention_until < today
                    AND is_legal_hold = false
                    AND status <> 'approved' on a live application
```

> ### ⚠ Retention periods are NOT set
>
> Phase 15 requires a *"Document retention policy"* and Phase 19 requires
> *"Document retention schedules"*, but **neither document states any duration**.
>
> RBI DSA guidelines, the DPDP Act and PMLA each impose different minimums, and
> lender agreements frequently impose their own. Choosing a number here would be
> inventing a compliance position.
>
> The schema supports any policy; the values must come from the client.
> Tracked as **MB-08** in `21-missing-business-information.md`.

Until retention is defined, nothing is purged. Storage grows without bound. That
is the safe failure mode, but it is a cost the client should be aware of.

---

## 7. Security controls

| Control | Status |
|---|---|
| Encryption at rest | Provided by Supabase Storage |
| Encryption in transit | HTTPS/TLS enforced |
| Signed URLs | 10-minute default TTL; shorter for `kyc` |
| Access logging | `audit.document_access_logs` — view, download, print, share |
| MIME allow-list | Per bucket, enforced at bucket level |
| Size limits | Per bucket |
| Virus scanning | **Not implemented** — Phase 15 asks for it; Supabase does not provide it. Requires an Edge Function calling an external scanner. Phase 05 task |
| Watermarking | **Not implemented** — Phase 15 lists it as optional |
| Print restriction | **Not enforceable** — once a signed URL is issued the file can be saved. Recorded honestly rather than claimed |

The last row matters: Phase 15 lists "Print restrictions" as a security control.
It cannot be enforced technically for a downloadable PDF. What *is* enforceable
is the access log — you can prove who obtained the file, not prevent what they
do with it afterwards.

---

## 8. Capacity planning

Rough sizing for the volumes implied by the documentation:

| Assumption | Value |
|---|---|
| Applications per month | 1,000 |
| Documents per application | ~25 |
| Average document size | 1.5 MB |
| Monthly growth | ~37 GB |
| Annual growth | ~450 GB |
| With versioning overhead (~1.3×) | **~585 GB/year** |

Implications:

- Storage cost is a **recurring line item**, not a one-off.
- Without a retention policy this compounds indefinitely (see §6).
- Property photos (12 mandatory angles per technical review) are the largest
  single contributor; client-side compression before upload is worth doing.

---

## 9. Outstanding work for Phase 05

1. Define retention periods with the client (**MB-08**) and build the purge job.
2. Implement the signed-URL Edge Functions for upload and download, including
   the mandatory pre-issue audit write.
3. Add virus scanning to the upload path.
4. Decide whether column-level masking is done by database views or in the API
   (see `19-rls-strategy.md` §8.1).
5. Client-side image compression for property photographs.
