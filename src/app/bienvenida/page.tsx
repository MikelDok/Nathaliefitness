"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ChevronLeft, Dumbbell, MessageCircle, Salad, TrendingUp, type LucideIcon } from "lucide-react";
import { InstallGuide } from "@/components/Install";
import { PushDevice } from "@/components/Push";
import { ICON } from "@/components/ui";
import { useInstall } from "@/lib/install";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { demo } from "@/lib/demo-data";
import {
  WELCOME_FEATURES, WELCOME_MESSAGE, WELCOME_PHOTO, WELCOME_SIGNATURE,
} from "@/lib/welcome";

const STEPS = 3;
/** Desplazamiento mínimo del dedo para cambiar de pantalla. */
const SWIPE = 50;
const ICONS: Record<(typeof WELCOME_FEATURES)[number]["key"], LucideIcon> = {
  entreno: Dumbbell, progreso: TrendingUp, comidas: Salad, chat: MessageCircle,
};

const firstName = (full: string) => full.trim().split(/\s+/)[0] || "";

/**
 * Bienvenida de la clienta: 3 pantallas a pantalla completa. Se muestra la
 * primera vez (AuthGate la envía aquí si profiles.onboarded_at está vacío) y
 * desde Perfil con ?repaso=1. Al terminar o saltar sigue el cuestionario
 * inicial (/cuestionario), que es quien marca onboarded_at.
 */
