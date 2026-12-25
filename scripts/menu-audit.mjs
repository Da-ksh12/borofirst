/**
 * Menu relevance audit — for EVERY role, which sidebar items would that person see?
 *
 * Uses the real navigation registry (src/permissions/navigation.ts) and the real
 * role → permission mapping from a migrated database, so it audits what the app
 * would actually render, not a hand-written list. No login, no network.
 *
 *   node scripts/menu-audit.mjs                 # prints the report
 *   node scripts/menu-audit.mjs --write         # also writes docs/ui-redesign/MENU-AUDIT.md
 *
 * Needs the local Postgres (database/dev-apply.sh bf_dev) and Node >= 22.18
 * (runs the .ts registry directly via type stripping).
 *
 * RULE being checked (approved): a menu item may only appear to people it
 * belongs to. Personal-portal pages — customer and partner-applicant pages, and
 * the partner's own portal — must never be offered to staff.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const PSQL = process.env.PSQL ?? "F:/tooling/pg/x/pgsql/bin/psql.exe";
const DB = process.env.AUDIT_DB ?? "bf_dev";

const sql = `
select r.code || '|' || r.scope_level || '|' ||
       coalesce((select string_agg(p.code, ',' order by p.code)
                   from role_permissions rp join permissions p on p.id = rp.permission_id
                  where rp.role_id = r.id), '')
  from roles r where r.deleted_at is null and r.is_active order by r.code;`;
const raw = execFileSync(PSQL, ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres", "-d", DB, "-tAc", sql], {
  env: { ...process.env, PGPASSWORD: "borofirst" },
  encoding: "utf8",
});
const roles = raw.trim().split(/\r?\n/).filter(Boolean).map((line) => {
  const [code, scope, perms] = line.split("|");
  return { code, scope, perms: perms ? perms.split(",") : [] };
});

const { NAV_REGISTRY, buildNavigation } = await import("../src/permissions/navigation.ts");

// Entries that belong to ONE kind of person. Anyone else seeing them is a defect.
const PERSONAL = {
  "onboarding-customer": ["customer"],
  "my-applications": ["customer"],
  "customer-documents": ["customer"],
  "customer-kyc": ["customer"],
  "customer-support": ["customer"],
  "onboarding-partner": ["partner"],
  "partner-hub": ["partner"],
  "partner-commissions": ["partner"],
  "partner-payouts": ["partner"],
  "my-partner-application": ["partner_applicant"],
};
const idByPath = new Map(NAV_REGISTRY.map((e) => [e.path, e.id]));

const ctxFor = (r) => ({
  authenticated: true,
  user: { id: "audit", full_name: r.code, email: null, phone: null, avatar_path: null, status: "active", principal_type: "employee", mfa_enabled: false, must_change_password: false, last_login_at: null },
  employee: null, partnerId: null, customerId: null,
  roles: [{ code: r.code, name: r.code, scope_level: r.scope }],
  permissions: new Set(r.perms),
  scopeLevel: r.scope,
});

let defects = 0;
const rows = [];
for (const r of roles) {
  const nav = buildNavigation(ctxFor(r));
  const items = nav.flatMap((s) => s.items.map((i) => ({ ...i, id: idByPath.get(i.path) ?? i.id })));
  const wrong = items.filter((i) => PERSONAL[i.id] && !PERSONAL[i.id].includes(r.code));
  defects += wrong.length;
  rows.push({ role: r.code, sections: nav.map((s) => s.title), count: items.length, wrong });
}

const bad = rows.filter((r) => r.wrong.length);
const empty = rows.filter((r) => r.count <= 3);
const out = [];
out.push(`# Menu relevance audit`);
out.push(``);
out.push(`Roles audited: **${rows.length}** · personal-portal items shown to the wrong role: **${defects}** across **${bad.length}** role(s).`);
out.push(``);
if (bad.length) {
  out.push(`## Defects`);
  out.push(`| Role | Sees (but should not) |`);
  out.push(`|---|---|`);
  for (const r of bad) out.push(`| \`${r.role}\` | ${r.wrong.map((w) => w.label).join(", ")} |`);
  out.push(``);
}
out.push(`## Roles with a very small menu (3 items or fewer)`);
out.push(empty.length ? empty.map((r) => `- \`${r.role}\` — ${r.count} item(s)`).join("\n") : "_none_");
out.push(``);
out.push(`## Every role`);
out.push(`| Role | Items | Sections |`);
out.push(`|---|---:|---|`);
for (const r of rows) out.push(`| \`${r.role}\` | ${r.count} | ${r.sections.join(" · ")} |`);
const text = out.join("\n") + "\n";
console.log(text.split("\n").slice(0, 28).join("\n"));
if (process.argv.includes("--write")) {
  writeFileSync(new URL("../docs/ui-redesign/MENU-AUDIT.md", import.meta.url), text);
  console.log("\nwritten: docs/ui-redesign/MENU-AUDIT.md");
}
process.exitCode = defects ? 1 : 0;
