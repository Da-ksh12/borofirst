/**
 * Employee Master — the full employee record: personal and contact details,
 * employment, statutory identifiers, salary bank account, and reporting line.
 *
 * `/users` is the ACCOUNT screen (login, role, status). This module is the
 * PEOPLE record HR owns — Phase 11 "Employee Master": Personal Details,
 * Employment Details and Financial Details; and the sidebar PDF's
 * "Employee Management — directory, profiles, departments, designations,
 * reporting managers and employment status".
 *
 * Until now only name, phone, role, department, branch and manager could be seen
 * or changed from the app; date of birth, PAN, Aadhaar, UAN, ESIC, addresses,
 * emergency contact, employment type, probation and exit dates sat unused in the
 * database, and a salary bank account had nowhere to live (migration 0084).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type EmployeeStatus =
  | "applicant" | "offered" | "joined" | "probation" | "confirmed" | "on_notice" | "exited" | "terminated" | "absconded";

export const EMPLOYEE_STATUSES: { value: EmployeeStatus; label: string }[] = [
  { value: "joined", label: "Joined" },
  { value: "probation", label: "On probation" },
  { value: "confirmed", label: "Confirmed" },
  { value: "on_notice", label: "On notice" },
  { value: "exited", label: "Exited" },
  { value: "terminated", label: "Terminated" },
  { value: "absconded", label: "Absconded" },
];
export const statusLabel = (s: string) => EMPLOYEE_STATUSES.find((x) => x.value === s)?.label ?? s.replace(/_/g, " ");

/** Statuses that count towards today's headcount. */
export const CURRENT_STATUSES: string[] = ["joined", "probation", "confirmed", "on_notice"];
export const LEFT_STATUSES: string[] = ["exited", "terminated", "absconded"];

export const EMPLOYMENT_TYPES = [
  { value: "permanent", label: "Permanent" },
  { value: "probation", label: "Probation" },
  { value: "contract", label: "Contract" },
  { value: "intern", label: "Intern" },
  { value: "consultant", label: "Consultant" },
  { value: "part_time", label: "Part-time" },
];
export const employmentTypeLabel = (t: string | null) => EMPLOYMENT_TYPES.find((x) => x.value === t)?.label ?? t ?? "—";

export const GENDERS = [
  { value: "male", label: "Male" }, { value: "female", label: "Female" },
  { value: "other", label: "Other" }, { value: "prefer_not_to_say", label: "Prefer not to say" },
];
export const MARITAL = [
  { value: "single", label: "Single" }, { value: "married", label: "Married" },
  { value: "divorced", label: "Divorced" }, { value: "widowed", label: "Widowed" },
];

// ── Directory ────────────────────────────────────────────────────────────────

export type EmployeeRow = {
  id: string;
  user_id: string;
  employee_code: string;
  status: EmployeeStatus;
  employment_type: string | null;
  joined_on: string | null;
  probation_end_date: string | null;
  confirmed_on: string | null;
  exit_date: string | null;
  department_id: string | null;
  designation_id: string | null;
  org_unit_id: string | null;
  reporting_manager_id: string | null;
  date_of_birth: string | null;
  gender: string | null;
  pan: string | null;
  current_address: string | null;
  emergency_contact_phone: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  user_status: string | null;
  department_name: string | null;
  designation_name: string | null;
  org_unit_name: string | null;
};

type DirRow = Omit<EmployeeRow, "full_name" | "email" | "phone" | "user_status" | "department_name" | "designation_name" | "org_unit_name"> & {
  users: { full_name: string; email: string | null; phone: string | null; status: string } | null;
  departments: { name: string } | null;
  designations: { name: string } | null;
  org_units: { name: string } | null;
};

// The FKs are named on purpose: employees↔org_units and employees↔departments each
// have a second relationship (head_employee_id), and an unnamed embed is answered
// with HTTP 300 / PGRST201 — the bug that emptied the Users page.
const DIR_SELECT =
  "id,user_id,employee_code,status,employment_type,joined_on,probation_end_date,confirmed_on,exit_date," +
  "department_id,designation_id,org_unit_id,reporting_manager_id,date_of_birth,gender,pan,current_address,emergency_contact_phone," +
  "users!employees_user_id_fkey(full_name,email,phone,status)," +
  "departments!employees_department_id_fkey(name)," +
  "designations!employees_designation_id_fkey(name)," +
  "org_units!employees_org_unit_id_fkey(name)";

