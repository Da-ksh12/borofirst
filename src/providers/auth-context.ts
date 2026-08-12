/**
 * Supabase auth context and types.
 *
 * Kept in its own module so `supabase-auth.tsx` exports only a component —
 * mixing component and non-component exports breaks React Fast Refresh
 * (react-refresh/only-export-components).
 */
import { createContext } from "react";
import type { Session, User } from "@supabase/supabase-js";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export type SupabaseAuthValue = {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithOtp: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Force-refresh the access token. */
  refresh: () => Promise<void>;
};

export const SupabaseAuthContext = createContext<SupabaseAuthValue | null>(
  null,
);
