-- ═══════════════════════════════════════════════════════════════════════════
-- 20 — DESIGNATION SALARY SLAB   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • A designation now carries a monthly salary slab (minimum and maximum) instead of "grade".
-- Nothing is deleted. (Already run on the live database on 18 Dec 2026.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0099 — DESIGNATION SALARY SLAB
-- ═══════════════════════════════════════════════════════════════════════════
-- A designation is decided by its salary band, so the band now lives on the
-- designation itself: a monthly minimum and maximum, instead of the old
-- "grade" number (grade_level stays in the table, it is just no longer asked).
-- Both are optional; when both are given the maximum cannot be below the minimum.

alter table designations
  add column if not exists salary_min numeric(12,2),
  add column if not exists salary_max numeric(12,2);

alter table designations drop constraint if exists designations_salary_slab;
alter table designations add constraint designations_salary_slab check (
  (salary_min is null or salary_min >= 0)
  and (salary_max is null or salary_max >= 0)
  and (salary_min is null or salary_max is null or salary_max >= salary_min)
);

comment on column designations.salary_min is 'Lowest monthly salary (INR) for this designation''s slab.';
comment on column designations.salary_max is 'Highest monthly salary (INR) for this designation''s slab.';
