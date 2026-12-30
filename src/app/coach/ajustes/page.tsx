"use client";

// Ajustes de la calculadora nutricional (nutrition_config, 0035). Guardar
// recalcula los cálculos automáticos (lo hace la base), nunca lo asignado.

import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { useConfirm } from "@/lib/useConfirm";
import { CONFIG_GROUPS, CONFIG_KEYS, readConfig } from "@/lib/needs";

const toText = (n: number) => String(n).replace(".", ",");

export default function Ajustes() {
  const [text, setText] = useState<Record<string, string> | null>(null);
  const [uid, setUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const reset = useConfirm();

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) { setMsg({ ok: false, text: "En la demo no hay ajustes." }); return; }
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return;
    setUid(u.user.id);
    const read = () => sb.from("nutrition_config").select("*").eq("coach_id", u.user!.id).maybeSingle();
    let { data, error } = await read();
    if (!error && !data) { // coach nueva: se crea con los valores por defecto
      ({ error } = await sb.from("nutrition_config").insert({ coach_id: u.user.id }));
      if (!error) ({ data, error } = await read());
    }
    if (error || !data) { console.error("[Ajustes]", error); setMsg({ ok: false, text: "No se pudieron leer los ajustes (¿falta la migración 0035?)." }); return; }
    setText(Object.fromEntries(CONFIG_KEYS.map((k) => [k, toText(data[k])])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    const r = readConfig(text!);
    if ("error" in r) { setMsg({ ok: false, text: r.error }); return; }
    setBusy(true); setMsg(null);
    const { error } = await getSupabase()!.from("nutrition_config")
      .update({ ...r.values, updated_at: new Date().toISOString() }).eq("coach_id", uid).select("coach_id").single();
    if (error) console.error("[Ajustes]", error);
    setBusy(false);
    setMsg(error ? { ok: false, text: "No se pudo guardar. Inténtalo de nuevo." }
      : { ok: true, text: "Guardado. Los cálculos automáticos se han actualizado; las planificaciones asignadas no cambian." });
  }

  async function restore() {
    if (!reset.confirm("todo")) return;
    setBusy(true); setMsg(null);
    const { error } = await getSupabase()!.rpc("reset_nutrition_config");
    if (error) console.error("[Ajustes]", error); else await load();
    setBusy(false);
    setMsg(error ? { ok: false, text: "No se pudo restaurar." } : { ok: true, text: "Valores por defecto restaurados y cálculos actualizados." });
  }

  return (
    <main className="space-y-7">
      <PageHeader eyebrow="Panel" title="Ajustes">
        Con estos valores se calculan las necesidades nutricionales de tus clientas.
      </PageHeader>
      {text && (
        <>
          <div className="grid gap-x-10 gap-y-7 lg:grid-cols-2">
            {CONFIG_GROUPS.map((g) => (
              <fieldset key={g.title} className="min-w-0">
                <legend className="eyebrow">{g.title}</legend>
                <div className={`mt-2 grid gap-2 ${g.cols === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                  {g.fields.map((f) => (
                    <label key={f.key} className="min-w-0 text-xs text-muted">{f.label}
                      <input type="text" value={text[f.key]} aria-label={`${g.title}: ${f.label}`}
                        inputMode={/^(loss|keep|gain|recomp|bmr_(fe)?male)/.test(f.key) ? "text" : "decimal"}
                        onChange={(e) => { setText({ ...text, [f.key]: e.target.value }); setMsg(null); }}
                        className="field figure mt-1 px-2 text-center text-base" />
                    </label>
                  ))}
                </div>
                {g.note && <p className="mt-2 text-xs text-muted">{g.note}</p>}
              </fieldset>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={save} disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar ajustes"}</button>
            <button onClick={restore} disabled={busy} className={`chip min-h-11 gap-1.5 bg-surface ${reset.pending ? "text-danger" : "text-ink"}`}>
              <RotateCcw size={16} strokeWidth={1.75} aria-hidden />
              {reset.pending ? "¿Restaurar? Toca otra vez" : "Restaurar valores por defecto"}
            </button>
          </div>
        </>
      )}
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </main>
  );
}
