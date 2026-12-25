/**
 * Screen engine — the shapes a screen is declared with.
 *
 * Most of the client's menu is the same thing over different records: a list with
 * totals and filters, a form to add or edit, and a few actions. Declaring that as
 * data (and rendering it once, well) keeps every screen consistent: same loading,
 * empty, error and permission behaviour, same validation, same dark mode.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ComponentType } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StatusTone } from "@/components/ui/status-chip.tsx";

export type Row = Record<string, any>;

export type Ctx = {
  sb: SupabaseClient<any, any, any>;
  companyId: string;
  userId: string;
  employeeId: string | null;
  today: string;
  /** Next human-readable number from `number_series` (customer, ticket, invoice…). */
  nextNumber: (series: string) => Promise<string>;
  /** Call a database function; throws a readable error. */
  call: <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;
};

export type Lookup = {
  table: string;
  select: string;
  label: (r: Row) => string;
  hint?: (r: Row) => string | undefined;
  filter?: (q: any) => any;
  value?: string;
};

export type Field = {
  name: string;
  label: string;
  type?: "text" | "textarea" | "number" | "money" | "date" | "datetime" | "select" | "lookup" | "bool" | "email" | "phone";
  required?: boolean;
  options?: (string | [string, string])[];
  lookup?: Lookup;
  hint?: string;
  placeholder?: string;
  default?: unknown | ((ctx: Ctx) => unknown);
  full?: boolean;
  /** Only on the create form / only on the edit form. */
  createOnly?: boolean;
  editOnly?: boolean;
  /** Hidden from people who hold none of these ticks (once the database rules are installed). */
  perms?: string[];
};

export type Col = {
  key: string;
  label: string;
  type?: "text" | "money" | "date" | "datetime" | "badge" | "bool" | "number" | "percent";
  value?: (r: Row) => unknown;
  /** Hidden until chosen from the column picker. */
  hide?: boolean;
};

export type Stat = { label: string; value: (rows: Row[]) => string | number; tone?: StatusTone };
export type Tab = { id: string; label: string; filter?: (r: Row, ctx: { employeeId: string | null; today: string }) => boolean };

export type RowAction = {
  label: string;
  show?: (r: Row) => boolean;
  /** When present, a small form is shown before running. */
  fields?: Field[];
  /** Ask first (used when there is no form). */
  confirm?: string;
  danger?: boolean;
  run: (r: Row, values: Row, ctx: Ctx) => Promise<void>;
  done?: string;
  /** Shown only to people holding one of these ticks. Without it, anyone who may change the screen sees it. */
  perms?: string[];
};

export type Register = {
  kind: "register";
  table: string;
  select?: string;
  order?: [column: string, ascending: boolean];
  where?: (q: any) => any;
  columns: Col[];
  fields?: Field[];
  stats?: Stat[];
  tabs?: Tab[];
  /**
   * Filter tabs made from the data itself, e.g. one tab per department on a list of designations.
   * "All" comes first; then every group that has rows, plus every entry of `extra` (so a group with nothing in it yet still shows, with 0).
   */
  groupTabs?: {
    allLabel: string;
    /** Spoken name of the tab list, e.g. "Filter by department". */
    label?: string;
    /** Which group a row belongs to (null = none). */
    of: (r: Row) => { id: string; label: string } | null;
    /** Groups to always offer, even when empty (their ids must match what `of` returns). */
    extra?: Lookup;
    /** Name of the form field to preselect when "Add" is pressed while a group tab is open. */
    defaultField?: string;
  };
  actions?: RowAction[];
  addLabel?: string;
  /** The "add" button opens this page instead of the plain form (the page has its own full-screen form). */
  createLink?: string;
  /** A ready-made create form (e.g. a multi-step wizard) used instead of the plain field form. Gets the label from addLabel. */
  createWith?: import("react").ComponentType<{ open: boolean; onClose: () => void; onCreated?: () => void }>;
  /** Rows can be edited with the same form (default true when there are fields). */
  editable?: boolean;
  remove?: "soft" | "hard";
  /** Shown after "can't be removed because other records still use it". */
  removeInUseHint?: string;
  /** Turn form values into the row to write. */
  prepare?: (values: Row, ctx: Ctx, existing?: Row) => Promise<Row> | Row;
  /** Replace the plain insert (e.g. a database function). */
  create?: (values: Row, ctx: Ctx) => Promise<void>;
  validate?: (values: Row, existing?: Row) => Record<string, string | undefined>;
  note?: string;
  emptyText?: string;
  /** Who sees the Add button. Without it: anyone who may change the screen. */
  createPerms?: string[];
  /** Who sees the Remove button. Without it: anyone who may change the screen. */
  removePerms?: string[];
  /** The Remove button is new with the permission rules: hide it until they are installed. */
  removeNeedsWiring?: boolean;
};

export type Overview = {
  kind: "overview";
  stats: { label: string; table: string; where?: (q: any) => any; tone?: StatusTone; to?: string; /** partners only: leave out branch team partners */ channelOnly?: boolean }[];
  panels: { title: string; table: string; select: string; where?: (q: any) => any; order?: [string, boolean]; columns: Col[]; to?: string; channelOnly?: boolean }[];
};

export type Report = {
  kind: "report";
  table: string;
  select: string;
  where?: (q: any) => any;
  groups: { id: string; label: string; key: (r: Row) => string | null | undefined }[];
  metrics: { label: string; calc: (rows: Row[]) => number; money?: boolean; percent?: boolean }[];
  note?: string;
};

export type Multi = { kind: "tabs"; tabs: { id: string; label: string; view: Register | Report }[] };
export type Custom = { kind: "custom"; component: ComponentType };

export type View = Register | Overview | Report | Multi | Custom;

export type Screen = {
  id: string;
  path: string;
  label: string;
  title?: string;
  subtitle: string;
  section: string;
  order: number;
  icon: string;
  /** Any one of these lets a person open the screen (Super Admin always can). */
  perms: string[];
  /** Any one of these lets a person add / change records. Defaults to `perms`. */
  writePerms?: string[];
  /** Before the database rules are installed, who may change the screen (when `writePerms` is a new tick). */
  legacyWritePerms?: string[];
  /** Any one of these shows the Add button (default: `writePerms`). */
  createPerms?: string[];
  /** Any one of these shows the Remove button (default: `writePerms`). */
  removePerms?: string[];
  view: View;
};
