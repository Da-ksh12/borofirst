/**
 * Lists that show an owner or a person ("Owner", "Handled by", "Employee") embed the employee as
 * `employee_code + users(full_name)`. A viewer is only allowed to open the user records of people in their own
 * reporting line, so for anyone else the name came back empty and the screen showed the employee CODE instead.
 *
 * After a list is loaded this fills in the missing names from employee_labels() (0100), which hands out only
 * name, designation and branch. If that function is not installed the code simply stays, as before.
 */
import { requireSupabase } from "@/supabase/client.ts";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const hasName = (o: Obj) => {
  const u = Array.isArray(o.users) ? o.users[0] : o.users;
  return !!u?.full_name;
};

export async function fillEmployeeNames(rows: Obj[]): Promise<void> {
  const need = new Map<string, Obj[]>();
  const visit = (o: unknown, depth: number) => {
    if (!o || typeof o !== "object" || depth > 4) return;
    if (Array.isArray(o)) { for (const x of o) visit(x, depth + 1); return; }
    const r = o as Obj;
    if (typeof r.employee_code === "string" && typeof r.id === "string" && !hasName(r)) need.set(r.id, [...(need.get(r.id) ?? []), r]);
    for (const v of Object.values(r)) if (v && typeof v === "object") visit(v, depth + 1);
  };
  for (const r of rows) visit(r, 0);
  const ids = [...need.keys()];
  if (!ids.length) return;
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await (requireSupabase() as any).rpc("employee_labels", { p_ids: ids.slice(i, i + 200) }); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (error) return;
      for (const l of (data ?? []) as Array<{ employee_id: string; full_name: string }>) {
        for (const o of need.get(l.employee_id) ?? []) o.users = { full_name: l.full_name };
      }
    }
  } catch { /* keep the codes */ }
}
