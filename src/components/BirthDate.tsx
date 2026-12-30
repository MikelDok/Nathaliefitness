"use client";

// Fecha de nacimiento (0034). Sin clientId, la clienta edita la suya en
// Perfil; con clientId, la coach la de su clienta en la ficha (RPC).

import { useEffect, useState } from "react";
import { Cake, ChevronRight } from "lucide-react";
import { ICON } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { fmtBirth, validBirth } from "@/lib/birthday";
import { localDay } from "@/lib/dates";

export default function BirthDate({ clientId }: { clientId?: string }) {
  const [uid, setUid] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setReady(true); return; }
    (async () => {
      const id = clientId ?? (await sb.auth.getSession()).data.session?.user.id;
      if (!id) return;
      const { data, error } = await sb.from("profiles").select("birth_date").eq("id", id).maybeSingle();
      if (error) { console.error("[Nacimiento]", error); return; } // sin la 0034 no sale
      const b = (data as { birth_date: string | null } | null)?.birth_date ?? "";
      setUid(id); setSaved(b); setDraft(b); setReady(true);
    })();
  }, [clientId]);

  async function save() {
    if (draft && !validBirth(draft, localDay())) { setMsg({ ok: false, text: "Revisa la fecha." }); return; }
    setMsg(null);
    const sb = getSupabase();
    if (sb && uid) {
      setBusy(true);
      const { error } = clientId
        ? await sb.rpc("set_birth_date", { p_client_id: clientId, p_date: draft || null })
        : await sb.from("profiles").update({ birth_date: draft || null }).eq("id", uid);
      setBusy(false);
      if (error) { console.error("[Nacimiento]", error); setMsg({ ok: false, text: "No se pudo guardar. Inténtalo de nuevo." }); return; }
    }
    setSaved(draft);
    setMsg({ ok: true, text: draft ? "Guardada." : "Quitada." });
  }

  if (!ready) return null;
  return (
    <div className={clientId ? "border-y border-line" : ""}>
      <button onClick={() => { setOpen((o) => !o); setMsg(null); }} aria-expanded={open}
        className="flex w-full items-center gap-3 py-3.5 text-left text-sm">
        <Cake {...ICON} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          Fecha de nacimiento
          {!open && <span className="block text-xs text-muted">{saved ? fmtBirth(saved) : "Sin indicar"}</span>}
        </span>
        <ChevronRight {...ICON} className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="space-y-2 pb-4">
          <div className="flex items-center gap-3">
            <input type="date" aria-label="Fecha de nacimiento" value={draft} min="1900-01-01" max={localDay()}
              onChange={(e) => setDraft(e.target.value)} className="field min-w-0 flex-1" />
            <button onClick={save} disabled={busy || draft === saved} className="btn-primary min-h-10 px-5 text-[13px]">
              {busy ? "Guardando…" : "Guardar"}
            </button>
          </div>
          {!clientId && <p className="text-xs text-muted">Opcional. La ve tu entrenadora.</p>}
          {msg && <p role="status" className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
        </div>
      )}
    </div>
  );
}
