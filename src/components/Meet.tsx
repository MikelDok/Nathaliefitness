"use client";

// Google Meet: botón para entrar en la videollamada de una cita (clienta y
// coach) y enlace fijo de la coach (en el Resumen del panel).

import { useEffect, useState } from "react";
import { Video } from "lucide-react";
import type { Appointment } from "@/lib/agenda";
import { MEET_ERROR, canJoin, isMeetUrl, meetLink } from "@/lib/meet";
import { getSupabase } from "@/lib/supabase";

/** Solo sale con enlace, desde 15 min antes hasta el final; aparece y se va sin recargar. */
export function JoinCall({ appointment: a, fixed }: { appointment: Appointment; fixed: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  const url = meetLink(a, fixed);

  useEffect(() => {
    if (!url) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick); // el móvil para el reloj en segundo plano
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [url]);

  if (!url || !canJoin(a, now)) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="btn-primary mt-3 gap-2">
      <Video size={18} strokeWidth={1.75} aria-hidden /> Unirse a la videollamada
    </a>
  );
}

/** Enlace fijo de la coach: vale para todas las videollamadas que no lleven uno propio. */
export function MeetSettings() {
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    sb.rpc("coach_meet_url").then(({ data, error }) => {
      if (error) { console.error("[Meet]", error); setMsg({ text: "No disponible (¿falta la migración 0031?).", ok: false }); return; }
      setUrl(data ?? ""); setSaved(data ?? "");
      setReady(true);
    });
  }, []);

  async function save() {
    const text = url.trim();
    if (text && !isMeetUrl(text)) { setMsg({ text: MEET_ERROR, ok: false }); return; }
    const sb = getSupabase();
    if (!sb) return;
    setMsg(null); setBusy(true);
    const { error } = await sb.rpc("set_meet_url", { p_url: text });
    setBusy(false);
    if (error) { console.error("[Meet]", error); setMsg({ text: "No se pudo guardar.", ok: false }); return; }
    setUrl(text); setSaved(text);
    setMsg({ text: text ? "Enlace guardado." : "Enlace quitado.", ok: true });
  }

  return (
    <div className="space-y-2">
      <label htmlFor="meet-url" className="block text-xs text-muted">Tu enlace fijo de Google Meet (opcional)</label>
      <div className="flex gap-2">
        <input id="meet-url" type="url" value={url} disabled={!ready} placeholder="https://meet.google.com/…"
          onChange={(e) => { setUrl(e.target.value); setMsg(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
          className="field min-w-0 flex-1" />
        <button onClick={save} disabled={!ready || busy || url.trim() === saved} className="btn-primary shrink-0 disabled:opacity-60">
          Guardar
        </button>
      </div>
      <p role="status" className={`text-[11px] ${!msg ? "text-muted" : msg.ok ? "text-ok" : "text-danger"}`}>
        {msg?.text ?? "Se usa en las citas de tipo videollamada. En cada cita puedes poner otro distinto."}
      </p>
    </div>
  );
}
