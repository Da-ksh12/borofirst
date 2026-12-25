/**
 * Command palette — Ctrl/⌘ + K from anywhere.
 *
 *   • Pages: built from the same permission registry as the sidebar, so a result
 *     can never point at a page the person may not open.
 *   • Leads: searched live (name, phone, lead number) under the person's own
 *     row-level security, and opened in place via /leads?lead=<id>.
 *   • Actions: theme and animation level.
 *
 * Opened by the keyboard shortcut or by the "bf:palette" window event (the
 * top bar's search button dispatches it), so nothing else needs to import this.
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { CornerDownLeft, LogOut, Moon, Sparkles, Sun, Target } from "lucide-react";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { useAuthContext, usePermissions } from "@/hooks/use-iam.ts";
import { useWiringReady } from "@/permissions/wiring.ts";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";
import { buildNavigation } from "@/permissions/navigation.ts";
import { navIcon } from "@/lib/nav-icons.ts";
import { MOTION_LABEL, setMotionLevel, type MotionLevel } from "@/lib/motion.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export const PALETTE_EVENT = "bf:palette";
export const openPalette = () => window.dispatchEvent(new Event(PALETTE_EVENT));

type LeadHit = { id: string; lead_number: string; first_name: string; last_name: string | null; phone: string; status: string | null };

function useLeadSearch(query: string, enabled: boolean) {
  const [q] = useDebounce(query.trim(), 220);
  return useQuery({
    queryKey: ["palette", "leads", q],
    enabled: isSupabaseConfigured && enabled && q.length >= 2,
    staleTime: 15_000,
    queryFn: async (): Promise<LeadHit[]> => {
      const term = q.replace(/[,()%]/g, " ");
      const { data, error } = await requireSupabase()
        .from("leads")
        .select("id,lead_number,first_name,last_name,phone,status")
        .is("deleted_at", null)
        .or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,phone.ilike.%${term}%,lead_number.ilike.%${term}%`)
        .order("created_at", { ascending: false })
        .limit(6);
      if (error) throw error;
      return (data ?? []) as LeadHit[];
    },
  });
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const context = useAuthContext();
  const wired = useWiringReady(!!context);
  const perms = usePermissions();
  const { resolvedTheme, setTheme } = useTheme();
  const { signOut } = useSupabaseAuth();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    const onEvent = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(PALETTE_EVENT, onEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(PALETTE_EVENT, onEvent);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const pages = useMemo(
    () => buildNavigation(context, wired).flatMap((s) => s.items.map((i) => ({ ...i, section: s.title }))),
    [context, wired],
  );
  const q = query.trim().toLowerCase();
  const pageHits = (q ? pages.filter((p) => p.label.toLowerCase().includes(q) || p.section.toLowerCase().includes(q)) : pages).slice(0, q ? 8 : 7);
  const leads = useLeadSearch(query, perms.can("leads", "view"));

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  const isDark = resolvedTheme === "dark";
  const actions: Array<{ id: string; label: string; icon: React.ReactNode; run: () => void }> = [
    { id: "theme", label: isDark ? "Switch to light theme" : "Switch to dark theme", icon: isDark ? <Sun className="size-4" /> : <Moon className="size-4" />, run: () => setTheme(isDark ? "light" : "dark") },
    ...(["calm", "refined", "lively", "off"] as MotionLevel[]).map((l) => ({
      id: "motion-" + l, label: `Animations: ${MOTION_LABEL[l]}`, icon: <Sparkles className="size-4" />, run: () => setMotionLevel(l),
    })),
    { id: "signout", label: "Sign out", icon: <LogOut className="size-4" />, run: () => void signOut() },
  ];
  const actionHits = q ? actions.filter((a) => a.label.toLowerCase().includes(q)) : actions.slice(0, 2);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogHeader className="sr-only">
        <DialogTitle>Search</DialogTitle>
        <DialogDescription>Search pages, leads and actions</DialogDescription>
      </DialogHeader>
      <DialogContent showCloseButton={false} className="top-[16%] translate-y-0 overflow-hidden rounded-leaf border-border p-0 sm:max-w-xl">
        <Command shouldFilter={false} loop className="bg-popover">
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search pages, leads, actions…" />
          <CommandList className="max-h-[min(60vh,420px)] p-1.5">
            <CommandEmpty>{leads.isFetching ? "Searching…" : "Nothing found. Try a name, phone number or page."}</CommandEmpty>

            {pageHits.length > 0 && (
              <CommandGroup heading="Pages">
                {pageHits.map((p) => {
                  const Icon = navIcon(p.icon);
                  return (
                    <CommandItem key={p.path} value={`page-${p.path}`} onSelect={() => go(p.path)} className="gap-3 rounded-xl">
                      <Icon className="size-4 text-muted-foreground" />
                      <span className="flex-1">{p.label}</span>
                      <span className="text-xs text-muted-foreground">{p.section}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}

            {(leads.data?.length ?? 0) > 0 && (
              <CommandGroup heading="Leads">
                {leads.data!.map((l) => (
                  <CommandItem key={l.id} value={`lead-${l.id}`} onSelect={() => go(`/leads?lead=${l.id}`)} className="gap-3 rounded-xl">
                    <Target className="size-4 text-muted-foreground" />
                    <span className="flex-1 truncate">{l.first_name} {l.last_name ?? ""}</span>
                    <span className="num text-xs text-muted-foreground">{l.phone}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{l.lead_number}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {actionHits.length > 0 && (
              <CommandGroup heading="Actions">
                {actionHits.map((a) => (
                  <CommandItem key={a.id} value={`action-${a.id}`} onSelect={() => { a.run(); if (a.id !== "theme") setOpen(false); }} className="gap-3 rounded-xl">
                    <span className="text-muted-foreground">{a.icon}</span>
                    {a.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><CornerDownLeft className="size-3" /> to open · <kbd className="rounded border border-border px-1">Esc</kbd> to close</span>
            <span>Results follow your permissions</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
