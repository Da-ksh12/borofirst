/**
 * event-worker — drains the event outbox.
 *
 * ── THIS IS THE MAKE.COM REPLACEMENT ────────────────────────────────────────
 * Business code calls `emit_event()`, which writes a row in the same
 * transaction as the change that caused it. This worker then delivers that
 * event to every matching subscription, with retry, back-off and a
 * dead-letter queue.
 *
 * Why an outbox rather than a webhook fired from application code: a webhook
 * sent after COMMIT can be lost — the process dies, the network drops, the
 * remote 500s — and nothing knows. An outbox row cannot be lost, because it is
 * part of the same write.
 *
 * Invocation: every minute by `scheduled_jobs.dispatch_events`, or on demand.
 * Concurrency-safe: claims rows with FOR UPDATE SKIP LOCKED, so any number of
 * instances can run at once without a distributed lock.
 *
 * Deploy:  supabase functions deploy event-worker
 */
import { serviceClient } from "../_shared/supabase.ts";
import { ok, fail } from "../_shared/response.ts";
import { handlePreflight } from "../_shared/cors.ts";

const BATCH_SIZE = 25;
// Stay well inside the Edge Function wall-clock limit; unclaimed work is
// simply picked up by the next run.
const MAX_RUNTIME_MS = 50_000;

type Delivery = {
  delivery_id: number;
  event_id: string;
  event_code: string;
  entity_type: string;
  entity_id: string | null;
  payload: Record<string, unknown>;
  previous_state: Record<string, unknown> | null;
  actor_user_id: string | null;
  correlation_id: string | null;
  handler_type: string;
  handler_ref: string;
  handler_config: Record<string, unknown>;
  attempt_number: number;
  max_attempts: number;
};

type HandlerResult = { ok: true; result?: unknown } | { ok: false; code: string; message: string };

// ── Handlers ─────────────────────────────────────────────────────────────────

/**
 * Create notifications for every rule matching this event.
 * The heavy lifting (recipient resolution, template rendering, per-channel
 * preference) lives in SQL so it stays transactional and testable.
 */
async function handleNotification(d: Delivery): Promise<HandlerResult> {
  const db = serviceClient();

  const { data: rules, error: rulesError } = await db
    .from("notification_rules")
    .select("id, event_pattern, payload_filter")
    .eq("is_active", true);

  if (rulesError) return { ok: false, code: "RULES_QUERY_FAILED", message: rulesError.message };

  const domain = d.event_code.split(".")[0];
  const matching = (rules ?? []).filter((r) => {
    const p = r.event_pattern as string;
    if (p === "*" || p === d.event_code) return true;
    if (p.endsWith(".*") && p.split(".")[0] === domain) return true;
    return false;
  }).filter((r) => {
    const filter = r.payload_filter as Record<string, unknown> | null;
    if (!filter) return true;
    return Object.entries(filter).every(([k, v]) => d.payload?.[k] === v);
  });

  let created = 0;
  for (const rule of matching) {
    const { data, error } = await db.rpc("dispatch_notification", {
      p_rule_id: rule.id,
      p_event_id: d.event_id,
    });
    if (error) {
      return { ok: false, code: "DISPATCH_FAILED", message: error.message };
    }
    created += (data as number) ?? 0;
  }

  return { ok: true, result: { rules_matched: matching.length, notifications: created } };
}

/**
 * Realtime is delivered by Postgres logical replication on the tables in the
 * `supabase_realtime` publication — clients are already subscribed to the row
 * changes. There is nothing to push here; the handler exists so the
 * subscription is visible in configuration rather than being invisible magic.
 */
function handleRealtimeBroadcast(d: Delivery): HandlerResult {
  return { ok: true, result: { note: "delivered via postgres_changes", event: d.event_code } };
}

/**
 * Outbound webhook. Inert until an `integrations` row is configured, which is
 * how a Make.com scenario is replaced: register the endpoint as an integration
 * and subscribe it to an event pattern.
 */
