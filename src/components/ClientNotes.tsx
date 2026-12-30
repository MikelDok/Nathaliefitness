"use client";

// Notas privadas de la coach sobre una clienta (client_notes): la nota libre y
// los apartados de la 0031. La clienta no puede leer nada de esto (RLS).

import { useState } from "react";
import { AlertTriangle, Lock } from "lucide-react";
import { getSupabase } from "@/lib/supabase";

/** Fila de client_notes leída con select("*"): sin la 0031 solo trae `body`. */
export type NotesRow = Partial<Record<NoteKey, string | null>>;
type NoteKey = "allergies" | "disliked_foods" | "wanted_foods" | "exercise_prefs" | "body";

const FIELDS: { key: NoteKey; label: string; placeholder: string; rows: number }[] = [
  { key: "allergies", label: "Alergias e intolerancias", placeholder: "P. ej. lactosa, frutos secos…", rows: 2 },
  { key: "disliked_foods", label: "Alimentos que no le gustan", placeholder: "P. ej. coliflor, hígado…", rows: 2 },
  { key: "wanted_foods", label: "Alimentos que quiere introducir", placeholder: "P. ej. legumbres, pescado azul…", rows: 2 },
  { key: "exercise_prefs", label: "Preferencias sobre ejercicios", placeholder: "P. ej. prefiere mancuernas, nada de saltos…", rows: 2 },
  { key: "body", label: "Otras notas", placeholder: "Lesiones, cosas a vigilar…", rows: 5 },
];

/** Aviso visible de alergias (ficha y editor de su plan). Sin texto, nada. */
export function AllergyNotice({ text, fromClient }: { text: string | null | undefined; /** las del cuestionario */ fromClient?: string | null }) {
  const mine = text?.trim(), hers = fromClient?.trim();
  if (!mine && !hers) return null;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-danger/15 p-3 text-sm text-danger">
      <AlertTriangle size={18} strokeWidth={2} aria-hidden className="mt-px shrink-0" />
      <span className="min-w-0 whitespace-pre-line break-words">
        {mine && <span className="block"><strong>Alergias:</strong> {mine}</span>}
        {hers && <span className="block"><strong>Alergias según la clienta:</strong> {hers}</span>}
      </span>
    </p>
  );
}

/** `saved`: lo que hay en la base; null si no se pudo leer (entonces no se deja escribir encima). */
export default function ClientNotes({ clientId, saved, fromClient, onSaved }: {
  clientId: string; saved: NotesRow | null; /** lo que puso ella en el cuestionario (0035) */ fromClient?: NotesRow | null; onSaved: (changed: NotesRow) => void;
}) {
  const [draft, setDraft] = useState<NotesRow>({});
  const [msg, setMsg] = useState<{ key: NoteKey; ok: boolean } | null>(null);

  /** Guarda un apartado al salir del campo, sin tocar los demás. */
  async function save(key: NoteKey) {
    const text = draft[key];
    if (text == null || text === (saved?.[key] ?? "")) return;
    const sb = getSupabase();
    if (!sb) return;
    setMsg(null);
    const { error } = await sb.from("client_notes").upsert(
      { client_id: clientId, [key]: text, updated_at: new Date().toISOString() },
      { onConflict: "client_id" },
    );
    if (error) console.error("[Notas]", error);
    else onSaved({ [key]: text });
    setMsg({ key, ok: !error });
  }

  return (
    <section>
      <p className="eyebrow flex items-center gap-1.5 border-b border-line pb-2">
        <Lock size={14} strokeWidth={2} aria-hidden /> Notas privadas
      </p>
      <p className="mt-2 text-[11px] text-muted">Solo tú ves estas notas. Se guardan al salir de cada campo.</p>
      {!saved && <p className="mt-3 text-xs text-danger">No se pudieron cargar las notas. Recarga la página.</p>}
      <div className="mt-3 space-y-4">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`note-${f.key}`} className="flex items-baseline justify-between gap-3 text-xs text-muted">
              {f.label}
              {msg?.key === f.key && (
                <span role="status" className={msg.ok ? "text-ok" : "text-danger"}>{msg.ok ? "Guardado." : "No se pudo guardar."}</span>
              )}
            </label>
            <textarea id={`note-${f.key}`} rows={f.rows} disabled={!saved} placeholder={f.placeholder}
              value={draft[f.key] ?? saved?.[f.key] ?? ""}
              onChange={(e) => { setDraft((d) => ({ ...d, [f.key]: e.target.value })); setMsg(null); }}
              onBlur={() => save(f.key)}
              className="field mt-1" />
            {fromClient?.[f.key]?.trim() && (
              <p className="mt-1.5 whitespace-pre-line break-words border-l-2 border-accent pl-3 text-sm">
                <span className="block text-xs text-muted">Según la clienta</span>
                {fromClient[f.key]!.trim()}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