export default function Bienvenida() {
  const router = useRouter();
  const install = useInstall();
  const [ready, setReady] = useState(false);
  const [replay, setReplay] = useState(false);
  const [name, setName] = useState("");
  const [step, setStep] = useState(0);
  const [drag, setDrag] = useState(0);
  const titles = useRef<(HTMLHeadingElement | null)[]>([]);
  const touch = useRef<{ x: number; y: number; axis: "x" | "y" | null; dx: number } | null>(null);

  useEffect(() => {
    const again = new URLSearchParams(window.location.search).has("repaso");
    setReplay(again);
    if (!requireAuth) {
      setName(firstName(demo.client.name));
      setReady(true);
      return;
    }
    const sb = getSupabase();
    if (!sb) { setReady(true); return; }
    (async () => {
      const { data: s } = await sb.auth.getSession();
      const id = s.session?.user.id;
      if (!id) { router.replace("/login"); return; }
      const { data: p } = await sb.from("profiles")
        .select("role,full_name,onboarded_at").eq("id", id).maybeSingle();
      if (p?.role === "coach") { router.replace("/coach"); return; }
      if (p?.onboarded_at && !again) { router.replace("/"); return; }
      setName(firstName(p?.full_name || ""));
      setReady(true);
    })();
  }, [router]);

  // foco en el título de cada pantalla (también en la primera, al cargar)
  useEffect(() => {
    if (!ready) return;
    titles.current[step]?.focus({ preventScroll: true });
  }, [step, ready]);

  const go = (n: number) => { setStep(Math.max(0, Math.min(STEPS - 1, n))); };

  /** Saltar o terminar: sigue el cuestionario (desde Perfil, vuelve allí). */
  const finish = () => router.replace(replay ? "/perfil" : "/cuestionario");

  // ---- deslizar entre pantallas (solo gestos más horizontales que verticales) ----
  function onTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, axis: null, dx: 0 };
  }
  function onTouchMove(e: React.TouchEvent) {
    const s = touch.current;
    if (!s) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.axis && Math.abs(dx) + Math.abs(dy) > 8) s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (s.axis !== "x") return;
    // en los extremos, el arrastre ofrece resistencia
    const edge = (step === 0 && dx > 0) || (step === STEPS - 1 && dx < 0);
    s.dx = edge ? dx / 3 : dx;
    setDrag(s.dx);
  }
  function onTouchEnd() {
    const s = touch.current;
    touch.current = null;
    // se lee de la ref: el estado `drag` puede no estar al día al soltar
    if (s?.axis === "x") {
      if (s.dx <= -SWIPE) go(step + 1);
      else if (s.dx >= SWIPE) go(step - 1);
    }
    setDrag(0);
  }

  if (!ready) return null;

  const last = step === STEPS - 1;
  const offset = `calc(${-step * 100}% + ${drag}px)`;

  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col"
      style={{ paddingTop: "max(env(safe-area-inset-top), 1rem)", paddingBottom: "max(env(safe-area-inset-bottom), 1.25rem)" }}>
      {/* ---------- Barra superior ---------- */}
      <div className="flex min-h-11 items-center justify-between px-3">
        <button onClick={() => go(step - 1)}
          className={`flex min-h-11 items-center gap-1 rounded-full pl-1 pr-3 text-sm text-muted ${step === 0 ? "invisible" : ""}`}>
          <ChevronLeft {...ICON} /> Atrás
        </button>
        <button onClick={finish}
          className={`min-h-11 rounded-full px-3 text-sm text-muted ${last ? "invisible" : ""}`}>
          Saltar
        </button>
      </div>

      {/* ---------- Pantallas ---------- */}
      <div className="relative min-h-0 flex-1 overflow-hidden"
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        <div className={`flex h-full ${drag ? "" : "transition-transform duration-300 ease-out motion-reduce:transition-none"}`}
          style={{ transform: `translateX(${offset})` }}>
          {/* 1 · Hola */}
          <Panel active={step === 0}>
            <div className="flex justify-center pt-4">
              {WELCOME_PHOTO ? (
                <Image src={WELCOME_PHOTO} alt="Nathalie" width={160} height={160} priority
                  className="h-40 w-40 rounded-full object-cover" />
              ) : (
                <Image src="/logo.png" alt="NEA FITNESS" width={230} height={230} priority
                  className="logo-mark h-auto w-44" />
              )}
            </div>
            <h1 ref={(el) => { titles.current[0] = el; }} tabIndex={-1}
              className="mt-8 text-[40px] leading-none outline-none">
              Hola{name ? `, ${name}` : ""}
            </h1>
            <div className="mt-5 space-y-3 text-base leading-relaxed">
              {WELCOME_MESSAGE.map((p, i) => <p key={i}>{p}</p>)}
            </div>
            <p className="eyebrow mt-5">— {WELCOME_SIGNATURE}</p>
          </Panel>

          {/* 2 · Lo que vas a encontrar */}
          <Panel active={step === 1}>
            <p className="eyebrow pt-4">Tu app</p>
            <h1 ref={(el) => { titles.current[1] = el; }} tabIndex={-1}
              className="mt-2 text-[32px] leading-none outline-none">
              Lo que vas a encontrar
            </h1>
            <ul className="mt-6 divide-y divide-line border-y border-line">
              {WELCOME_FEATURES.map((f) => {
                const Icon = ICONS[f.key];
                return (
                  <li key={f.key} className="flex items-start gap-4 py-4">
                    <Icon {...ICON} className="mt-0.5 shrink-0 text-accent" />
                    <div className="min-w-0">
                      <p className="font-medium">{f.title}</p>
                      <p className="mt-0.5 text-sm text-muted">{f.body}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>

          {/* 3 · Instalar y activar los avisos */}
          <Panel active={step === 2}>
            <p className="eyebrow pt-4">Lo último</p>
            <h1 ref={(el) => { titles.current[2] = el; }} tabIndex={-1}
              className="mt-2 text-[32px] leading-none outline-none">
              Activa los avisos
            </h1>
            <p className="mt-3 text-base leading-relaxed">
              Así no se te pasa nada importante.
            </p>
            {install.ready && !install.installed && install.platform !== "desktop" && (
              <div className="mt-6 space-y-3">
                <p className="eyebrow">Primero, instala la app</p>
                <InstallGuide install={install} />
              </div>
            )}
            <div className="mt-6"><PushDevice /></div>
            <p className="mt-4 text-xs text-muted">Puedes elegir qué avisos recibes, o hacerlo más tarde, en Perfil.</p>
          </Panel>
        </div>
      </div>

      {/* ---------- Progreso y botón ---------- */}
      <div className="space-y-5 px-5 pt-4">
        <div className="flex justify-center gap-2" aria-hidden>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-2 rounded-full transition-all motion-reduce:transition-none ${i === step ? "w-6 bg-accent" : "w-2 bg-raised"}`} />
          ))}
        </div>
        <p className="sr-only" aria-live="polite">Paso {step + 1} de {STEPS}</p>
        <button onClick={() => (last ? finish() : go(step + 1))}
          className="btn-primary w-full">
          {last ? (replay ? "Volver a Perfil" : "Seguir con tus datos") : "Siguiente"}
        </button>
      </div>
    </main>
  );
}

/** Una pantalla de la tira. Las que no se ven son inert (ni foco ni lector). */
function Panel({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <section inert={!active} aria-hidden={!active}
      className="h-full w-full shrink-0 overflow-y-auto px-5 pb-4">
      {children}
    </section>
  );
}
