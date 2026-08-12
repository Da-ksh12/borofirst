# 49 — Property Technical Department

**Phase 09 · Step 3**
Migration: `database/migrations/0040_technical_department.sql`
Tests: `database/tests/property_verification_test.sql` — P5, P6, P10

---

## 1. What the department does

Technical establishes that the property **physically exists as described, is
built to an acceptable standard, and is worth what the file assumes**. It
produces a **valuation** and a risk grade (T1–T4).

Source: *Phase 9 §Technical Inspection Checklist, §Construction Quality
Assessment, §Marketability Assessment, §Property Valuation, §Photographic
Evidence*.

---

## 2. The record

`technical_reviews` (Phase 04, `0010`) — one **current** row per
(application, property), versioned, with `is_reinspection`.

| Group | Columns |
|---|---|
| Site visit | `site_visit_scheduled_at`, `site_visit_at`, `visit_latitude`, `visit_longitude`, `address_matched`, `road_access`, `access_road_width_ft`, `encroachment_observed` |
| Measurements | `measured_plot_area_sqft`, `measured_builtup_area_sqft`, `measured_carpet_area_sqft`, `construction_stage_percent` |
| Quality | `quality_foundation`, `quality_rcc`, `quality_brickwork`, `quality_roofing`, `quality_flooring`, `electrical_status`, `plumbing_status` |
| Context | `occupancy`, `neighbourhood`, `demand_rating`, `resale_potential`, `rental_potential` |
| Valuation | `circle_rate_value`, `land_value`, `construction_value`, `market_value`, `distress_value`, `forced_sale_value`, `insurance_value`, `eligible_value` |
| Opinion | `risk_grade`, `risk_observations`, `recommendation`, `conditions` |
| People | `assigned_to_id`, `panel_valuer_id` |

There is **no separate `valuations` table** — the valuation is the technical
review. A revaluation is a new version of the review.

---

## 3. The flow

```
open_technical_review      -> review v1, blocking task, SLA = 3 working days
  assign_panel_valuer      -> external valuer, notified by e-mail
  schedule_site_visit      -> customer + partner notified (in-app, e-mail, SMS)
  record_site_inspection   -> 23 findings captured on site
  add_inspection_photo x12 -> mandatory photographic evidence
  record_valuation         -> market value, LTV recomputed
decide_technical           -> approve | approve_with_conditions
                              | reject | return | hold
```

---

## 4. Approval preconditions

Phase 9 makes the site visit, the valuation and the twelve photographs
mandatory. `decide_technical` **refuses to approve** without all of them, rather
than leaving it to a checklist somebody may skip:

| Precondition | Error if missing |
|---|---|
| `site_visit_at` recorded | `WORKFLOW_BLOCKED` — "Cannot approve before the site inspection is recorded" |
| `market_value` recorded | `WORKFLOW_BLOCKED` — "Cannot approve before the valuation is recorded" |
| All 12 photographs present | `WORKFLOW_BLOCKED` — "Mandatory photographs missing: …" |
| Zero open blocking deficiencies | `WORKFLOW_BLOCKED` — "N blocking deficiency(ies) are still open" |

P5 asserts each gate individually; P10 asserts the deficiency gate and that
approval succeeds once the deficiency is resolved.

### The twelve photographs

`required_inspection_photos()` (Phase 9 §Photographic Evidence):

```
front_elevation  rear_view    left_side     right_side
interior         kitchen      bedroom       hall
staircase        terrace      road_access   neighbourhood
```

`missing_inspection_photos(review_id)` returns whichever are absent. Photos
land in `technical_review_photos` with optional GPS and capture time.

---

## 5. Valuation

`record_valuation()`:

1. Writes the value set onto the review.
2. Recomputes LTV with `compute_ltv()` (Phase 08 — reused, not reimplemented).
3. Writes `market_value` back to `applications.property_value`, so every
   downstream eligibility check uses the **assessed** value, not the declared
   one.
4. Emits `property.valuation_completed`.

P5 asserts all four.

`technical_grade_guidance()` mirrors the legal ladder (T1 → approve … T4 →
reject) and is **advisory** on the same reasoning as doc 48 §4.

---

## 6. Re-inspection

`open_technical_review(..., p_is_reinspection => true)` supersedes the current
review and creates version *n+1* with `is_reinspection = true`. The original
survives in full — P6 asserts that the earlier row still exists, is no longer
current, and that exactly one current row remains.

This matters for under-construction property, where the documented flow expects
repeat visits as construction progresses (`construction_stage_percent`).

---

## 7. Read API

| Function | Purpose |
|---|---|
| `technical_queue(scope, limit)` | `mine`, `department`, `today`, `urgent`, `pending`, `visits_due`, `approved`, `rejected` |
| `technical_dashboard(from, to)` | `pending_inspections`, `completed_visits`, `pending_valuation`, `valuation_reports`, overdue, valuer workload |
| `report_technical(from, to)` | Outcome and TAT breakdown |
| `report_inspections(from, to)` | Site-visit volumes and completeness |

---

## 8. Events

| Code | Timeline |
|---|---|
| `property.technical_review_opened` | Technical verification started |
| `property.valuer_assigned` | Panel valuer {valuer_name} assigned |
| `property.site_visit_scheduled` | Site visit scheduled for {scheduled_at} |
| `property.inspection_completed` | Site inspection completed |
| `property.valuation_completed` | Valuation completed — market value {market_value} |
| `application.technical_approved` / `_rejected` | (Phase 06 catalogue) |
| `property.technical_returned` / `_held` | Returned / on hold |

---

## 9. Open questions for the client

- **No valuation tolerance is stated anywhere.** The documents never say how far
  the assessed value may fall below the declared value before the file is
  reworked, nor what deviation between sanctioned plan and actual construction
  is acceptable. Both are captured but neither is validated. Logged as
  **MB-25**.
- **Distress / forced-sale ratios** are captured as free numerics. No policy
  ratio (typically 10–20% below market) appears in any source document.
