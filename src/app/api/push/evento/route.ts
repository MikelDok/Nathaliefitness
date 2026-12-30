// Avisos por evento: el trigger push_on_event (0034) llama aquí con pg_net
// con el tipo y el id. Autenticado con PUSH_WEBHOOK_SECRET.

import { checkSecret } from "@/lib/pushServer";
import { eventStore, isEventKind, notifyEvent } from "@/lib/pushEvents";
import { pushEnv } from "@/lib/pushEnv";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!checkSecret(request.headers.get("authorization"), process.env.PUSH_WEBHOOK_SECRET)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const env = pushEnv();
  if (!env) return Response.json({ error: "Avisos sin configurar" }, { status: 503 });

  let body: { kind?: unknown; id?: unknown } | null = null;
  try { body = await request.json(); } catch { /* cuerpo no válido */ }
  const kind = body?.kind, id = String(body?.id ?? "");
  if (!isEventKind(kind) || !/^[0-9a-f-]{36}$/i.test(id)) {
    return Response.json({ error: "Evento no válido" }, { status: 400 });
  }
  return Response.json(await notifyEvent(eventStore(env.db), env.send, kind, id));
}