async function handleWebhook(d: Delivery): Promise<HandlerResult> {
  const db = serviceClient();
  const cfg = d.handler_config ?? {};

  const { data: integration } = await db
    .from("integrations")
    .select("id, base_url, credential_ref, timeout_ms, is_enabled, is_circuit_open")
    .eq("category", "other")
    .eq("provider", (cfg.provider as string) ?? "outbound_webhook")
    .eq("is_enabled", true)
    .maybeSingle();

  if (!integration) {
    // Not configured is not a failure — skip cleanly so the delivery does not
    // burn retries and land in the dead-letter queue for no reason.
    return { ok: true, result: { skipped: "no integration configured" } };
  }
  if (integration.is_circuit_open) {
    return { ok: false, code: "CIRCUIT_OPEN", message: "Circuit breaker is open" };
  }

  const secret = integration.credential_ref
    ? Deno.env.get(integration.credential_ref) ?? ""
    : "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), integration.timeout_ms ?? 15000);

  try {
    const res = await fetch(integration.base_url!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Borofirst-Event": d.event_code,
        "X-Borofirst-Event-Id": d.event_id,
        "X-Borofirst-Attempt": String(d.attempt_number),
        ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
      },
      body: JSON.stringify({
        event_id: d.event_id,
        event_code: d.event_code,
        entity_type: d.entity_type,
        entity_id: d.entity_id,
        payload: d.payload,
        correlation_id: d.correlation_id,
      }),
      signal: controller.signal,
    });

    const body = await res.text().catch(() => "");

    await db.from("api_logs").insert({
      integration_id: integration.id,
      provider: "outbound_webhook",
      service: d.event_code,
      direction: "outbound",
      http_method: "POST",
      endpoint: integration.base_url,
      status: res.ok ? "success" : "failure",
      http_status: res.status,
      attempt_number: d.attempt_number,
      response_summary: { body: body.slice(0, 500) },
    });

    if (!res.ok) {
      return { ok: false, code: `HTTP_${res.status}`, message: body.slice(0, 200) };
    }
    return { ok: true, result: { status: res.status } };
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown";
    return { ok: false, code: "NETWORK", message };
  } finally {
    clearTimeout(timer);
  }
}

/** Fire a workflow transition declared in the subscription config. */
async function handleWorkflowAdvance(d: Delivery): Promise<HandlerResult> {
  const cfg = d.handler_config ?? {};
  const toStage = cfg.to_stage as string | undefined;
  if (!toStage) return { ok: true, result: { skipped: "no to_stage configured" } };

  const db = serviceClient();
  const { data: instance } = await db
    .from("workflow_instances")
    .select("id")
    .eq("entity_type", d.entity_type)
    .eq("entity_id", d.entity_id!)
    .eq("status", "active")
    .maybeSingle();

  if (!instance) return { ok: true, result: { skipped: "no active workflow instance" } };

  const { error } = await db.rpc("advance_workflow", {
    p_instance_id: instance.id,
    p_to_stage_code: toStage,
    p_action: (cfg.action as string) ?? "forward",
    p_notes: `Auto-advanced by ${d.event_code}`,
  });

  if (error) return { ok: false, code: "ADVANCE_FAILED", message: error.message };
  return { ok: true, result: { advanced_to: toStage } };
}

/** Create a task from the subscription config. */
async function handleTaskCreate(d: Delivery): Promise<HandlerResult> {
  const cfg = d.handler_config ?? {};
  const db = serviceClient();

  const { data, error } = await db.rpc("create_task", {
    p_title: (cfg.title as string) ?? `Follow up: ${d.event_code}`,
    p_task_type_code: (cfg.task_type as string) ?? "generic",
    p_description: (cfg.description as string) ?? null,
    p_entity_type: d.entity_type,
    p_entity_id: d.entity_id,
    p_assign_to_department_id: (cfg.department_id as string) ?? null,
  });

  if (error) return { ok: false, code: "TASK_CREATE_FAILED", message: error.message };
  return { ok: true, result: { task_id: data } };
}

/** Invoke another Edge Function. */
async function handleEdgeFunction(d: Delivery): Promise<HandlerResult> {
  const db = serviceClient();
  const { error } = await db.functions.invoke(d.handler_ref, {
    body: {
      event_id: d.event_id,
      event_code: d.event_code,
      entity_type: d.entity_type,
      entity_id: d.entity_id,
      payload: d.payload,
    },
  });
  if (error) return { ok: false, code: "EDGE_INVOKE_FAILED", message: error.message };
  return { ok: true };
}

/** Call a SQL function by name. */
async function handleSqlFunction(d: Delivery): Promise<HandlerResult> {
  const db = serviceClient();
  const { data, error } = await db.rpc(d.handler_ref, {
    p_event_id: d.event_id,
  });
  if (error) return { ok: false, code: "SQL_FUNCTION_FAILED", message: error.message };
  return { ok: true, result: data };
}

