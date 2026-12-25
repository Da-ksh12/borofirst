/**
 * Keep or send an application as one ZIP: the Loan Application Form plus its documents.
 *
 *   Download ZIP   → saves it to the computer's Downloads folder.
 *   WhatsApp/Gmail → websites cannot attach a file to WhatsApp or Gmail, so the ZIP is stored privately and the
 *                    message carries a secure download link (works for 7 days) — the receiver gets the whole ZIP.
 *   Share file…    → where the device allows it (phones, some browsers) the system share sheet sends the ZIP itself.
 *
 * The message carries only the file number, name, product and amount — never PAN, Aadhaar or bank details.
 */
import { useState } from "react";
import { Download, Loader2, Mail, MessageCircle, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { makeZip, safeFileName } from "@/lib/zip.ts";
import { loanFormHtml } from "./loan-form-view.tsx";

const LINK_DAYS = 7;

export type ShareFile = { name: string; blob: Blob };

export default function ApplicationShare({
  applicationNumber, form, loadFiles,
}: {
  applicationNumber: string;
  form: Record<string, unknown>;
  /** The documents to put in the ZIP (already in memory, or fetched when asked). */
  loadFiles: () => Promise<ShareFile[]>;
}) {
  const [busy, setBusy] = useState<"zip" | "whatsapp" | "gmail" | "file" | null>(null);
  const canShareFile = typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [new File([""], "a.zip", { type: "application/zip" })] });

  const label = safeFileName(applicationNumber || "application");
  const who = String(form.full_name ?? "").trim();
  const amount = Number(form.loan_amount) > 0 ? `₹${Number(form.loan_amount).toLocaleString("en-IN")}` : "";
  const subject = `BOROFIRST Loan Application ${applicationNumber}${who ? ` — ${who}` : ""}`;
  const message = [
    subject,
    [form.product_name, amount].filter(Boolean).join(" · "),
  ].filter(Boolean).join("\n");

  const build = async (): Promise<File> => {
    const docs = await loadFiles();
    const enc = new TextEncoder();
    const entries = [{ name: `Loan-Application-Form-${label}.html`, data: enc.encode(loanFormHtml(form, applicationNumber, false)) }];
    const used = new Set<string>();
    for (const d of docs) {
      let n = safeFileName(d.name);
      for (let i = 2; used.has(n.toLowerCase()); i++) n = n.replace(/(\.[^.]*)?$/, ` (${i})$1`);
      used.add(n.toLowerCase());
      entries.push({ name: `Documents/${n}`, data: new Uint8Array(await d.blob.arrayBuffer()) });
    }
    return new File([makeZip(entries)], `BOROFIRST-${label}.zip`, { type: "application/zip" });
  };

  const save = (file: File) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  };

  const download = async () => {
    setBusy("zip");
    try {
      const file = await build();
      save(file);
      notify.success("ZIP saved to your Downloads folder", file.name);
    } catch (e) { notify.error(e, "Could not make the ZIP"); }
    finally { setBusy(null); }
  };

  /** Stores the ZIP privately and returns a link that works for LINK_DAYS days. */
  const makeLink = async (file: File): Promise<string> => {
    const sb = requireSupabase();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) throw new Error("You are not signed in.");
    const path = `${u.user.id}/${Date.now()}-${safeFileName(file.name)}`;
    const up = await sb.storage.from("shares").upload(path, file, { contentType: "application/zip", upsert: false });
    if (up.error) throw toAppError(up.error);
    const { data, error } = await sb.storage.from("shares").createSignedUrl(path, LINK_DAYS * 86400, { download: file.name });
    if (error || !data?.signedUrl) throw toAppError(error ?? new Error("Could not create the link."));
    // tidy up this person's links that have already expired (best effort)
    void sb.storage.from("shares").list(u.user.id, { limit: 100 }).then(({ data: old }) => {
      const stale = (old ?? []).filter((o) => o.created_at && Date.now() - Date.parse(o.created_at) > (LINK_DAYS + 1) * 86400000).map((o) => `${u.user!.id}/${o.name}`);
      if (stale.length) void sb.storage.from("shares").remove(stale);
    });
    return data.signedUrl;
  };

  const send = async (channel: "whatsapp" | "gmail") => {
    setBusy(channel);
    // Open the tab now, while the click is still fresh, so the browser's pop-up blocker lets it through.
    const tab = window.open("about:blank", "_blank");
    try {
      const file = await build();
      let link: string | null = null;
      let why = "";
      try { link = await makeLink(file); } catch (e) { why = toAppError(e).message; }
      if (!link) save(file);   // no link possible: at least keep the ZIP so it can be attached by hand
      const body = link
        ? `${message}\n\nDownload the ZIP (application form + documents):\n${link}\n\nThis link works for ${LINK_DAYS} days.`
        : `${message}\n\n(The ZIP is attached separately.)`;
      const url = channel === "whatsapp"
        ? `https://wa.me/?text=${encodeURIComponent(body)}`
        : `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (tab) tab.location.href = url; else window.open(url, "_blank", "noopener");
      if (link) notify.success("Message ready with the ZIP link", `Anyone with the link can download the ZIP for ${LINK_DAYS} days.`);
      else notify.error(`A download link could not be made (${why}). The ZIP was saved to your Downloads folder — attach it to the message by hand.`, "ZIP not linked");
    } catch (e) {
      tab?.close();
      notify.error(toAppError(e), "Could not prepare the ZIP");
    } finally { setBusy(null); }
  };

  /** The system share sheet, with the real ZIP file (phones and browsers that allow it). */
  const shareFile = async () => {
    setBusy("file");
    try {
      const file = await build();
      await navigator.share({ files: [file], title: subject, text: message });
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") notify.error(toAppError(e), "Could not share the ZIP");
    } finally { setBusy(null); }
  };

  const Btn = ({ id, icon: Icon, text, onClick }: { id: "zip" | "whatsapp" | "gmail" | "file"; icon: React.ElementType; text: string; onClick: () => void }) => (
    <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={onClick} className="cursor-pointer gap-1.5">
      {busy === id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />} {text}
    </Button>
  );

  return (
    <div className="space-y-1.5" data-testid="application-share">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Btn id="zip" icon={Download} text="Download ZIP" onClick={() => void download()} />
        <Btn id="whatsapp" icon={MessageCircle} text="Share on WhatsApp" onClick={() => void send("whatsapp")} />
        <Btn id="gmail" icon={Mail} text="Share by Gmail" onClick={() => void send("gmail")} />
        {canShareFile && <Btn id="file" icon={Share2} text="Share file…" onClick={() => void shareFile()} />}
      </div>
      <p className="mx-auto max-w-lg text-center text-[11px] leading-snug text-muted-foreground">
        The ZIP holds the application form and the attached documents. WhatsApp and Gmail open with a secure download link to the ZIP (it works for {LINK_DAYS} days — anyone with the link can download it){canShareFile ? "; “Share file…” sends the ZIP itself through your device" : ""}.
      </p>
    </div>
  );
}
