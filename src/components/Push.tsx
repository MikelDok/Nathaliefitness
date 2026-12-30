"use client";

// Avisos push: tarjeta discreta (Inicio y Resumen del panel) mientras
// no estén activados, y bloque de ajustes (Perfil y panel) con activar,
// desactivar, aviso de prueba e interruptores por tipo (PushPrefs). Lógica
// en src/lib/push.ts.

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Smartphone } from "lucide-react";
import PushPrefs from "@/components/PushPrefs";
import { ICON } from "@/components/ui";
import { isSnoozed as installSnoozed } from "@/lib/install";
import { pushSnoozed, snoozePush, usePush, type PushStatus } from "@/lib/push";

/** De qué se avisa (el contenido nunca sale en el aviso). */
const what = (coach: boolean) => (coach
  ? "mensajes, revisiones, clientas nuevas, cumpleaños y cuotas"
  : "mensajes, dieta o entreno nuevos, citas y revisiones");

/** Texto para los casos en que no hay botón. */
function Unavailable({ status }: { status: PushStatus }) {
  if (status === "ios-install") {
    return (
      <p className="flex items-start gap-2 text-sm text-muted">
        <Smartphone size={18} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
        <span>Añade la app a tu pantalla de inicio para recibir avisos. Después ábrela desde el icono y actívalos aquí.</span>
      </p>
    );
  }
  if (status === "ios-old") return <p className="text-sm text-muted">Para recibir avisos necesitas iOS 16.4 o posterior.</p>;
  if (status === "denied") {
    return <p className="text-sm text-muted">Has bloqueado los avisos. Actívalos en los ajustes del móvil (Notificaciones → NEA) o del navegador.</p>;
  }
  if (status === "unsupported") return <p className="text-sm text-muted">Este navegador no admite avisos.</p>;
  return null;
}

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  return (
    <p role="status" className={`text-xs ${note?.ok ? "text-ok" : "text-danger"}`}>{note?.text ?? ""}</p>
  );
}

/** Ajustes de avisos de este dispositivo (Perfil de la clienta y panel de la coach). */
export function PushSettings({ coach = false }: { coach?: boolean }) {
  return (
    <div className="space-y-5">
      <PushDevice coach={coach} />
      <PushPrefs coach={coach} />
    </div>
  );
}

/** Activar o desactivar en este dispositivo (también en la bienvenida). */
export function PushDevice({ coach = false }: { coach?: boolean }) {
  const p = usePush();
  if (p.status === "loading") return <p className="text-sm text-muted">Comprobando…</p>;

  return (
    <div className="space-y-3">
      {p.status === "on" ? (
        <>
          <p className="flex items-center gap-2 text-sm">
            <BellRing size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-accent" />
            Activados en este dispositivo
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={p.test} disabled={p.busy} className="chip">Enviar aviso de prueba</button>
            <button onClick={p.disable} disabled={p.busy} className="chip gap-1.5">
              <BellOff size={14} strokeWidth={2} aria-hidden /> Desactivar
            </button>
          </div>
        </>
      ) : p.status === "off" ? (
        <>
          <p className="text-sm text-muted">
            Te avisamos de {what(coach)}, sin mostrar el contenido.
          </p>
          <button onClick={p.enable} disabled={p.busy} className="btn-primary">
            <Bell size={18} strokeWidth={2} aria-hidden /> {p.busy ? "Activando…" : "Activar avisos"}
          </button>
        </>
      ) : (
        <Unavailable status={p.status} />
      )}
      {p.note && <Note note={p.note} />}
    </div>
  );
}

/** Fila de Perfil "Avisos". */
export function PushRow() {
  return (
    <li className="py-3.5">
      <p className="flex items-center gap-3 text-sm">
        <Bell {...ICON} className="shrink-0 text-muted" />
        <span>Avisos</span>
      </p>
      <div className="mt-3 pl-8"><PushSettings /></div>
    </li>
  );
}

/**
 * Tarjeta discreta mientras no estén activados (Inicio y Resumen del panel).
 * En un iPhone sin instalar solo sale si la tarjeta de instalar no está ya a la vista.
 */
export function PushCard({ coach = false }: { coach?: boolean }) {
  const p = usePush();
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(pushSnoozed()), []);

  const show = p.status === "off" || (p.status === "ios-install" && installSnoozed());
  if (hidden || !show) return null;

  return (
    <section className="card space-y-3" aria-labelledby="push-title">
      <div className="flex items-start gap-3">
        <Bell {...ICON} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0">
          <h2 id="push-title" className="font-display text-xl font-bold uppercase leading-tight tracking-[-0.01em]">
            Activa los avisos
          </h2>
          <p className="mt-1 text-sm text-muted">Entérate de {what(coach)}, sin mostrar el contenido.</p>
        </div>
      </div>
      {p.status === "off" ? (
        <button onClick={p.enable} disabled={p.busy} className="btn-primary w-full">
          {p.busy ? "Activando…" : "Activar avisos"}
        </button>
      ) : (
        <Unavailable status={p.status} />
      )}
      {p.note && <Note note={p.note} />}
      <button onClick={() => { snoozePush(); setHidden(true); }} className="min-h-11 w-full text-sm text-muted">
        Ahora no
      </button>
    </section>
  );
}
