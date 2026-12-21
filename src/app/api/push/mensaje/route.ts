// Webhook de la base de datos: el trigger messages_push (0024) llama aquí
// con pg_net al insertar un mensaje. Autenticado con PUSH_WEBHOOK_SECRET.

import { checkSecret, notifyMessage, supabaseStore } from "@/lib/pushServer";
import { pushEnv } from "@/lib/pushEnv";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!checkSecret(request.headers.get("authorization"), process.env.PUSH_WEBHOOK_SECRET)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const env = pushEnv();
  if (!env) return Response.json({ error: "Avisos sin configurar" }, { status: 503 });

  let id = "";
  try { id = String((await request.json())?.message_id || ""); } catch { /* cuerpo no válido */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "message_id no válido" }, { status: 400 });

  const r = await notifyMessage(supabaseStore(env.db), env.send, id);
  return Response.json(r);
}