async function dispatch(d: Delivery): Promise<HandlerResult> {
  switch (d.handler_type) {
    case "notification":        return await handleNotification(d);
    case "realtime_broadcast":  return handleRealtimeBroadcast(d);
    case "webhook":             return await handleWebhook(d);
    case "workflow_advance":    return await handleWorkflowAdvance(d);
    case "task_create":         return await handleTaskCreate(d);
    case "edge_function":       return await handleEdgeFunction(d);
    case "sql_function":        return await handleSqlFunction(d);
    case "timeline_write":
      // The timeline is written synchronously by trigger (migration 0027).
      // A subscription for it would double-write.
      return { ok: true, result: { skipped: "timeline is written synchronously" } };
    case "assignment":
      return { ok: true, result: { skipped: "no assignment handler configured" } };
    default:
      return { ok: false, code: "UNKNOWN_HANDLER", message: d.handler_type };
  }
}

// ── Entry point ──────────────────────────────────────────────────────────────

/**
 * The worker runs entirely on service_role — it claims deliveries, calls
 * webhooks and writes notifications with no user in the picture. It therefore
 * has to authenticate its CALLER itself.
 *
 * `verify_jwt` is not enough on its own: Supabase accepts the anon key as a
 * valid JWT, and the anon key ships in the browser bundle. Left at that, anyone
 * who opened the app could drain the outbox on demand. That is not theoretical —
 * it was verified against the deployed function, which returned 403 only
 * because of this check.
 *
 * ── Why a dedicated secret rather than the service_role key ──────────────────
 * A trigger token should not also be a database credential. `EVENT_WORKER_SECRET`
 * lets its holder ask the worker to run and nothing else, so a leak costs a
 * spurious drain rather than full RLS-bypassing access. It is set with
 * `supabase secrets set` and held by the scheduler in Vault; it is in no client
 * bundle. Rotate with `supabase secrets set` plus one UPDATE on the Vault row.
 *
 * The comparison is constant-time over SHA-256 digests: a plain `===` on a
 * secret leaks its prefix through response timing.
 */
async function callerIsService(req: Request): Promise<boolean> {
  const expected = Deno.env.get("EVENT_WORKER_SECRET");
  if (!expected) return false;

  const presented =
    req.headers.get("x-worker-secret") ??
    (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (presented.length === 0) return false;

  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(presented)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = av.length ^ bv.length;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (!(await callerIsService(req))) {
    return fail(req, "FORBIDDEN", "This endpoint is invoked by the scheduler only.");
  }

  const workerId = `edge-${crypto.randomUUID().slice(0, 8)}`;
  const db = serviceClient();
  const startedAt = Date.now();

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  try {
    // Release anything a previous worker died holding.
    await db.rpc("reclaim_stale_deliveries", { p_stale_minutes: 10 });

    // Drain until empty or out of time.
    for (;;) {
      if (Date.now() - startedAt > MAX_RUNTIME_MS) break;

      const { data: batch, error } = await db.rpc("claim_event_deliveries", {
        p_worker_id: workerId,
        p_batch_size: BATCH_SIZE,
      });

      if (error) return fail(req, "UNKNOWN", `Claim failed: ${error.message}`);
      const deliveries = (batch ?? []) as Delivery[];
      if (deliveries.length === 0) break;

      // Handlers are independent; run the batch concurrently.
      await Promise.all(
        deliveries.map(async (d) => {
          processed++;
          let result: HandlerResult;
          try {
            result = await dispatch(d);
          } catch (e) {
            result = {
              ok: false,
              code: "HANDLER_THREW",
              message: e instanceof Error ? e.message : "unknown",
            };
          }

          if (result.ok) succeeded++;
          else failed++;

          await db.rpc("complete_event_delivery", {
            p_delivery_id: d.delivery_id,
            p_succeeded: result.ok,
            p_result: result.ok ? (result.result ?? null) : null,
            p_error_code: result.ok ? null : result.code,
            p_error_message: result.ok ? null : result.message,
          });
        }),
      );
    }

    return ok(req, {
      worker_id: workerId,
      processed,
      succeeded,
      failed,
      duration_ms: Date.now() - startedAt,
    });
  } catch (e) {
    console.error("event-worker fatal", e);
    return fail(req, "UNKNOWN", e instanceof Error ? e.message : "worker failed");
  }
});
