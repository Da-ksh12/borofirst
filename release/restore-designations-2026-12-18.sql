-- Puts back the 34 designations that were removed on 18 Dec 2026 (they were hidden, not erased).
-- Run in Supabase -> SQL Editor. Safe to run twice.
-- The full list with names, departments and grades is kept in backup-designations-2026-12-18.json.
update designations set deleted_at = null where deleted_at = '2026-12-18 10:36:01.881593+00';
