"use client";

// Avisos push del chat en ESTE dispositivo: suscribirse, darse de baja,
// aviso de prueba y estado. Lo usan Inicio, Perfil y el panel de la coach
// (components/Push.tsx). El envío está en el servidor (src/lib/pushServer.ts).
//
// iPhone: solo con la app instalada en la pantalla de inicio (iOS 16.4+);
// en Safari normal no existe PushManager. iOS exige pedir el permiso dentro
// del toque del botón: enable() lo pide antes de cualquier otra espera.

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { detectPlatform } from "@/lib/install";

export type PushStatus =
  | "loading"
  | "unsupported"   // navegador sin push
  | "ios-install"   // iPhone sin instalar: hay que añadirla a la pantalla de inicio
  | "ios-old"       // instalada, pero iOS anterior a 16.4
  | "denied"        // bloqueados en los ajustes
  | "off"
  | "on";

const EVENT = "nea:push";            // avisa a los demás componentes de la página
const DEMO_KEY = "nea:push-demo";    // demo: "activados" sin servidor
const SNOOZE_KEY = "nea:push-snooze";
/** Solo en desarrollo: fuerza un estado para ver la interfaz ("ios-install", "denied"…). */
const DEBUG_KEY = "nea:push-debug";

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* modo privado */ }
};

function supported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Clave pública VAPID (base64url) → bytes, como pide pushManager.subscribe. */
function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  // normalmente ya lo ha registrado ServiceWorker.tsx; si no, aquí
  return (await navigator.serviceWorker.getRegistration("/"))
    ?? navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

async function currentStatus(): Promise<PushStatus> {
  const dbg = process.env.NODE_ENV === "production" ? null : read(DEBUG_KEY);
  if (dbg) return dbg as PushStatus;

  if (!supported()) {
    const p = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
    if (p === "ios-safari" || p === "ios-other") return standalone() ? "ios-old" : "ios-install";
    return "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  if (!requireAuth) return read(DEMO_KEY) === "1" ? "on" : "off";

  const sb = getSupabase();
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sb || !sub) return "off";
  // la suscripción del navegador existe, pero ¿está guardada para ESTA cuenta?
  const { data, error } = await sb.from("push_subscriptions").select("id").eq("endpoint", sub.endpoint).maybeSingle();
  return !error && data ? "on" : "off";
}

/** Se activa en este dispositivo. Llamar directamente desde el toque del botón. */
async function enable(): Promise<void> {
  // 1) permiso, lo primero (iOS lo exige dentro del gesto)
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "denied" : "dismissed");

  const reg = await registration();
  await navigator.serviceWorker.ready;
  if (!requireAuth) { write(DEMO_KEY, "1"); return; }

  const sb = getSupabase();
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!sb || !key) throw new Error("Avisos sin configurar (falta NEXT_PUBLIC_VAPID_PUBLIC_KEY).");

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  }
  const j = sub.toJSON();
  const { error } = await sb.rpc("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: j.keys?.p256dh ?? "",
    p_auth: j.keys?.auth ?? "",
    p_user_agent: navigator.userAgent,
  });
  if (error) {
    console.error("[Push] No se pudo guardar la suscripción:", error);
    throw new Error("No se pudo guardar la suscripción.");
  }
}

/** Desactiva en este dispositivo: borra la fila (si hay sesión) y la suscripción del navegador. */
export async function disableDevicePush(): Promise<void> {
  if (!requireAuth) { write(DEMO_KEY, null); return; }
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    if (error) console.error("[Push] No se pudo borrar la suscripción:", error);
  }
  await sub.unsubscribe();
}

/** Al cerrar sesión: este dispositivo deja de recibir avisos de esa cuenta. Nunca falla. */
export async function forgetDevicePush(): Promise<void> {
  try { await disableDevicePush(); } catch { /* sin conexión o sin permiso: da igual */ }
}

/** Aviso de prueba: lo manda el servidor a todos tus dispositivos (en demo, este mismo). */
async function sendTest(): Promise<number> {
  if (!requireAuth) {
    const reg = await registration();
    await reg.showNotification("Avisos activados", {
      body: "Así te llegarán los mensajes nuevos.", tag: "prueba", icon: "/icon-192.png", data: { url: "/" },
    });
    return 1;
  }
  const sb = getSupabase();
  const { data } = (await sb?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) throw new Error("Inicia sesión de nuevo.");
  const res = await fetch("/api/push/prueba", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(res.status === 503 ? "Los avisos aún no están configurados en el servidor." : "No se pudo enviar.");
  const r = (await res.json()) as { sent: number };
  return r.sent;
}

/** Cierra los avisos de una conversación (al abrir el chat ya no hacen falta). */
export async function closeNotifications(tag: string): Promise<void> {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    (await reg?.getNotifications({ tag }))?.forEach((n) => n.close());
  } catch { /* nada */ }
}

/** Tarjeta de Inicio: "Ahora no" la oculta 7 días. */
export const pushSnoozed = () => Number(read(SNOOZE_KEY) || 0) > Date.now();
export const snoozePush = () => write(SNOOZE_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000));

const MESSAGES: Record<string, string> = {
  denied: "Has bloqueado los avisos. Actívalos en los ajustes del móvil o del navegador.",
  dismissed: "No se han activado. Vuelve a intentarlo y elige «Permitir».",
};

export function usePush() {
  const [status, setStatus] = useState<PushStatus>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const sync = useCallback(async () => {
    try { setStatus(await currentStatus()); } catch { setStatus("off"); }
  }, []);

  useEffect(() => {
    void sync();
    const on = () => void sync();
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [sync]);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true); setNote(null);
    try {
      const ok = await fn();
      if (ok) setNote({ ok: true, text: ok });
    } catch (e) {
      const m = (e as Error).message;
      setNote({ ok: false, text: MESSAGES[m] ?? m ?? "Algo ha fallado." });
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event(EVENT));
    }
  };

  return {
    status, busy, note,
    // sin await antes de enable(): el permiso se pide dentro del toque
    enable: () => run(async () => { await enable(); return "Avisos activados en este dispositivo."; }),
    disable: () => run(async () => { await disableDevicePush(); return "Avisos desactivados en este dispositivo."; }),
    test: () => run(async () => {
      const n = await sendTest();
      if (n === 0) throw new Error("No hay ningún dispositivo con avisos activos.");
      return n === 1 ? "Aviso enviado. Debería llegarte en unos segundos." : `Aviso enviado a ${n} dispositivos.`;
    }),
  };
}
