# 53 — Property & Document Master Data

**Phase 09 · Steps 4, 5**
Migration: `database/migrations/0038_property_and_document_masters.sql`

Every row below appears verbatim in a source document. Nothing here is invented.

---

## 1. Property types (20)

Source: *Phase 8 "Property Types Covered"* + *Phase 9 "Property Categories"*.

| Category | Types |
|---|---|
| Residential | Flat / Apartment, Independent House, Villa, Residential Plot, Row House, Builder Floor, Penthouse, Studio |
| Commercial | Shop, Office, Showroom, Commercial Plot, Warehouse, Complex Unit |
| Industrial | Industrial Land, Factory Building, Godown |
| Agricultural | Agricultural Land, Farm House |
| Institutional | Institutional Property |

`requires_legal_review` and `requires_technical_review` follow the documented
rule that every **secured** property passes both departments. Agricultural land
is flagged, per Phase 9, as *"subject to lender policy"* — which cannot be
resolved until MB-12 (no lender exists) is closed.

---

## 2. Document categories (10) and types (73)

Source: *Phase 15 DMS §Document Categories*.

| Category | Examples |
|---|---|
| KYC | PAN, Aadhaar, Passport, Voter ID, Driving Licence |
| Income | Salary slips, Form 16, ITR, bank statements, GST returns |
| Property | Sale deed, chain documents, mutation, EC, approved plan, OC, CC, khata, layout plan, society/builder NOC, property tax |
| Business | Registration, GST, MOA/AOA, partnership deed |
| Banking | Statements, cheques, ECS mandate |
| Legal | Legal opinion, title search report, advocate certificate |
| Technical | Valuation report, inspection photographs, site plan |
| Lender | Sanction letter, agreement, disbursement request |
| Internal | Credit note, deviation approval, query response |
| Other | Miscellaneous |

`classification` follows *Phase 19 §3*: identity documents are `restricted`,
everything else defaults to `confidential`.

---

## 3. Property document checklist (12)

Source: *Phase 8 "Property Document Checklist"*. Scoped to
`applies_to = 'property'` so the requirement attaches to the collateral, not the
applicant.

| Document | Mandatory |
|---|---|
| Sale deed | ✅ |
| Chain documents | ✅ |
| Mutation | ✅ |
| Property tax receipt | ✅ |
| Approved building plan | ✅ |
| Encumbrance certificate | ✅ |
| Occupancy certificate | — completed buildings |
| Completion certificate | — completed buildings |
| Society NOC | — apartments / society properties |
| Builder NOC | — under-construction |
| Khata | — where applicable |
| Layout plan | — plots |

`detect_missing_documents()` (doc 50) turns unmet mandatory lines into
deficiencies.

---

## 4. Panel coordinator roles (2)

Source: *Phase 8 and Phase 9 organisation charts*, both of which name a
coordinator between the officer and the external panel member. Phase 05 seeded
the manager and officer roles but not these.

| Role | Permissions |
|---|---|
| `panel_advocate_coordinator` | `dashboard.view`, `legal.view`, `legal.edit`, `properties.view`, `applications.view`, `documents.view`, `documents.create`, `reports.view` |
| `panel_valuer_coordinator` | as above, with `technical.*` in place of `legal.*` |

Both are department-scoped and hold **no approval authority** — coordinating
panel work is not deciding on it.

---

## 5. Panel vendors

`panel_vendors` (Phase 04, `0010`) holds advocates, valuers and agencies with
registration number, coverage (state / city), empanelment dates, and
performance fields maintained by a scheduled job (`avg_tat_days`,
`reports_submitted`, `quality_score`).

**No panel member is named in any source document**, so none is seeded. The
test suite creates its own. This is the same discipline as MB-12: seeding
invented advocates would put fictional professionals into production where they
would look authoritative in every assignment screen.

---

## 6. What is deliberately absent

| Not seeded | Why |
|---|---|
| Lenders | MB-12 — no lender named in any of 29 documents |
| Credit approval matrix | MB-02 — two source documents contradict each other |
| Panel members | Not named anywhere |
| Geography (states / districts / cities) | Administrator-maintained reference data (`0003`); the test suite seeds the one state it needs |

In every case the alternative was to invent data that would look authoritative
in production. `request_approval()` and `eligible_lenders_for()` fail loudly
instead — see the Phase 08 report §5.
