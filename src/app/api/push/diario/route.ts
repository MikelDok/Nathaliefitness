// Avisos diarios (revisión, cumpleaños y cuotas): pg_cron llama aquí a las
// 9:00 de Madrid (push_daily, 0034). Autenticado con PUSH_WEBHOOK_SECRET.

import { checkSecret } from "@/lib/pushServer";
import { eventStore, runDaily } from "@/lib/pushEvents";
import { pushEnv } from "@/lib/pushEnv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!checkSecret(request.headers.get("authorization"), process.env.PUSH_WEBHOOK_SECRET)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const env = pushEnv();
  if (!env) return Response.json({ error: "Avisos sin configurar" }, { status: 503 });
  try {
    return Response.json(await runDaily(eventStore(env.db), env.send));
  } catch (e) {
    console.error("[push] aviso diario:", (e as Error).message);
    return Response.json({ error: "No se pudieron leer los datos" }, { status: 500 });
  }
}
