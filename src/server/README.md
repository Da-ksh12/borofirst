# Server-only code — `src/server/`

**Purpose:** Code that must never reach the browser bundle.

Service-role operations and Edge Function helpers. Anything importing a service-role key belongs here or in `supabase/functions/`, never in `src/`.

---
_Created in Phase 03 (technical foundation). Directory is intentionally empty of implementation — see `docs/PHASE_03_MIGRATION_REPORT.md`._