export function useEmployeeDirectory() {
  return useQuery({
    queryKey: [...QK.employees, "directory"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<EmployeeRow[]> => {
      const { data, error } = await requireSupabase()
        .from("employees").select(DIR_SELECT).is("deleted_at", null).order("employee_code");
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as DirRow[]).map((r) => ({
        ...r,
        full_name: r.users?.full_name ?? "Unknown",
        email: r.users?.email ?? null,
        phone: r.users?.phone ?? null,
        user_status: r.users?.status ?? null,
        department_name: r.departments?.name ?? null,
        designation_name: r.designations?.name ?? null,
        org_unit_name: r.org_units?.name ?? null,
      }));
    },
  });
}

export type EmployeeDetail = EmployeeRow & {
  marital_status: string | null;
  personal_email: string | null;
  emergency_contact_name: string | null;
  permanent_address: string | null;
  aadhaar_last4: string | null;
  uan: string | null;
  esic_number: string | null;
  created_at: string;
};

export function useEmployee(id: string | undefined) {
  return useQuery({
    queryKey: [...QK.employees, "one", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<EmployeeDetail | null> => {
      const { data, error } = await requireSupabase()
        .from("employees")
        .select(DIR_SELECT + ",marital_status,personal_email,emergency_contact_name,permanent_address,aadhaar_last4,uan,esic_number,created_at")
        .eq("id", id!).is("deleted_at", null).maybeSingle();
      if (error) throw toAppError(error);
      if (!data) return null;
      const r = data as unknown as DirRow & Omit<EmployeeDetail, keyof EmployeeRow>;
      return {
        ...r,
        full_name: r.users?.full_name ?? "Unknown",
        email: r.users?.email ?? null,
        phone: r.users?.phone ?? null,
        user_status: r.users?.status ?? null,
        department_name: r.departments?.name ?? null,
        designation_name: r.designations?.name ?? null,
        org_unit_name: r.org_units?.name ?? null,
      };
    },
  });
}

/** Key fields HR expects on every record; used for the completeness meter. */
export function completeness(e: EmployeeRow, hasBank: boolean) {
  const checks: { key: string; label: string; done: boolean }[] = [
    { key: "dob", label: "Date of birth", done: !!e.date_of_birth },
    { key: "gender", label: "Gender", done: !!e.gender },
    { key: "pan", label: "PAN", done: !!e.pan },
    { key: "address", label: "Current address", done: !!e.current_address },
    { key: "emergency", label: "Emergency contact", done: !!e.emergency_contact_phone },
    { key: "manager", label: "Reporting manager", done: !!e.reporting_manager_id },
    { key: "designation", label: "Designation", done: !!e.designation_id },
    { key: "bank", label: "Salary bank account", done: hasBank },
  ];
  return { checks, done: checks.filter((c) => c.done).length, total: checks.length };
}

// ── Updates ──────────────────────────────────────────────────────────────────

export type EmployeePatch = Partial<{
  department_id: string | null; designation_id: string | null; org_unit_id: string | null; reporting_manager_id: string | null;
  employment_type: string; status: EmployeeStatus; joined_on: string | null; probation_end_date: string | null;
  confirmed_on: string | null; exit_date: string | null;
  date_of_birth: string | null; gender: string | null; marital_status: string | null; personal_email: string | null;
  emergency_contact_name: string | null; emergency_contact_phone: string | null;
  current_address: string | null; permanent_address: string | null;
  pan: string | null; aadhaar_last4: string | null; uan: string | null; esic_number: string | null;
}>;

export function useUpdateEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: EmployeePatch }) => {
      const { data, error } = await requireSupabase().from("employees").update(patch).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this employee record");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

// ── Salary bank account ──────────────────────────────────────────────────────

export type EmployeeBank = {
  id: string;
  employee_id: string;
  account_holder_name: string;
  bank_name: string;
  branch_name: string | null;
  account_number: string;
  ifsc_code: string;
  account_type: string;
  is_primary: boolean;
  is_verified: boolean;
  verified_at: string | null;
  verification_note: string | null;
};

export type BankResult = { rows: EmployeeBank[]; unavailable: boolean };

const isMissingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST205" || e.code === "42P01" || /employee_bank_accounts/.test(e.message ?? "") && /schema cache|does not exist/.test(e.message ?? ""));

/** `unavailable` is true until migration 0084 has been applied to the database. */
export function useEmployeeBanks(employeeId: string | undefined) {
  return useQuery({
    queryKey: [...QK.employees, "bank", employeeId],
    enabled: isSupabaseConfigured && !!employeeId,
    queryFn: async (): Promise<BankResult> => {
      const { data, error } = await requireSupabase()
        .from("employee_bank_accounts")
        .select("id,employee_id,account_holder_name,bank_name,branch_name,account_number,ifsc_code,account_type,is_primary,is_verified,verified_at,verification_note")
        .eq("employee_id", employeeId!).eq("is_active", true).is("deleted_at", null)
        .order("is_primary", { ascending: false });
      if (error) {
        if (isMissingTable(error)) return { rows: [], unavailable: true };
        throw toAppError(error);
      }
      return { rows: (data ?? []) as unknown as EmployeeBank[], unavailable: false };
    },
  });
}

/** Which employees have a salary account on file — for the directory's completeness column. */
export function useEmployeesWithBank() {
  return useQuery({
    queryKey: [...QK.employees, "with-bank"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Set<string> | null> => {
      const { data, error } = await requireSupabase()
        .from("employee_bank_accounts").select("employee_id").eq("is_active", true).is("deleted_at", null);
      if (error) {
        if (isMissingTable(error) || error.code === "42501") return null;
        throw toAppError(error);
      }
      return new Set(((data ?? []) as Array<{ employee_id: string }>).map((r) => r.employee_id));
    },
  });
}

export type BankInput = {
  employee_id: string;
  account_holder_name: string;
  bank_name: string;
  branch_name: string | null;
  account_number: string;
  ifsc_code: string;
  account_type: string;
};

export function useSaveEmployeeBank() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: BankInput }) => {
      const supabase = requireSupabase();
      if (id) {
        // Changing the account details un-verifies it: someone must re-check the new numbers.
        const { data, error } = await supabase.from("employee_bank_accounts")
          .update({ ...input, is_verified: false, verified_at: null, verified_by: null }).eq("id", id).select("id");
        if (error) throw toAppError(error);
        assertUpdated(data, "this bank account");
      } else {
        const { error } = await supabase.from("employee_bank_accounts").insert({ ...input, is_primary: true });
        if (error) throw toAppError(error);
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.employees }),
  });
}

