"use client";

// Registrar o corregir un pago (ficha de la clienta y apartado Pagos). La
// próxima renovación la mueve la base (trigger de la 0032), en el mismo paso.

import { useState } from "react";
import {
  MAX_AMOUNT, METHODS, amountField, coverage, fmtDay, type Billing, type Method, type Payment,
} from "@/lib/billing";
import { addDays, localDay, parseLocalDay } from "@/lib/dates";
import { parseNum } from "@/lib/numbers";
import { getSupabase } from "@/lib/supabase";

/** Etiqueta pequeña encima de un campo. */
export function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 text-xs text-muted">
      {label}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

export default function PaymentForm({ clientId, billing, payment, onDone, onCancel }: {
  clientId: string; billing: Billing | null; /** el que se corrige; sin él, uno nuevo */ payment?: Payment;
  onDone: () => void; onCancel: () => void;
}) {
  const today = localDay();
  const proposed = !payment && billing ? coverage(billing, billing.next_due ?? today) : null;
  const [paidOn, setPaidOn] = useState(payment?.paid_on ?? today);
  const [amount, setAmount] = useState(payment ? amountField(payment.amount) : billing ? amountField(billing.amount) : "");
  const [method, setMethod] = useState<Method>(payment?.method ?? billing?.method ?? "bizum");
  const [from, setFrom] = useState(payment ? payment.covers_from ?? "" : proposed?.from ?? "");
  const [to, setTo] = useState(payment ? payment.covers_to ?? "" : proposed?.to ?? "");
  const [note, setNote] = useState(payment?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function changeFrom(day: string) {
    setFrom(day);
    const c = day && billing ? coverage(billing, day) : null;
    if (c) setTo(c.to); // el final se recalcula; se puede corregir después
  }

  // lo mismo que hará la base al registrar: nunca hacia atrás
  const after = !payment && billing && billing.period !== "puntual" && to ? localDay(addDays(parseLocalDay(to), 1)) : null;
  const next = after && billing?.next_due && billing.next_due > after ? billing.next_due : after;

  async function save() {
    setErr(null);
    const n = parseNum(amount, 2);
    if (n == null || Number.isNaN(n) || n <= 0 || n > MAX_AMOUNT) { setErr("Revisa el importe, p. ej. 59,90."); return; }
    if (!paidOn) { setErr("Pon la fecha del pago."); return; }
    if (paidOn > today) { setErr("La fecha del pago no puede ser futura."); return; }
    if (!from !== !to) { setErr("El periodo necesita las dos fechas (o ninguna)."); return; }
    if (from && to < from) { setErr("El periodo termina antes de empezar."); return; }
    const sb = getSupabase();
    if (!sb) return;
    const row = { paid_on: paidOn, amount: n, method, covers_from: from || null, covers_to: to || null, note: note.trim() || null };
    setBusy(true);
    // .single(): si la RLS no deja (0 filas), da error en vez de callar
    const { error } = payment
      ? await sb.from("payments").update(row).eq("id", payment.id).select("id").single()
      : await sb.from("payments").insert({ client_id: clientId, ...row }).select("id").single();
    setBusy(false);
    if (error) { console.error("[Pagos]", error); setErr("No se pudo guardar el pago. Inténtalo de nuevo."); return; }
    onDone();
  }

  return (
    <div className="card space-y-3">
      <p className="eyebrow">{payment ? "Corregir pago" : "Registrar pago"}</p>
      <div className="grid grid-cols-2 gap-2">
        <Labeled label="Fecha del pago">
          <input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} className="field bg-raised" />
        </Labeled>
        <Labeled label="Importe (€)">
          <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className="field bg-raised" />
        </Labeled>
        <Labeled label="Cubre desde">
          <input type="date" value={from} onChange={(e) => changeFrom(e.target.value)} className="field bg-raised" />
        </Labeled>
        <Labeled label="Hasta (incluido)">
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="field bg-raised" />
        </Labeled>
      </div>
      <Labeled label="Método">
        <select value={method} onChange={(e) => setMethod(e.target.value as Method)} className="field bg-raised">
          {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Labeled>
      <Labeled label="Nota (opcional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} className="field bg-raised" />
      </Labeled>
      {next && <p className="text-xs text-muted">Próxima renovación: <span className="text-ink">{fmtDay(next)}</span></p>}
      {err && <p role="alert" className="text-xs text-danger">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={save} disabled={busy} className="btn-primary">{busy ? "Guardando…" : payment ? "Guardar cambios" : "Registrar pago"}</button>
        <button onClick={onCancel} disabled={busy} className="chip min-h-11 bg-raised text-ink">Cancelar</button>
      </div>
    </div>
  );
}
