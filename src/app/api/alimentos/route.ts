// Open Food Facts para la coach: ?q=texto (productos de España) o ?code=EAN.
// Pasa por el servidor porque el navegador no deja fijar el User-Agent que
// pide OFF. Solo coaches (token de sesión + is_coach()): no es un proxy abierto.

import { createClient } from "@supabase/supabase-js";
import { isBarcode } from "@/lib/foods";
import { OffUnavailable, offProduct, offSearch } from "@/lib/offServer";

export const dynamic = "force-dynamic";

async function isCoach(request: Request): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization") || "";
  if (!url || !key || !/^Bearer .+/.test(authorization)) return false;
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data, error } = await sb.rpc("is_coach");
  return !error && data === true;
}

export async function GET(request: Request) {
  if (!(await isCoach(request))) return Response.json({ error: "No autorizado" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") || "").trim().slice(0, 100);
  const code = (params.get("code") || "").trim();
  try {
    if (isBarcode(code)) return Response.json(await offProduct(code));
    if (q.length >= 3) return Response.json({ foods: await offSearch(q) });
    return Response.json({ error: "Escribe al menos 3 letras o un código de barras." }, { status: 400 });
  } catch (e) {
    if (e instanceof OffUnavailable) return Response.json({ error: e.message }, { status: 503 });
    throw e;
  }
}
