/** Pick-lists, lookups and small helpers shared by the screen definitions. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Col, Field, Lookup, Row } from "./types.ts";

// `id` is included so a missing name can be looked up afterwards (see names.ts).
export const EMBED_EMP = "id,employee_code,users!employees_user_id_fkey(full_name)";
export const one = (x: any) => (Array.isArray(x) ? x[0] : x);
export const empName = (e: any) => one(one(e)?.users)?.full_name ?? one(e)?.employee_code ?? null;
export const person = (r: any) => { const x = one(r); return x ? [x.first_name, x.last_name].filter(Boolean).join(" ") || null : null; };
export const partnerName = (p: any) => { const x = one(p); return x ? x.business_name || x.full_name : null; };

export const L = {
  employee: { table: "employees", select: EMBED_EMP, label: (r) => empName(r) ?? "—", hint: (r) => r.employee_code, filter: (q) => q.is("deleted_at", null) },
  customer: { table: "customers", select: "id,customer_code,first_name,last_name,phone", label: (r) => person(r) ?? "—", hint: (r) => `${r.customer_code} · ${r.phone}`, filter: (q) => q.is("deleted_at", null) },
  lead: { table: "leads", select: "id,lead_number,first_name,last_name", label: (r) => person(r) ?? "—", hint: (r) => r.lead_number, filter: (q) => q.is("deleted_at", null) },
  application: { table: "applications", select: "id,application_number,customers(first_name,last_name)", label: (r) => r.application_number, hint: (r) => person(r.customers) ?? undefined, filter: (q) => q.is("deleted_at", null) },
  partner: { table: "partners", select: "id,partner_code,full_name,business_name", label: (r) => partnerName(r) ?? "—", hint: (r) => r.partner_code, filter: (q) => q.is("deleted_at", null) },
  lender: { table: "lenders", select: "id,name,code", label: (r) => r.name, hint: (r) => r.code, filter: (q) => q.is("deleted_at", null) },
  product: { table: "products", select: "id,name,code", label: (r) => r.name, hint: (r) => r.code, filter: (q) => q.is("deleted_at", null) },
  branch: { table: "org_units", select: "id,name,unit_type", label: (r) => r.name, hint: (r) => r.unit_type, filter: (q) => q.is("deleted_at", null) },
  department: { table: "departments", select: "id,name,code", label: (r) => r.name, filter: (q) => q.is("deleted_at", null) },
  state: { table: "states", select: "id,name,code", label: (r) => r.name },
  district: { table: "districts", select: "id,name,states(name)", label: (r) => r.name, hint: (r) => one(r.states)?.name },
  city: { table: "cities", select: "id,name,districts(name)", label: (r) => r.name, hint: (r) => one(r.districts)?.name },
  docType: { table: "document_types", select: "id,name,code", label: (r) => r.name },
  leaveType: { table: "leave_types", select: "id,name,code", label: (r) => r.name },
  training: { table: "training_programs", select: "id,name,code", label: (r) => r.name },
  payrollRun: { table: "payroll_runs", select: "id,period,status", label: (r) => r.period, hint: (r) => r.status },
  occupation: { table: "occupations", select: "id,name", label: (r) => r.name },
} satisfies Record<string, Lookup>;

export const lk = (name: string, label: string, lookup: Lookup, extra: Partial<Field> = {}): Field => ({ name, label, type: "lookup", lookup, ...extra });
export const f = (name: string, label: string, type: Field["type"] = "text", extra: Partial<Field> = {}): Field => ({ name, label, type, ...extra });
export const sel = (name: string, label: string, options: string[] | [string, string][], extra: Partial<Field> = {}): Field => ({ name, label, type: "select", options, ...extra });
export const c = (key: string, label: string, type: Col["type"] = "text", value?: (r: Row) => unknown): Col => ({ key, label, type, value });

export const CUSTOMER_CATEGORIES: [string, string][] = [["salaried", "Salaried"], ["cash_salaried", "Cash salaried"], ["sep", "Self-employed professional"], ["senp", "Self-employed non-professional"], ["nri", "NRI"], ["pensioner", "Pensioner"]];
export const ACTIVITY_TYPES = ["call", "whatsapp", "sms", "email", "meeting", "branch_visit", "video_meeting", "site_visit", "note", "document_shared"];
export const PRIORITIES = ["low", "medium", "high", "urgent"];
export const TICKET_TYPES: [string, string][] = [["support_query", "Query"], ["service_request", "Service request"], ["complaint", "Complaint"]];

export const sum = (rows: Row[], key: string) => rows.reduce((a, r) => a + Number(r[key] ?? 0), 0);
export const count = (rows: Row[], key: string, ...values: unknown[]) => rows.filter((r) => values.includes(r[key])).length;
export const thisMonth = (iso: string | null | undefined) => !!iso && iso.slice(0, 7) === new Date().toISOString().slice(0, 7);
