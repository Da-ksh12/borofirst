/**
 * QA harness — drives the REAL built app (dist/) in Chromium against a REAL local
 * PostgREST + the migrated Postgres schema (RLS, triggers, constraints, RPCs).
 *
 * What is real:   every table/RPC call the UI makes is executed by PostgREST as
 *                 the signed-in user's role, so permission, constraint and
 *                 trigger failures are exactly what production would return.
 * What is faked:  Auth (we mint HS256 JWTs for seeded users and inject a session),
 *                 Storage (uploads are refused) and Realtime (websocket ignored).
 *
 * Setup (see database/tests/qa_prepare.sql):
 *   bf_qa database  = migrated schema + seeds + auth identities
 *   postgrest       = postgrest.exe with jwt-secret below, port 3100
 *
 * LOCAL ONLY. Nothing here can reach the live database: the app's Supabase URL is
 * baked into dist, and every request to it is rewritten to 127.0.0.1.
 */
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

export const PSQL = process.env.PSQL ?? "F:/tooling/pg/x/pgsql/bin/psql.exe";
export const QA_DB = process.env.QA_DB ?? "bf_qa";
export const PGRST = process.env.PGRST ?? "http://127.0.0.1:3100";
const SECRET = "qa-only-secret-qa-only-secret-qa-only-secret-0123456789";
const DIST = path.resolve(process.env.DIST ?? "f:/borofirst/dist");
export const SHOTS = "F:/borofirst-scratchpad/screenshots/";

export function sql(q, db = QA_DB) {
  return execFileSync(PSQL, ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres", "-d", db, "-tAF", "\t", "-c", q], {
    env: { ...process.env, PGPASSWORD: "borofirst" }, encoding: "utf8",
  }).trim();
}

const b64u = (b) => Buffer.from(b).toString("base64url");
export function jwtFor(authUserId, ttl = 36000) {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify({ sub: authUserId, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + ttl }));
  const s = crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}

export function userByEmail(email) {
  const row = sql(`select auth_user_id, id, full_name from users where email='${email}'`);
  if (!row) throw new Error("no such QA user " + email);
  const [auth, id, name] = row.split("\t");
  return { email, authId: auth, userId: id, name };
}

// ── static file server for dist/ ────────────────────────────────────────────
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2" };
let server;
export function startServer(port = 4180) {
  server = http.createServer((q, r) => {
    let p = path.join(DIST, decodeURIComponent(q.url.split("?")[0]));
    if (!p.startsWith(DIST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(DIST, "index.html");
    r.setHeader("content-type", mime[path.extname(p)] || "application/octet-stream");
    fs.createReadStream(p).pipe(r);
  }).listen(port);
  return `http://localhost:${port}`;
}
export const stopServer = () => server?.close();

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range, content-type" };

export async function launch() {
  return chromium.launch();
}

/**
 * Open a page signed in as `email`. Returns helpers plus a live `log` of problems:
 *   log.http   — every PostgREST call that returned >= 400
 *   log.errors — uncaught page errors and console errors
 *   log.toasts — text of every toast that appeared
 */
export async function openAs(browser, email, { width = 1440, height = 900, base } = {}) {
  const u = userByEmail(email);
  const token = jwtFor(u.authId);
  const nowS = Math.floor(Date.now() / 1000);
  const session = {
    access_token: token, token_type: "bearer", expires_in: 36000, expires_at: nowS + 36000, refresh_token: "qa",
    user: { id: u.authId, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript((s) => {
    try { localStorage.setItem("borofirst.auth", JSON.stringify(s)); localStorage.setItem("theme", "light"); } catch {}
  }, session);

  const log = { http: [], errors: [], toasts: [], requests: [] };

  await ctx.route("**/auth/v1/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = route.request().url();
    if (url.includes("/logout")) return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(url.includes("/user") ? session.user : session) });
  });
  await ctx.route("**/storage/v1/**", (route) => route.fulfill({ status: 404, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ message: "storage is disabled in the QA harness" }) }));
  await ctx.route("**/functions/v1/**", (route) => route.fulfill({ status: 503, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ error: { message: "edge functions are not available in the QA harness" } }) }));
  await ctx.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    const target = PGRST + url.pathname.replace(/^.*\/rest\/v1/, "") + url.search;
    const headers = {};
    for (const [k, v] of Object.entries(req.headers())) if (!["host", "origin", "referer", "content-length", "accept-encoding", "connection"].includes(k)) headers[k] = v;
    const body = req.postDataBuffer();
    let res;
    try {
      res = await fetch(target, { method: req.method(), headers, body: body && req.method() !== "GET" && req.method() !== "HEAD" ? body : undefined });
    } catch (e) {
      return route.fulfill({ status: 502, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ message: "PostgREST unreachable: " + e.message }) });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const out = { ...CORS };
    res.headers.forEach((v, k) => { if (!["content-encoding", "transfer-encoding", "content-length", "connection"].includes(k)) out[k] = v; });
    const entry = { method: req.method(), path: url.pathname.replace(/^.*\/rest\/v1\//, ""), query: url.search.slice(0, 200), status: res.status, reqBody: body ? body.toString("utf8").slice(0, 600) : null };
    log.requests.push(entry);
    if (res.status >= 300) log.http.push({ ...entry, resBody: buf.toString("utf8").slice(0, 400) });
    return route.fulfill({ status: res.status, headers: out, body: buf });
  });

  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => log.errors.push("PAGEERROR " + e.message));
  pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|realtime|net::ERR/i.test(m.text())) log.errors.push("CONSOLE " + m.text().slice(0, 200)); });
  await pg.exposeFunction("__qaToast", (t) => log.toasts.push(t));
  await pg.addInitScript(() => {
    const seen = new Set();
    const start = () => new MutationObserver(() => {
      document.querySelectorAll("[data-sonner-toast]").forEach((el) => {
        const t = el.innerText.replace(/\s+/g, " ").trim();
        if (t && !seen.has(t + el.getAttribute("data-type"))) { seen.add(t + el.getAttribute("data-type")); window.__qaToast((el.getAttribute("data-type") || "") + ": " + t); }
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
    if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start);
  });

  const baseUrl = base ?? "http://localhost:4180";
  const go = async (p, wait = 1500) => {
    await pg.goto(baseUrl + p, { waitUntil: "load" });
    await pg.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    // On a loaded machine the sign-in context can take longer than networkidle: wait
    // until the permission check and busy skeletons are gone, not just a fixed delay.
    await pg.waitForFunction(
      () => !/Checking permissions/.test(document.body.innerText) && !document.querySelector("[aria-busy='true']"),
      null, { timeout: 25000 },
    ).catch(() => {});
    await pg.waitForTimeout(wait);
  };
  return { ctx, pg, log, go, user: u, baseUrl };
}

export function problems(log, since = { http: 0, errors: 0 }) {
  return {
    http: log.http.slice(since.http),
    errors: log.errors.slice(since.errors),
  };
}
export const mark = (log) => ({ http: log.http.length, errors: log.errors.length, toasts: log.toasts.length, requests: log.requests.length });

/** Text of the page's main content (first n chars), whitespace collapsed. */
export async function mainText(pg, n = 160) {
  return (await pg.evaluate(() => (document.querySelector("main")?.innerText ?? document.body.innerText).replace(/\s+/g, " ").trim())).slice(0, n);
}