export function useVerifyEmployeeBank() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, verified, note }: { id: string; verified: boolean; note?: string }) => {
      const supabase = requireSupabase();
      const { data: auth } = await supabase.auth.getUser();
      const { data: me } = await supabase.from("users").select("id").eq("auth_user_id", auth.user?.id ?? "").maybeSingle();
      const { data, error } = await supabase.from("employee_bank_accounts")
        .update({
          is_verified: verified,
          verified_at: verified ? new Date().toISOString() : null,
          verified_by: verified ? (me as { id: string } | null)?.id ?? null : null,
          verification_note: note?.trim() || null,
        })
        .eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this bank account");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.employees }),
  });
}

export function useRemoveEmployeeBank() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().from("employee_bank_accounts")
        .update({ deleted_at: new Date().toISOString(), is_active: false, is_primary: false }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this bank account");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.employees }),
  });
}

// ── Reporting line ───────────────────────────────────────────────────────────

export type ClosureLink = { employee_id: string; depth: number };

/** Managers above (nearest first) and everyone below, from the reporting-line closure table. */
export function useReportingLine(employeeId: string | undefined) {
  return useQuery({
    queryKey: [...QK.employees, "line", employeeId],
    enabled: isSupabaseConfigured && !!employeeId,
    queryFn: async (): Promise<{ above: ClosureLink[]; below: ClosureLink[] }> => {
      const supabase = requireSupabase();
      const [up, down] = await Promise.all([
        supabase.from("employee_hierarchy_closure").select("manager_id,depth").eq("subordinate_id", employeeId!).gte("depth", 1).order("depth"),
        supabase.from("employee_hierarchy_closure").select("subordinate_id,depth").eq("manager_id", employeeId!).gte("depth", 1).order("depth"),
      ]);
      if (up.error) throw toAppError(up.error);
      if (down.error) throw toAppError(down.error);
      return {
        above: ((up.data ?? []) as Array<{ manager_id: string; depth: number }>).map((r) => ({ employee_id: r.manager_id, depth: r.depth })),
        below: ((down.data ?? []) as Array<{ subordinate_id: string; depth: number }>).map((r) => ({ employee_id: r.subordinate_id, depth: r.depth })),
      };
    },
  });
}
