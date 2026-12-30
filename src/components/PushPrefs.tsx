"use client";

// Interruptores por tipo de aviso (push_muted, 0034). Valen para todos los
// dispositivos de la cuenta; el servidor los respeta al enviar.

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { CLIENT_KINDS, COACH_KINDS, type PushKind } from "@/lib/pushKinds";

export default function PushPrefs({ coach = false }: { coach?: boolean }) {
  const [uid, setUid] = useState<string | null>(null);
  const [muted, setMuted] = useState<Set<PushKind> | null>(null);
  const [busy, setBusy] = useState<PushKind | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setMuted(new Set()); return; }
    (async () => {
      const { data: s } = await sb.auth.getSession();
      const id = s.session?.user.id;
      if (!id) return;
      const { data, error } = await sb.from("push_muted").select("kind").eq("user_id", id);
      if (error) { console.error("[Avisos]", error); setErr("No se pudieron leer tus avisos."); return; }
      setUid(id);
      setMuted(new Set((data as { kind: PushKind }[]).map((r) => r.kind)));
    })();
  }, []);

  async function toggle(kind: PushKind) {
    if (!muted || busy) return;
    const off = !muted.has(kind); // pasa a estar desactivado
    const change = (add: boolean) => setMuted((m) => {
      const n = new Set(m);
      if (add) n.add(kind); else n.delete(kind);
      return n;
    });
    setErr(null);
    change(off);
    const sb = getSupabase();
    if (!sb || !uid) return; // demo
    setBusy(kind);
    const { error } = off
      ? await sb.from("push_muted").insert({ user_id: uid, kind })
      : await sb.from("push_muted").delete().eq("user_id", uid).eq("kind", kind);
    setBusy(null);
    // 23505: ya estaba desactivado desde otro dispositivo
    if (error && error.code !== "23505") {
      console.error("[Avisos]", error);
      change(!off);
      setErr("No se pudo guardar. Inténtalo de nuevo.");
    }
  }

  return (
    <div>
      {muted && (
        <>
          <p className="eyebrow">Qué avisos quieres</p>
          <ul className="mt-1 divide-y divide-line">
            {(coach ? COACH_KINDS : CLIENT_KINDS).map(({ kind, label }) => {
              const on = !muted.has(kind);
              return (
                <li key={kind}>
                  <button role="switch" aria-checked={on} onClick={() => void toggle(kind)}
                    className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm">
                    <span className="min-w-0 flex-1">{label}</span>
                    <span aria-hidden className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors motion-reduce:transition-none ${on ? "bg-ink" : "bg-raised"}`}>
                      <span className={`h-5 w-5 rounded-full transition-transform motion-reduce:transition-none ${on ? "translate-x-4 bg-bg" : "bg-muted"}`} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p role="status" className="text-xs text-danger">{err ?? ""}</p>
    </div>
  );
}
