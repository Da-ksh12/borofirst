/**
 * "Delete" with a confirmation, for records that are hidden rather than erased (the row keeps its history,
 * it simply stops appearing). Show it only to people who hold the matching `*.delete` tick; the database
 * checks the tick again, so a hidden button is never the only protection.
 */
import { useState } from "react";
import { Trash2, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { assertUpdated } from "@/data/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

type Props = {
  /** Database table, e.g. "customers". */
  table: string;
  id: string;
  /** What is being deleted, in words: "this customer". */
  what: string;
  label?: string;
  /** Extra columns to set together with the delete, e.g. { status: "inactive" }. */
  patch?: Record<string, unknown>;
  /** One sentence on what happens next. */
  detail?: string;
  className?: string;
  size?: "sm" | "default";
  onDone?: () => void;
};

export default function DeleteRecordButton({ table, id, what, label = "Delete", patch, detail, className, size = "sm", onDone }: Props) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const { data, error } = await requireSupabase()
        .from(table)
        .update({ deleted_at: new Date().toISOString(), ...(patch ?? {}) })
        .eq("id", id)
        .select("id");
      if (error) throw toAppError(error);
      assertUpdated(data as unknown[] | null, what);
      notify.success("Deleted", `${what[0]?.toUpperCase() ?? ""}${what.slice(1)} was removed from the list.`);
      setOpen(false);
      void qc.invalidateQueries();
      onDone?.();
    } catch (e) {
      notify.error(e, "Could not delete");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" size={size} variant="outline" className={`gap-1.5 cursor-pointer text-danger hover:text-danger ${className ?? ""}`} onClick={() => setOpen(true)}>
        <Trash2 className="size-3.5" aria-hidden="true" /> {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {what}?</AlertDialogTitle>
            <AlertDialogDescription>
              {detail ?? "It disappears from the lists. Its history is kept, but this cannot be undone from the screen."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90" disabled={busy} onClick={(e) => { e.preventDefault(); void run(); }}>
              {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
