/**
 * Adjust a photo before it becomes a profile picture: drag to move, zoom, rotate, flip, brightness and contrast.
 * The square the person sees (with the round guide) is exactly what is saved — a 512 × 512 JPEG, which is also
 * far smaller than the original, so large camera photos upload without trouble.
 *
 * Drawn on a canvas, no library: the same drawing routine renders the preview and the final picture.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FlipHorizontal2, Minus, Plus, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { FormModal, FormError } from "@/components/ui/form-modal.tsx";
import { Camera } from "lucide-react";

const VIEW = 288;        // the stage, in CSS pixels
const OUT = 512;         // the saved picture, in pixels
const MAX_ZOOM = 4;

type Off = { x: number; y: number };

export default function PhotoCropDialog({
  file, onCancel, onDone,
}: {
  file: File;
  onCancel: () => void;
  onDone: (cropped: File) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);
  const [flip, setFlip] = useState(false);
  const [bright, setBright] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [off, setOff] = useState<Off>({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const filterOk = typeof CanvasRenderingContext2D !== "undefined" && "filter" in CanvasRenderingContext2D.prototype;

  // Load the chosen file.
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => setImg(im);
    im.onerror = () => setError("This picture could not be opened. Try a JPEG, PNG or WebP photo.");
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  /** Keeps the picture covering the whole square, so there is never an empty edge. */
  const clamp = useCallback((o: Off, z = zoom, r = rot): Off => {
    if (!img) return o;
    const swap = r % 180 !== 0;
    const w = swap ? img.naturalHeight : img.naturalWidth;
    const h = swap ? img.naturalWidth : img.naturalHeight;
    const s = (VIEW / Math.min(w, h)) * z;
    const mx = Math.max(0, (w * s - VIEW) / 2);
    const my = Math.max(0, (h * s - VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
  }, [img, zoom, rot]);

  useEffect(() => { setOff((o) => clamp(o)); }, [clamp]);

  /** One drawing routine for the preview and for the saved picture (`size` is the square's side in pixels). */
  const draw = useCallback((ctx: CanvasRenderingContext2D, size: number) => {
    if (!img) return;
    const k = size / VIEW;
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2 + off.x * k, size / 2 + off.y * k);
    ctx.rotate((rot * Math.PI) / 180);
    if (flip) ctx.scale(-1, 1);
    const s = (size / Math.min(img.naturalWidth, img.naturalHeight)) * zoom;
    ctx.scale(s, s);
    if (filterOk) ctx.filter = `brightness(${bright}%) contrast(${contrast}%)`;
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
  }, [img, off, rot, flip, zoom, bright, contrast, filterOk]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = VIEW * dpr; c.height = VIEW * dpr;
    const ctx = c.getContext("2d");
    if (ctx) draw(ctx, VIEW * dpr);
  }, [draw, img]);

  // The mouse wheel zooms (a plain listener, so the page does not scroll at the same time).
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, +(z - e.deltaY * 0.0015).toFixed(3)))); };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [img]);

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) setOff(clamp({ x: d.ox + (e.clientX - d.x), y: d.oy + (e.clientY - d.y) }));
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: React.KeyboardEvent) => {
    const step = 8;
    const moves: Record<string, Off> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    if (moves[e.key]) { e.preventDefault(); setOff((o) => clamp({ x: o.x + moves[e.key]!.x, y: o.y + moves[e.key]!.y })); }
    else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.1).toFixed(2)));
    else if (e.key === "-") setZoom((z) => Math.max(1, +(z - 0.1).toFixed(2)));
  };

  const reset = () => { setZoom(1); setRot(0); setFlip(false); setBright(100); setContrast(100); setOff({ x: 0, y: 0 }); };

  const save = () => {
    if (!img) return;
    setSaving(true);
    const out = document.createElement("canvas");
    out.width = OUT; out.height = OUT;
    const ctx = out.getContext("2d");
    if (!ctx) { setError("This browser could not prepare the picture."); setSaving(false); return; }
    draw(ctx, OUT);
    out.toBlob((b) => {
      if (!b) { setError("The picture could not be saved. Try another photo."); setSaving(false); return; }
      onDone(new File([b], "profile-photo.jpg", { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  };

  const Slider = ({ label, value, min, max, step, onChange, unit }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; unit?: string }) => (
    <label className="grid grid-cols-[5.5rem_1fr_3rem] items-center gap-3 text-xs">
      <span className="font-medium text-foreground">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="h-1.5 w-full cursor-pointer accent-[var(--primary)]" />
      <span className="text-right tabular-nums text-muted-foreground">{unit === "x" ? `${value.toFixed(1)}×` : `${Math.round(value)}%`}</span>
    </label>
  );

  return (
    <FormModal open onClose={saving ? () => {} : onCancel} busy={saving} title="Adjust your photo" subtitle="Move, zoom and straighten it — the round guide shows how it will look" icon={Camera}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <div
          ref={stage} data-testid="crop-stage" tabIndex={0} role="img" aria-label="Photo editor. Drag to move, use plus and minus to zoom, arrow keys to nudge."
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
          className="relative mx-auto touch-none select-none overflow-hidden rounded-2xl bg-muted outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-primary/50"
          style={{ width: VIEW, height: VIEW, cursor: drag.current ? "grabbing" : "grab" }}
        >
          {img ? <canvas ref={canvas} style={{ width: VIEW, height: VIEW }} /> : <div className="flex h-full items-center justify-center text-xs text-muted-foreground">{error ? "" : "Opening the photo…"}</div>}
          {/* the round guide: everything outside the circle is dimmed */}
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at center, transparent 0, transparent calc(50% - 1px), rgba(0,0,0,0.42) 50%)" }} aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/80" aria-hidden="true" />
        </div>
        <p className="text-center text-[11px] text-muted-foreground">Drag the photo to move it · scroll or use the slider to zoom</p>

        <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-2">
            <span className="w-14 text-xs font-medium text-foreground">Zoom</span>
            <Button type="button" size="icon" variant="outline" className="size-8 cursor-pointer" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, +(z - 0.1).toFixed(2)))}><Minus className="size-4" /></Button>
            <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" className="h-1.5 flex-1 cursor-pointer accent-[var(--primary)]" />
            <Button type="button" size="icon" variant="outline" className="size-8 cursor-pointer" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.1).toFixed(2)))}><Plus className="size-4" /></Button>
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{zoom.toFixed(1)}×</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="cursor-pointer gap-1.5" onClick={() => setRot((r) => (r + 270) % 360)}><RotateCcw className="size-4" aria-hidden="true" /> Rotate left</Button>
            <Button type="button" size="sm" variant="outline" className="cursor-pointer gap-1.5" onClick={() => setRot((r) => (r + 90) % 360)}><RotateCw className="size-4" aria-hidden="true" /> Rotate right</Button>
            <Button type="button" size="sm" variant="outline" className="cursor-pointer gap-1.5" onClick={() => setFlip((f) => !f)} aria-pressed={flip}><FlipHorizontal2 className="size-4" aria-hidden="true" /> Flip</Button>
            <Button type="button" size="sm" variant="ghost" className="ml-auto cursor-pointer gap-1.5" onClick={reset}><Undo2 className="size-4" aria-hidden="true" /> Reset</Button>
          </div>
          {filterOk && (
            <div className="space-y-2 border-t border-border pt-3">
              <Slider label="Brightness" value={bright} min={50} max={150} step={1} onChange={setBright} />
              <Slider label="Contrast" value={contrast} min={50} max={150} step={1} onChange={setContrast} />
            </div>
          )}
        </div>

        <div className="flex gap-3 pt-1">
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" disabled={saving} onClick={onCancel}>Cancel</Button>
          <Button type="button" className="flex-1 cursor-pointer" disabled={!img || saving} onClick={save}>{saving ? "Preparing…" : "Use this photo"}</Button>
        </div>
      </div>
    </FormModal>
  );
}
