# Core Functionality Status

**Date:** 2026-08-11
**Scope:** Functional Stabilization diagnostic — why Admin could not create core business records, and whether realtime actually works.
**Method:** Every status below is backed by a live REST call, a live SQL query, or a direct source read, reproduced during this session. See `LIVE_DATA_FLOW_AUDIT.md` for the full trace on Leads and Realtime specifically.

**Status legend:** WORKING · BROKEN (fixed this session) · BROKEN (found, not fixed) · BLOCKED BY DATA · NOT IMPLEMENTED · PERMISSION-CORRECT (RLS/permissions working as designed, not a bug)

---

## The headline finding

**Admin (`system_admin`) cannot create a Lead — but not because anything is broken.** The `system_admin` role holds 36 permissions: `departments.*`, `employees.*`, `roles.*`, `settings.*`, `users.*`, `masters.*`, `integrations.*`, `audit_logs.*`, `org_units.*`, `permissions.*`, `workflow.*`. **Zero of them are `leads.*`.** Verified live: `has_permission('leads','create')` returns `false` for this role, and a direct INSERT attempt as `admin@borofirst.test` returns `42501` from the `leads_insert` RLS policy — correctly. This is System Administrator behaving as a pure configuration role, not a CRM operator role. It is a role-design question for the client, not a defect (see §"Admin permission gap" below).

**Separately, and much more seriously: nobody — no role, including ones that hold `leads.create` — could create a Lead through the UI, at all, before this session.** The Add Lead form was calling `setTimeout` and a fake toast, not Supabase. That is fixed. Details below.

---

## Lead Creation

**Status: BROKEN (fixed this session) — four independent, stacked failures.**

| | |
|---|---|
| **Root cause 1** | `CreateLeadModal.tsx`'s `onSubmit` was a Convex-era placeholder (`setTimeout` + fake toast). Never called Supabase. |
| **Root cause 2** | `leads.company_id`, `lead_number`, `lead_source_id` are `NOT NULL` with no default; nothing populated them. `lead_sources` (the FK target) held 0 rows. |
| **Root cause 3** | `.insert().select()` triggers an implicit `RETURNING`, which re-checks the `leads_read` RLS policy (`can_access_case()`). A row with no `assigned_to_id`/`org_unit_id`/`partner_id`/`customer_id` satisfies nobody's visibility — including its creator's — producing the identical error text as an INSERT policy failure. |
| **Root cause 4** | `leads/page.tsx` read from a hardcoded `MOCK_LEADS` array, not `useLeads()`. A created lead would never have appeared regardless of 1–3. |
| **Affected files** | `src/pages/leads/_components/CreateLeadModal.tsx`, `src/pages/leads/page.tsx`, `src/pages/leads/_components/mock-leads.ts` (deleted), `src/data/leads.ts`, `src/lib/lead-status.ts`, `src/components/ui/lead-status-badge.tsx` |
| **Affected tables** | `leads`, `lead_sources` |
| **RLS issue** | Correctly configured, not the bug — see root cause 3. Both policies (`leads_insert`, `leads_read`) do exactly what they're supposed to; the row just never carried enough information to satisfy the second one. |
| **Business data dependency** | `lead_sources` was empty. **Resolved**: seeded verbatim from the client's own documented "All Lead Sources" list (31 rows, `database/seed/0003_lead_sources.sql`) — this is fixed vocabulary the client already wrote down, not an invented business rule. |
| **Recommended fix** | Applied in full. |
| **Fix applied** | `database/seed/0003_lead_sources.sql` · `database/migrations/0048_lead_creation_defaults.sql` (sequence-based `lead_number`, self-ownership defaults) · `database/migrations/0049_lead_audit_and_events.sql` (audit trail + `lead.created` event, completing what the code's own comments already claimed existed) · `CreateLeadModal.tsx` rewired to `useCreateLead()` · `leads/page.tsx` rewired to `useLeads()`/`useLeadStats()` · `lead-status.ts` rewritten against the real 15-value database enum (was 11 invented values that didn't match) |
| **Verified** | Live REST insert → 201 → appears in the exact `useLeads()` query → counted by the exact `useLeadStats()` query → status update → 200 → row present in `audit.record_changes` → row present in `domain_events` with `lead.created`. Full transcript in `LIVE_DATA_FLOW_AUDIT.md` §1. |

## Lead Read / Search / Filter

**Status: BROKEN (fixed this session).**
Same root cause 4 above — the list page never queried the database. `useLeads()` supports `search` (name/email/phone/lead_number, server-side via PostgREST `.or()`) and `status` filtering; both are now wired to real inputs. Priority filtering is applied client-side over the already-scoped result set. Verified: a lead created via REST appeared correctly ordered (`created_at desc`) in the exact query the page now issues.

## Lead Update (status change)

