/**
 * What fits which role, so the user forms only offer choices that make sense:
 *   role → department → designation → branch → reporting manager.
 *
 * The database does not link roles to departments or designations, but the company's designations are named
 * after its roles ("Branch Sales Manager", "Relationship Manager", "Telecaller"), so the name is the link.
 * A designation whose name STARTS with the role's name also counts, so salary grades such as
 * "Relationship Manager - Grade 2" are picked up as soon as they are added.
 */
import type { ActiveRole, Department, Designation, OrgUnit } from "@/data/org.ts";

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Words in a role that say which department it sits in, for roles with no designation of the same name. */
const DEPARTMENT_HINTS: [role: RegExp, department: RegExp][] = [
  [/bank/, /bank/],
  [/credit/, /credit/],
  [/finance|account|\bcfo\b/, /finance/],
  [/\bhr\b|human/, /human/],
  [/legal/, /legal/],
  [/technical|technology/, /technical/],
  [/operation|verification/, /operation/],
  [/audit|compliance/, /compliance/],
  [/support/, /customer success/],
  [/partner|\bdsa\b/, /partner/],
  [/sales|relationship|branch|tele|regional|zonal|national|team lead|managing|\bmd\b|\bceo\b/, /sales/],
];

type RoleLike = Pick<ActiveRole, "code" | "name" | "scope_level">;
const roleText = (r: RoleLike) => `${r.code} ${r.name}`.toLowerCase().replace(/[_-]/g, " ");

export function designationsNamedLike(role: RoleLike, designations: Designation[]): Designation[] {
  const name = squash(role.name);
  return name ? designations.filter((d) => squash(d.name).startsWith(name)) : [];
}

export function departmentForRole(role: RoleLike, designations: Designation[], departments: Department[]): Department | null {
  const named = designationsNamedLike(role, designations).find((d) => d.department_id);
  if (named) return departments.find((d) => d.id === named.department_id) ?? null;
  const text = roleText(role);
  const hint = DEPARTMENT_HINTS.find(([inRole]) => inRole.test(text));
  return hint ? departments.find((d) => hint[1].test(d.name.toLowerCase())) ?? null : null;
}

/** Field roles sit in a branch; regional, zonal and head-office roles may also sit higher up. */
export function unitsForRole(role: RoleLike | null | undefined, units: OrgUnit[]): OrgUnit[] {
  if (!role) return units;
  const text = roleText(role);
  const allowed = new Set(["branch"]);
  if (/regional|\brsm\b/.test(text)) allowed.add("region");
  if (/zonal|\bzsm\b/.test(text)) allowed.add("zone");
  if (/national|\bnsm\b/.test(text) || role.scope_level === "company" || role.scope_level === "department") allowed.add("company");
  const fitting = units.filter((u) => allowed.has(u.unit_type));
  return fitting.length ? fitting : units;
}

export type ManagerChoice = { id: string; name: string; orgUnitId: string | null; unitType: string | null };

/** A reporting manager is someone in the same branch, or above it (head office, zone, region). */
export function managersForUnit<T extends ManagerChoice>(managers: T[], unitId: string | null | undefined, units: OrgUnit[]): T[] {
  if (!unitId) return managers;
  const headOffice = new Set(units.filter((u) => u.unit_type === "company" || /head office/i.test(u.name)).map((u) => u.id));
  return managers.filter((m) => m.orgUnitId === unitId || (!!m.orgUnitId && headOffice.has(m.orgUnitId)) || m.unitType === "zone" || m.unitType === "region");
}

/** "₹25,000 – ₹40,000" for a designation's monthly salary slab ("from …" / "up to …" when only one end is set). */
export function designationSlab(d: { salary_min?: number | string | null; salary_max?: number | string | null }): string {
  const inr = (n: number | string) => `₹${Number(n).toLocaleString("en-IN")}`;
  const lo = d.salary_min != null && d.salary_min !== "" ? d.salary_min : null;
  const hi = d.salary_max != null && d.salary_max !== "" ? d.salary_max : null;
  if (lo != null && hi != null) return `${inr(lo)} – ${inr(hi)}`;
  if (lo != null) return `from ${inr(lo)}`;
  if (hi != null) return `up to ${inr(hi)}`;
  return "";
}
