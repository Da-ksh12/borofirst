/**
 * IAM context definition.
 *
 * Separate from the provider component so `iam.tsx` exports only a component
 * (react-refresh/only-export-components).
 */
import { createContext } from "react";
import type { ResolvedAuthContext } from "@/permissions/types.ts";

export type IamState = {
  /** Resolved identity, roles and permissions. Null when signed out. */
  context: ResolvedAuthContext | null;
  /** True while the context is being fetched. */
  isLoading: boolean;
  /** Populated when the bootstrap RPC failed. */
  error: string | null;
  /** Re-fetch after a role change or department transfer. */
  refresh: () => Promise<void>;
};

export const IamContext = createContext<IamState | null>(null);
