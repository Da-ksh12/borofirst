/**
 * Supabase database types.
 *
 * ── SCOPE ────────────────────────────────────────────────────────────────────
 * PARTIAL AND HAND-WRITTEN. It covers only the IAM surface Phase 05 touches, so
 * the client is type-safe today without a live project to generate against.
 *
 * Replace wholesale once the Supabase project exists:
 *
 *   supabase gen types typescript --project-id <ref> > src/supabase/types.ts
 *
 * The generated file will cover all 160 tables. Nothing below should be
 * maintained by hand after that point.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

// ── Shapes returned by IAM functions ─────────────────────────────────────────

export type AuthContextPayload = {
  authenticated: boolean;
  user?: {
    id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    avatar_path: string | null;
    status: string;
    principal_type: "employee" | "partner" | "customer" | "system";
    mfa_enabled: boolean;
    must_change_password: boolean;
    last_login_at: string | null;
  };
  employee?: {
    id: string;
    employee_code: string;
    department_id: string;
    department_name: string;
    department_code: string;
    designation_id: string | null;
    designation_name: string | null;
    org_unit_id: string;
    org_unit_name: string;
    reporting_manager_id: string | null;
  } | null;
  partner_id?: string | null;
  customer_id?: string | null;
  roles?: { code: string; name: string; scope_level: string }[];
  permissions?: string[];
  scope_level?: "self" | "team" | "branch" | "department" | "company";
};

export type RateLimitRow = {
  allowed: boolean;
  attempts_remaining: number;
  blocked_until: string | null;
};

// ── Database ─────────────────────────────────────────────────────────────────

/**
 * Fallback shape for relations this hand-written file does not describe.
 *
 * The schema has 184 tables; only the three IAM relations below are typed by
 * hand. Without a fallback, `supabase.from("applications")` is a compile error
 * — the client would be "type-safe" in the sense of rejecting every real table.
 *
 * The index signature makes unknown relations usable and untyped, rather than
 * unusable. It disappears the moment types are generated:
 *
 *   supabase gen types typescript --project-id <ref> > src/supabase/types.ts
 *
 * At that point every table is genuinely typed and this comment, the fallback
 * and the hand-written entries below all go.
 */
/* eslint-disable @typescript-eslint/no-explicit-any --
   `any` is load-bearing here, not laziness. PostgREST's builder infers column
   types from these shapes; `unknown` would make every `.eq()`, `.insert()` and
   destructure a type error at each of ~80 call sites. This whole block is
   deleted the moment `supabase gen types` runs. */
type UntypedRelation = {
  Row: Record<string, any>;
  Insert: Record<string, any>;
  Update: Record<string, any>;
  Relationships: [];
};

type UntypedFunction = {
  Args: Record<string, any>;
  Returns: any;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

export type Database = {
  public: {
    Tables: {
      [relation: string]: UntypedRelation;
    } & {
      user_sessions: {
        Row: {
          id: string;
          user_id: string;
          supabase_session_id: string | null;
          device_id: string | null;
          ip_address: string | null;
          user_agent: string | null;
          location_label: string | null;
          started_at: string;
          last_activity_at: string;
          expires_at: string;
          idle_timeout_minutes: number;
          is_remembered: boolean;
          ended_at: string | null;
          end_reason: string | null;
          mfa_verified: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          supabase_session_id?: string | null;
          device_id?: string | null;
          ip_address?: string | null;
          user_agent?: string | null;
          location_label?: string | null;
          expires_at: string;
          idle_timeout_minutes?: number;
          is_remembered?: boolean;
          ended_at?: string | null;
          end_reason?: string | null;
          mfa_verified?: boolean;
        };
        Update: {
          ended_at?: string | null;
          end_reason?: string | null;
          last_activity_at?: string;
          mfa_verified?: boolean;
        };
        Relationships: [];
      };

      password_policies: {
        Row: {
          id: string;
          company_id: string;
          min_length: number;
          require_uppercase: boolean;
          require_lowercase: boolean;
          require_number: boolean;
          require_special: boolean;
          expiry_days: number | null;
          history_count: number;
          max_failed_attempts: number;
          lockout_minutes: number;
          mfa_required_role_codes: string[];
          created_at: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: { company_id: string };
        Update: {
          min_length?: number;
          require_uppercase?: boolean;
          require_lowercase?: boolean;
          require_number?: boolean;
          require_special?: boolean;
          expiry_days?: number | null;
        };
        Relationships: [];
      };
    };

    Views: {
      [relation: string]: UntypedRelation;
    } & {
      v_user_effective_permissions: {
        Row: {
          user_id: string;
          auth_user_id: string | null;
          permission_code: string;
          resource: string;
          action: string;
          module: string;
          via_role: string;
          scope_level: string;
        };
        Relationships: [];
      };
    };

    Functions: {
      [fn: string]: UntypedFunction;
    } & {
      get_my_auth_context: {
        Args: Record<PropertyKey, never>;
        Returns: AuthContextPayload;
      };
      check_rate_limit: {
        Args: {
          p_bucket: string;
          p_subject: string;
          p_max_attempts?: number;
          p_window_minutes?: number;
          p_block_minutes?: number;
        };
        Returns: RateLimitRow[];
      };
      reset_rate_limit: {
        Args: { p_bucket: string; p_subject: string };
        Returns: undefined;
      };
      log_login_attempt: {
        Args: {
          p_user_id: string | null;
          p_email: string;
          p_succeeded: boolean;
          p_auth_method?: string;
          p_failure_reason?: string | null;
          p_ip?: string | null;
          p_user_agent?: string | null;
          p_device_id?: string | null;
          p_mfa_used?: boolean;
        };
        Returns: string;
      };
      log_authorization_denial: {
        Args: {
          p_surface: string;
          p_denial_reason: string;
          p_attempted_path?: string | null;
          p_required_permission?: string | null;
          p_required_role?: string | null;
          p_entity_type?: string | null;
          p_entity_id?: string | null;
          p_ip?: string | null;
          p_user_agent?: string | null;
        };
        Returns: undefined;
      };
      log_activity: {
        Args: {
          p_action: string;
          p_entity_type: string;
          p_entity_id?: string | null;
          p_entity_label?: string | null;
          p_description?: string | null;
          p_metadata?: Json | null;
          p_severity?: string;
        };
        Returns: undefined;
      };
      touch_session: {
        Args: { p_session_id: string };
        Returns: boolean;
      };
      has_permission: {
        Args: { p_resource: string; p_action: string };
        Returns: boolean;
      };
      auth_scope_level: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      is_super_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
    };

    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
