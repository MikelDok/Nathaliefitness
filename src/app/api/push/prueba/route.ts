// "Enviar aviso de prueba": a todos los dispositivos de quien lo pide.
// Autenticado con el token de sesión de Supabase de la usuaria.

import { sendToUser, supabaseStore, testPayload } from "@/lib/pushServer";
import { pushEnv } from "@/lib/pushEnv";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const env = pushEnv();
  if (!env) return Response.json({ error: "Avisos sin configurar" }, { status: 503 });

  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  const { data, error } = token ? await env.db.auth.getUser(token) : { data: null, error: true };
  const uid = data?.user?.id;
  if (error || !uid) return Response.json({ error: "No autorizado" }, { status: 401 });

  const r = await sendToUser(supabaseStore(env.db), env.send, uid, testPayload());
  return Response.json(r);
}
