# 51 — Property Management, Search & Verification Queue

**Phase 09 · Steps 4, 7, 12**
Migration: `database/migrations/0042_property_management_and_config.sql`
Tests: `database/tests/property_verification_test.sql` — P1, P2, P12

---

## 1. The property master

`properties` (Phase 04, `0010`) is a **first-class record**, not a field on the
application. The same flat can secure a top-up two years later, and it must
carry its history.

`register_property()` allocates a `PROP-000001` code and captures type,
location, identification (survey / plot / khata / registration number),
measurements, age, occupancy and builder/project.

`link_property_to_application()` pledges it as `primary_collateral`,
`additional_collateral` or `subject_property` with a declared value. It is
Operations' act — it needs `applications.edit`, because pledging collateral
edits the file.

---

## 2. Duplicate detection

Runs **before** insert. The same collateral pledged twice is a fraud signal, not
a data-entry annoyance (*Phase 8/9 risk controls, "blacklisted / duplicate
property database"*).

`find_duplicate_properties()` matches on three bases:

| Basis | Confidence | Rationale |
|---|---|---|
| `registration_number` exact | `exact` | Unique in the sub-registrar's records — the same property, not a similar one |
| `survey_number` + `state_id` | `exact` | The same land |
| Address trigram > 0.6 within a pincode | `probable` | "12/A MG Road" and "12-A, M.G. Road" collide as they should |

`register_property` refuses on any match with `DUPLICATE_RECORD` unless
`p_allow_duplicate => true` is passed deliberately. The full match list travels
in the `property.registered` payload so the override is auditable.

---

## 3. Blacklisting

| Rule | Behaviour |
|---|---|
| Authority | `properties.approve` — blacklisting invalidates collateral across every file that uses it, so it is not an edit |
| Reason | Mandatory |
| Pledging | A blacklisted property cannot be linked to an application |
| Re-registration | A blacklisted match is **never** overridable, even with `p_allow_duplicate` |
| Blast radius | The `property.blacklisted` event carries `affected_open_applications` |
| Notification | Goes to `head_credit`, `head_operations` and `coo` by role |

P2 asserts all five.

> **`properties.approve` did not exist.** Phase 05 gave the `properties`
> resource only `view/create/edit/delete`. The blacklist control would have been
> reachable by `super_admin` alone, which is not a control. `approve` was added
> to the catalogue in `0022`; the `properties.*` wildcards held by `head_legal`
> and `head_technical` pick it up automatically.

---

## 4. Property 360

`property_detail(property_id)` returns one document: the property row, its type
and location, owners, every application it has secured, every legal and
technical review (all versions), and every document filed against it.

---

## 5. Search

`search_properties(query, type, city, state, pincode, stage, blacklisted,
legal_status, technical_status, limit)`

`query` matches property code, address, survey number, registration number and
project name. Results carry the current legal and technical status, their risk
grades, and the assessed market value.

---

## 6. The verification queue

`verification_queue(scope, limit)` merges Legal and Technical into **one** list,
because a coordinator works the file, not the department.

| Scope | Returns |
|---|---|
| `pending` | Everything not yet approved or rejected |
| `mine` | The caller's own reviews |
| `unassigned` | Reviews with no officer — what a coordinator distributes |
| `overdue` | Past `target_completion_at` |
| `legal` / `technical` | One department |
| `completed` | Approved or rejected |

Each row carries the review type, the file, the customer, the property code,
status, risk grade, officer, panel member, SLA, overdue flag, **open blocking
deficiency count**, and days pending. Overdue sorts first.

---

## 7. Configuration registered in `0042`

`emit_event()` raises on an unregistered code and `change_status()` raises on an
unregistered transition, so the configuration is not optional — without it the
Legal, Technical and Deficiency engines fail at runtime rather than at build
time.

| Registered | Count |
|---|---|
| Event types | 23 |
| Notification rules | 15 |
| Status transitions (`document`) | 5, for `correction_required` |
| Business error codes | 2 — `VALIDATION`, `DUPLICATE_RECORD` |
| Task types | 4 |
| Reason codes | 12 |

The migration ends with an **integrity assertion** that fails the build if any
Phase 09 event code is unregistered or any rule it added resolves to no
recipients. P14 asserts the same at runtime, **per rule** — an aggregate count
would hide eight dead rules behind one live one.

---

## 8. Open question for the client

**Reason codes for verification outcomes are inferred.** The documents describe
risk grades and outcomes but never enumerate rejection reasons. The twelve
seeded codes (`TITLE_DEFECT`, `ENCUMBRANCE`, `LITIGATION`,
`UNAPPROVED_CONSTRUCTION`, `NON_MARKETABLE`, `VALUATION_SHORTFALL`,
`BLACKLISTED_PROPERTY`, plus three query and two hold codes) are the minimum set
implied by the scrutiny checklist. Logged as **MB-23**.
