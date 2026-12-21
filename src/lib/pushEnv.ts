// Configuración del envío push. SOLO servidor: lo importan las rutas
// /api/push/*. Los secretos (service role, clave VAPID privada y secreto
// del webhook) son variables de servidor, nunca NEXT_PUBLIC_.

import webpush from "web-push";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Sender } from "@/lib/pushServer";

export type PushEnv = { db: SupabaseClient; send: Sender };

/** null si falta alguna variable (la ruta responde 503 y lo dice en el log). */
export function pushEnv(): PushEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  const missing = Object.entries({
    NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: service,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: subject,
  }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error("[push] faltan variables de entorno:", missing.join(", "));
    return null;
  }
  const db = createClient(url!, service!, { auth: { persistSession: false, autoRefreshToken: false } });
  const vapidDetails = { subject: subject!, publicKey: pub!, privateKey: priv! };
  const send: Sender = (s, payload) => webpush.sendNotification(
    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
    payload,
    // 24 h en el servicio push si el móvil está apagado; alta prioridad (chat)
    { vapidDetails, TTL: 60 * 60 * 24, urgency: "high" },
  );
  return { db, send };
}
