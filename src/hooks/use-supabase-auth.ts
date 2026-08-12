/**
 * Supabase auth hooks.
 *
 * Mirrors the surface the app currently consumes from Hercules so the Phase 03b
 * cutover is an import-path change:
 *   `useAuth()` from "@usehercules/auth/react"  → `useSupabaseAuth()`
 *   `useUser()` from "@usehercules/auth/react"  → `useSupabaseUser()`
 */
import { useContext } from "react";
import type { User } from "@supabase/supabase-js";
import {
  SupabaseAuthContext,
  type SupabaseAuthValue,
} from "@/providers/auth-context.ts";

export function useSupabaseAuth(): SupabaseAuthValue {
  const ctx = useContext(SupabaseAuthContext);
  if (!ctx) {
    throw new Error(
      "useSupabaseAuth must be used within <SupabaseAuthProvider>.",
    );
  }
  return ctx;
}

/** Convenience hook matching the shape of Hercules' `useUser()`. */
export function useSupabaseUser(): User | null {
  return useSupabaseAuth().user;
}
