-- 0082 — two permission-checked functions were declared STABLE but log refusals.
--
-- get_active_revenue_share_matrix() and compute_target_achievement() call
-- log_authorization_denial() (an INSERT) before raising PERMISSION_DENIED. Called
-- through PostgREST a STABLE function runs in a READ ONLY transaction, so for a
-- caller without permission the INSERT itself failed with
--   25006 "cannot execute INSERT in a read-only transaction"
-- and the refusal was neither logged nor reported properly. VOLATILE lets the
-- denial be recorded and the intended PERMISSION_DENIED error come back.
-- No behaviour change for callers who are allowed.
alter function get_active_revenue_share_matrix() volatile;
alter function compute_target_achievement(uuid) volatile;
