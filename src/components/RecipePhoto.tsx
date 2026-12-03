"use client";

// Foto de un plato: miniatura (listas) y selector con vista previa
// (ficha de receta y formulario de comida). La foto elegida no se sube
// hasta guardar, así no quedan archivos sueltos si se cancela.

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ImagePlus, UtensilsCrossed, X } from "lucide-react";
import { preparePhoto, uploadPhoto } from "@/lib/recipes";

/** Demo: la foto se queda en memoria (la vista previa local se libera al guardar). */
const dataUrl = (f: File) => new Promise<string>((res) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f);
});

/** Miniatura cuadrada con carga diferida; sin foto, un icono. */
export function DishThumb({ url, alt, size = 48 }: { url: string | null; alt: string; size?: number }) {
  if (!url) {
    return (
      <span aria-hidden style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-xl bg-raised text-muted">
        <UtensilsCrossed size={Math.round(size * 0.4)} strokeWidth={1.75} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} width={size} height={size} loading="lazy" decoding="async"
      style={{ width: size, height: size }} className="shrink-0 rounded-xl bg-raised object-cover" />
  );
}

/**
 * Estado de la foto de un formulario: la URL guardada (`url`), o un archivo
 * nuevo ya comprimido (`file`) con su vista previa local.
 */
export function usePhotoDraft() {
  const [url, setUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // libera la vista previa local al cambiarla o al salir
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  /** Carga la foto guardada de una receta o comida (o ninguna). */
  function reset(next: string | null = null) {
    setUrl(next); setFile(null); setPreview(null); setError(null);
  }

  async function pick(raw: File) {
    setError(null); setBusy(true);
    const r = await preparePhoto(raw);
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    setFile(r.file); setPreview(URL.createObjectURL(r.file));
  }

  function clear() { setUrl(null); setFile(null); setPreview(null); setError(null); }

  /**
   * Al guardar: sube el archivo nuevo, si lo hay, y devuelve la URL final
   * (o null sin foto). `uploaded` dice si la URL es nueva (para borrarla si
   * después falla el guardado). Sin Supabase (demo), la vista previa local.
   */
  async function commit(sb: SupabaseClient | null, coachId: string):
    Promise<{ url: string | null; uploaded: boolean } | { error: string }> {
    if (!file) return { url, uploaded: false };
    if (!sb) return { url: await dataUrl(file), uploaded: false };
    setBusy(true);
    const r = await uploadPhoto(sb, coachId, file);
    setBusy(false);
    if ("error" in r) { setError(r.error); return r; }
    return { url: r.url, uploaded: true };
  }

  return { shown: preview ?? url, url, file, error, busy, reset, pick, clear, commit };
}

export type PhotoDraft = ReturnType<typeof usePhotoDraft>;

/** Selector de foto: vista previa + Subir/Cambiar + Quitar. Sirve en el móvil (cámara o galería) y en el PC. */
export function PhotoField({ draft, alt }: { draft: PhotoDraft; alt: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <DishThumb url={draft.shown} alt={alt || "Foto del plato"} size={72} />
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={() => input.current?.click()} disabled={draft.busy}
            className="chip gap-1.5 bg-raised text-ink disabled:opacity-60">
            <ImagePlus size={14} strokeWidth={1.75} aria-hidden />
            {draft.busy ? "Preparando…" : draft.shown ? "Cambiar foto" : "Subir foto"}
          </button>
          {draft.shown && (
            <button type="button" onClick={draft.clear} className="chip gap-1.5 bg-raised text-ink">
              <X size={14} strokeWidth={1.75} aria-hidden /> Quitar
            </button>
          )}
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only"
        tabIndex={-1} aria-hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void draft.pick(f); }} />
      {draft.error && <p className="text-xs text-danger">{draft.error}</p>}
    </div>
  );
}
