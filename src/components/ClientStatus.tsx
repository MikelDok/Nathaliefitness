"use client";

// Estado de la clienta en su ficha: activa, pausada o finalizada, con su
// historial (0032). Es solo para la coach: no cambia el acceso a la app.

import { useCallback, useEffect, useState } from "react";
import { Pencil, UserCheck } from "lucide-react";
import DeleteButton from "@/components/DeleteButton";
import { Labeled } from "@/components/PaymentForm";
import { ICON, chip } from "@/components/ui";
import { STATUSES, STATUS_SELECT, fmtDay, labelOf, sortChanges, type Status, type StatusChange } from "@/lib/billing";
import { localDay } from "@/lib/dates";
import { deleteRow } from "@/lib/deleteRow";
import { getSupabase } from "@/lib/supabase";
import { useConfirm } from "@/lib/useConfirm";

const TONE: Record<Status, string> = { activa: "bg-ok/15 text-ok", pausada: "bg-accent/15 text-accent", finalizada: "bg-surface text-muted" };

/** Etiqueta pequeña con el estado. */
export function StatusChip({ status }: { status: Status }) {
  return <span className={`chip min-h-6 shrink-0 px-2.5 text-[10px] ${TONE[status]}`}>{labelOf(STATUSES, status)}</span>;
}

type Draft = { /** cambio que se corrige; null = nuevo */ id: string | null; status: Status; day: string; reason: string; /** renovación al reactivar */ nextDue: string };

export default function ClientStatus({ clientId }: { clientId: string }) {
  const [changes, setChanges] = useState<StatusChange[] | null>(null);
  const [nextDue, setNextDue] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const del = useConfirm();

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const [{ data, error }, { data: b }] = await Promise.all([
      sb.from("client_status_log").select(STATUS_SELECT).eq("client_id", clientId),
      sb.from("client_billing").select("next_due").eq("client_id", clientId).maybeSingle(),
    ]);
    if (error) { console.error("[Estado]", error); setFailed(true); return; }
    setChanges(sortChanges(data as StatusChange[]));
    setNextDue(b?.next_due ?? null);
  }, [clientId]);
  useEffect(() => { void load(); }, [load]);

  if (!changes) {
    return failed ? <p className="text-xs text-danger">No se pudo leer el estado de la clienta (¿falta la migración 0032?).</p> : null;
  }

  const current: Status = changes[0]?.status ?? "activa";
  const today = localDay();
  // al volver de una pausa, la renovación antigua saldría como vencida: se pide la nueva
  const askDue = !!draft && !draft.id && draft.status === "activa" && current !== "activa" && !!nextDue;

  function start() {
    setMsg(null);
    setDraft({
      id: null, status: current === "activa" ? "pausada" : "activa", day: today, reason: "",
      nextDue: nextDue && nextDue > today ? nextDue : today,
    });
  }

  async function save() {
    if (!draft) return;
    setMsg(null);
    if (!draft.day || draft.day > today) { setMsg("La fecha no puede quedar vacía ni ser futura."); return; }
    if (askDue && !draft.nextDue) { setMsg("Pon la próxima renovación."); return; }
    const sb = getSupabase();
    if (!sb) return;
    const row = { status: draft.status, changed_on: draft.day, reason: draft.reason.trim() || null };
    setBusy(true);
    // primero la renovación: si falla, el estado no ha cambiado y se puede reintentar
    const due = askDue
      ? await sb.from("client_billing").update({ next_due: draft.nextDue, updated_at: new Date().toISOString() })
        .eq("client_id", clientId).select("client_id").single()
      : { error: null };
    const { error } = due.error ? due : draft.id
      ? await sb.from("client_status_log").update(row).eq("id", draft.id).select("id").single()
      : await sb.from("client_status_log").insert({ client_id: clientId, ...row }).select("id").single();
    setBusy(false);
    if (error) { console.error("[Estado]", error); setMsg("No se pudo guardar el cambio. Inténtalo de nuevo."); return; }
    setDraft(null);
    void load();
  }

  async function remove(c: StatusChange) {
    if (!del.confirm(c.id)) return;
    const sb = getSupabase();
    if (!sb) return;
    setMsg(await deleteRow(sb, "client_status_log", c.id));
    void load();
  }

  return (
    <section className="space-y-3">
      <div className="flex min-h-9 items-center gap-3 border-b border-line pb-2">
        <p className="eyebrow flex flex-1 items-center gap-1.5">
          <UserCheck size={14} strokeWidth={2} aria-hidden /> Estado
        </p>
        <StatusChip status={current} />
        {!draft && <button onClick={start} className="chip bg-surface text-ink">Cambiar</button>}
      </div>

      {draft && (
        <div className="card space-y-3">
          <p className="eyebrow">{draft.id ? "Corregir cambio" : "Cambiar estado"}</p>
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Estado">
            {STATUSES.map((s) => (
              <button key={s.value} role="radio" aria-checked={draft.status === s.value}
                onClick={() => setDraft({ ...draft, status: s.value })} className={chip(draft.status === s.value)}>
                {s.label}
              </button>
            ))}
          </div>
          <Labeled label="Fecha">
            <input type="date" value={draft.day} max={today} onChange={(e) => setDraft({ ...draft, day: e.target.value })} className="field bg-raised" />
          </Labeled>
          <Labeled label="Motivo (opcional)">
            <input value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} className="field bg-raised" />
          </Labeled>
          {askDue && (
            <Labeled label="Próxima renovación de su cuota">
              <input type="date" value={draft.nextDue} onChange={(e) => setDraft({ ...draft, nextDue: e.target.value })} className="field bg-raised" />
            </Labeled>
          )}
          <p className="text-[11px] text-muted">
            Pausada o finalizada no genera vencimientos. Su acceso a la app no cambia.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={save} disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar"}</button>
            <button onClick={() => { setDraft(null); setMsg(null); }} disabled={busy} className="chip min-h-11 bg-raised text-ink">Cancelar</button>
          </div>
        </div>
      )}
      {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}

      <ul className="divide-y divide-line" aria-label="Historial de estados">
        {changes.map((c) => (
          <li key={c.id} className="flex items-center gap-1 py-2">
            <p className="min-w-0 flex-1 text-sm">
              {labelOf(STATUSES, c.status)} <span className="text-xs text-muted">· {fmtDay(c.changed_on)}</span>
              {c.reason && <span className="block break-words text-xs text-muted">{c.reason}</span>}
            </p>
            <button onClick={() => { setMsg(null); setDraft({ id: c.id, status: c.status, day: c.changed_on, reason: c.reason ?? "", nextDue: "" }); }}
              aria-label={`Corregir ${labelOf(STATUSES, c.status)} del ${fmtDay(c.changed_on)}`} title="Corregir"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink">
              <Pencil {...ICON} />
            </button>
            {changes.length > 1 && (
              <DeleteButton armed={del.pending === c.id} onClick={() => remove(c)}
                label={`Borrar ${labelOf(STATUSES, c.status)} del ${fmtDay(c.changed_on)}`} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