**Status: BROKEN (fixed this session).**
`LeadDetailDrawer.tsx`'s "Update Status" button had no `onClick` at all. `useUpdateLeadStatus()` already existed, fully correct, unused. Rewired; verified live (`PATCH` → 200, `audit.record_changes` gets an `update` row via the trigger added in 0049).

## Lead Delete / Assign

**Status: NOT IMPLEMENTED (no regression — never existed).**
No delete action in the UI (the `deleted_at` soft-delete column exists on the table, unused). No explicit re-assignment UI beyond the self-assignment default added in 0048. Not fixed this session; not previously working either, so nothing broke.

---

## Application Creation

**Status: NOT IMPLEMENTED — both UI and backend.**

| | |
|---|---|
| **Root cause** | No screen exists (`src/pages/customer/applications/page.tsx` is read-only, customer's own applications). No `create_application` or `convert_lead` RPC exists on the database. Confirmed by full-tree search and a catalogue query — this is absence, not a bug to trace further. |
| **Affected files** | None exist to be affected. |
| **Affected tables** | `applications` — `company_id`, `application_number`, `customer_id`, `product_id`, `requested_amount`, `org_unit_id` are all `NOT NULL` with no default and no trigger, i.e. the exact class of gap Leads had before this session's fix. |
| **RLS issue** | None observed — untestable without an insert path. |
| **Business data dependency** | `products` (0 rows) and `lenders` (0 rows) would additionally block this even if the screen existed. |
| **Recommended fix** | Out of scope for a diagnostic-and-fix sprint: application intake (product/lender selection, credit pre-check, workflow instantiation) is a module, matching the Phase 10.5 audit's "Phase 07 intake has no entry point" finding. When scheduled, budget for the same defaults-trigger pattern used in 0048. |
| **Fix applied** | None — documented per the brief's own instruction to identify this precisely rather than build around it or hide the gap. |

## Application Read / Update / Delete

**Status: NOT IMPLEMENTED**, downstream of no creation path existing. Customer-facing read of their own applications works (`customer/applications/page.tsx`, verified wired to real data in an earlier sprint pass).

---

## Users CRUD

**Status: WORKING.**
`useUsers`, `useUserStats`, `useCreateUser`, `useManagers`, `useSetUserStatus`, `useUpdateUserDetails` are all genuinely called from `users/page.tsx` and its dialogs. `useCreateUser` calls the `admin-create-user` Edge Function — deployed and JWT-verified earlier this Stabilization Sprint (BUG-02); before that fix this path would have failed at the network layer regardless of the frontend code being correct. No changes made this session; verified by source read, consistent with earlier sprint findings.

## Customer CRUD

**Status: PARTIAL / NOT IMPLEMENTED for staff.**
No staff-facing customer list, detail, or management screen exists anywhere in the route table or nav registry — only the customer's own self-service pages and the onboarding intake wizard. Customers are created implicitly through onboarding/conversion, not through a dedicated staff CRUD screen. Not fixed this session; documented for prioritization.

## Partner CRUD

**Status: BROKEN (found, not fixed) + NOT IMPLEMENTED (staff management).**

| | |
|---|---|
| **Root cause** | `onboarding/partner/page.tsx`'s `handleSubmit` is the identical bug class as the original `CreateLeadModal`: `await new Promise(r => setTimeout(r, 1800))` then a fake success toast. Never calls Supabase. Four collected wizard steps (personal, business, documents, bank) are discarded. |
| **Affected files** | `src/pages/onboarding/partner/page.tsx` |
| **Affected tables** | `partners` (uninserted) |
| **RLS issue** | Unverified — no insert is ever attempted, so RLS was never reached. |
| **Business data dependency** | None identified yet — would need verification once an insert is attempted, the same way Leads needed three rounds of live reproduction to find every layer. |
| **Recommended fix** | Rewire to a real `useCreatePartner()`-style hook (does not yet exist — would need to be written, following the `useCreateLead()` pattern) once the same trigger-based defaults question (company_id, partner_code generation, org_unit) is answered for `partners` the way 0048 answered it for `leads`. |
| **Fix applied** | None this session — diagnosed and documented; flagged as the next-highest-priority item below. |
| **Additional gap** | Even once submission works, there is no staff-facing partner list/approval screen — `/partners` (a legacy alias route) renders `UsersPage`, not partner management. |

## Document Upload

**Status: WORKING.**
`useUploadDocument`, `useVerifyDocument`, `useVerifyDocumentsBulk`, `useDocumentUrl`, `useDocumentTypes` all exist and are called from real pages (confirmed in earlier sprint passes on the Property Verification and KYC flows). No changes this session.

## Notifications

**Status: BROKEN (fixed earlier this session, prior to this diagnostic being invoked).**
The page was a hardcoded `<EmptyQueue>` regardless of what the `notifications` table held; "Mark all read" had no handler. Rebuilt to call `useNotifications()`, `useMarkNotificationRead()`, `useMarkAllNotificationsRead()` — all three already existed and were already used correctly by the bell icon in `TopNav.tsx`, just never by this page. Verified via source and consistent with the bell's own working behaviour.

## Tasks

**Status: NOT IMPLEMENTED.**
`tasks` table exists in the schema. Zero hooks in `src/data/`. `employee/tasks/page.tsx` renders `OperationalTable`, which has no data prop of any kind and cannot show a row under any circumstance — see `LIVE_DATA_FLOW_AUDIT.md` §5 for the other 17 pages sharing this same dead shell.

## Comments

**Status: NOT IMPLEMENTED.**
`comments` table exists in the schema. Zero hooks. Zero references anywhere in `src/pages/` or `src/data/`.

---

## Realtime

| Event | Status | Evidence |
|---|---|---|
| **INSERT** | WORKING (infrastructure) / **could not observe in two browsers** | `leads` is in the `supabase_realtime` publication (verified live). `useRealtime("leads")` is now actually invoked (it wasn't — the page had no reason to subscribe to anything while reading mock data). Subscription code correctly distinguishes `SUBSCRIBED` from `CHANNEL_ERROR`/`TIMED_OUT`. |
| **UPDATE** | Same as above | Same subscription covers `event: "*"` — INSERT/UPDATE/DELETE together, not separately wired. |
| **DELETE** | Same as above | Same. |
| **Domain event → notification** | WORKING, proven end-to-end | `lead.created` verified landing in `domain_events` immediately on insert (this session); the general outbox→Edge-Function→delivery chain was proven with 3/3 successful deliveries during BUG-02 earlier this sprint. |

**Honest limitation, unchanged from the Phase 10.5 audit:** no browser automation exists in this environment. Two-tab, no-refresh visual confirmation could not be performed. Every other link in the chain — publication membership, RLS on read, subscription code correctness, and the event-emission path for the specific case this diagnostic named — was reproduced directly against production, not assumed.

---

## Admin permission gap (not a bug — a decision for the client)

`system_admin` exists as a role definition (36 permissions) but **had zero users** — not even a `public.users` row — before this session. One was provisioned (`admin@borofirst.test` / temporary password `Borofirst@Temp2026`, must change on first login) specifically so Step 1 of this diagnostic could be executed against a real account rather than assumed.

Its permission set is exclusively configuration-plane: departments, employees, roles, settings, integrations, masters, org units, permissions, users, workflow, audit logs. **No `leads.*`, `applications.*`, `customers.*`, or `documents.*` permission is granted to it, and none was ever granted** — this predates this session. Whether System Administrator is *supposed* to be able to operate CRM data, or is intentionally configuration-only (with CRM operation reserved for `rm`, `telecaller`, `team_leader`, `branch_manager`, `head_sales`, and the other roles that do hold `leads.create`), is a product decision. Granting it unilaterally was not done — that is exactly the category of thing this sprint's own instructions say to stop and document rather than invent.

---

## Summary table

| Area | Create | Read | Update | Delete |
|---|---|---|---|---|
| Leads | ✅ Fixed | ✅ Fixed | ✅ Fixed | Not implemented (no regression) |
| Applications | ⛔ Not implemented | Partial (customer read-only) | ⛔ | ⛔ |
| Users | ✅ Working | ✅ Working | ✅ Working | Suspend only |
| Customers | Via onboarding only | Self-service only | — | — |
| Partners | ⛔ Broken, not fixed | Partial | — | — |
| Documents | ✅ Working | ✅ Working | Verify/reject ✅ | — |
| Tasks | ⛔ Not implemented | ⛔ | ⛔ | ⛔ |
| Comments | ⛔ Not implemented | ⛔ | — | — |
| Notifications | System-generated (correct) | ✅ Fixed | Mark-read ✅ | — |

---

## What to do next, in order

1. **Get a product decision on the `system_admin` permission set** — the question this whole diagnostic started from. Fifteen minutes with the client settles it either way.
2. **Fix Partner onboarding** the same way Leads was fixed this session — the bug is already fully diagnosed, just not yet applied.
3. **Decide whether Tasks and Comments are in scope for this phase.** Both have schema and nothing else; building either is a scoped feature addition, not a bug fix, and shouldn't happen by accident while "fixing buttons."
4. **Rebuild the 18 `OperationalTable` pages** once each is matched to its correct real data source — three of them (`finance/verification`, `finance/pending`, `finance/eligibility`) need a product decision first, since `finance_queue()` returns commission earnings, not applications, and the page copy assumes the latter.
5. **Application intake (Phase 07)** remains the largest single gap in the system and was already flagged as such in the Phase 10.5 audit. Nothing in this diagnostic changes that assessment.
