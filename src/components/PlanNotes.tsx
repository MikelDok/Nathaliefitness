"use client";

// Indicaciones generales de un programa (programs.notes) o de un plan de
// comidas (meal_plans.notes, 0027): la clienta las lee y la coach las edita.

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getSupabase } from "@/lib/supabase";

/** Lo que ve la clienta, plegado para no tapar el plan. Sin texto, nada. */
export default function PlanNotes({ text }: { text: string | null | undefined }) {
  if (!text?.trim()) return null;
  return (
    <details className="group border-y border-line py-3.5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
        Indicaciones de tu entrenadora
        <ChevronDown size={20} strokeWidth={1.75} aria-hidden
          className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-3 whitespace-pre-line text-sm text-muted">{text.trim()}</p>
    </details>
  );
}

/** Editor para los constructores de la coach. */
export function NotesEditor({ table, id }: { table: "programs" | "meal_plans"; id: string }) {
  const [text, setText] = useState("");
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setReady(true); return; }
    sb.from(table).select("notes").eq("id", id).maybeSingle().then(({ data, error }) => {
      // si no se han podido leer, no se deja guardar encima
      if (error) {
        console.error("[Indicaciones]", error);
        setMsg(table === "meal_plans" ? "No disponibles (¿falta la migración 0027?)." : "No se pudieron cargar.");
        return;
      }
      setText((data as { notes: string | null } | null)?.notes ?? "");
      setReady(true);
    });
  }, [table, id]);

  async function save() {
    setMsg(null);
    const sb = getSupabase();
    if (!sb) { setMsg("En la demo esto no se guarda."); return; }
    const { error } = await sb.from(table).update({ notes: text.trim() || null }).eq("id", id);
    if (error) console.error("[Indicaciones]", error);
    setMsg(error ? "No se pudieron guardar." : "Indicaciones guardadas.");
  }

  return (
    <section className="card space-y-3">
      <p className="eyebrow">Indicaciones para la clienta (opcional)</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} disabled={!ready}
        aria-label="Indicaciones para la clienta" placeholder="Consejos generales que valen para todo el plan"
        className="field bg-raised text-sm" />
      <button onClick={save} disabled={!ready} className="btn-primary w-full disabled:opacity-60">Guardar indicaciones</button>
      {msg && <p role="status" className="text-xs text-accent">{msg}</p>}
    </section>
  );
}
