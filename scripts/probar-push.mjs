// Prueba local del envío de avisos push, SIN datos reales ni red:
//   node scripts/probar-push.mjs
//
// · Lógica de src/lib/pushServer.ts con un almacén en memoria (usuarias
//   ficticias) y la librería web-push de verdad: cada envío genera la
//   petición real (cabeceras VAPID y cifrado aes128gcm) y aquí se descifra
//   con la clave privada del "móvil", como haría el navegador.
// · Suscripciones caducadas (404/410): se borran; un 500 se conserva.
// · La ruta POST /api/push/mensaje (secreto, id, 503 sin configurar).
// · afterLogin (src/lib/auth.ts): vuelta al chat tras el login.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import ts from "typescript";

const require = createRequire(import.meta.url);
const webpush = require("web-push");
const ece = require("http_ece");

const tr = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (js) => "data:text/javascript;base64," + Buffer.from(js).toString("base64");

const serverUrl = url(tr("../src/lib/pushServer.ts"));
const S = await import(serverUrl);
const { afterLogin } = await import(url(tr("../src/lib/auth.ts")));

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};

// ---------- Datos ficticios ----------
const COACH = randomUUID(), CLIENT = randomUUID(), SOLA = randomUUID();
const SECRETO = "texto secreto de prueba"; // no debe salir nunca en el aviso
const vapid = webpush.generateVAPIDKeys();
const vapidDetails = { subject: "mailto:prueba@example.invalid", ...vapid };

/** "Móvil" ficticio: par de claves ECDH P-256 + secreto auth, como un navegador. */
function device(endpoint) {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh, authBuf: auth,
    sub: { endpoint, p256dh: ecdh.getPublicKey("base64url"), auth: auth.toString("base64url") },
  };
}

function makeStore() {
  const st = {
    messages: new Map(),
    profiles: new Map([
      [COACH, { id: COACH, full_name: "Marta Ficticia", role: "coach", coach_id: null }],
      [CLIENT, { id: CLIENT, full_name: "Sofía Inventada Pérez", role: "client", coach_id: COACH }],
      [SOLA, { id: SOLA, full_name: "Clienta Sin Coach", role: "client", coach_id: null }],
    ]),
    subs: [], // { user_id, endpoint, p256dh, auth, last_used_at }
  };
  const store = {
    getMessage: async (id) => { const m = st.messages.get(id); return m ? { id: m.id, client_id: m.client_id, sender_id: m.sender_id } : null; },
    getProfile: async (id) => st.profiles.get(id) ?? null,
    countUnread: async (cid, rid) => [...st.messages.values()]
      .filter((m) => m.client_id === cid && m.sender_id !== rid && !m.read_at).length,
    getSubscriptions: async (uid) => st.subs.filter((s) => s.user_id === uid)
      .map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth })),
    deleteSubscription: async (ep) => { st.subs = st.subs.filter((s) => s.endpoint !== ep); },
    isMuted: async (uid, kind) => st.muted?.includes(`${uid}:${kind}`) ?? false,
    touchSubscriptions: async (eps) => { st.subs.forEach((s) => { if (eps.includes(s.endpoint)) s.last_used_at = "ahora"; }); },
  };
  const msg = (client_id, sender_id, read = false) => {
    const id = randomUUID();
    st.messages.set(id, { id, client_id, sender_id, kind: "text", body: SECRETO, read_at: read ? "ya" : null });
    return id;
  };
  return { st, store, msg };
}

/**
 * Envío "de verdad" sin red: web-push genera la petición exacta que iría al
 * servicio push (mismas opciones que src/lib/pushEnv.ts); aquí se comprueba
 * y se descifra. El final del endpoint simula la respuesta del servicio.
 */
const keys = new Map(); // endpoint -> device
const recibidos = [];
const send = async (s, payload) => {
  const req = webpush.generateRequestDetails(
    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
    payload, { vapidDetails, TTL: 60 * 60 * 24, urgency: "high" });
  const d = keys.get(s.endpoint);
  const plain = ece.decrypt(req.body, { version: "aes128gcm", privateKey: d.ecdh, authSecret: d.authBuf }).toString("utf8");
  recibidos.push({
    endpoint: s.endpoint, payload: JSON.parse(plain), plain,
    headers: {
      vapid: /^vapid t=.+, k=.+/.test(req.headers.Authorization),
      enc: req.headers["Content-Encoding"], ttl: req.headers.TTL, urgency: req.headers.Urgency,
    },
  });
  const code = Number(s.endpoint.split("/").pop().match(/\d{3}$/)?.[0]);
  if (code >= 400) { const e = new Error(`HTTP ${code}`); e.statusCode = code; throw e; }
  return { statusCode: 201 };
};
const addSub = (st, user_id, endpoint) => {
  const d = device(endpoint); keys.set(endpoint, d);
  st.subs.push({ user_id, ...d.sub, last_used_at: null });
};

// silencia el log del error 500 simulado
const origError = console.error; const errores = [];
console.error = (...a) => errores.push(a.join(" "));

// ---------- 1. La coach escribe → aviso a la clienta ----------
{
  const { st, store, msg } = makeStore();
  addSub(st, CLIENT, "https://push.example.invalid/clienta-movil");
  recibidos.length = 0;
  const r = await S.notifyMessage(store, send, msg(CLIENT, COACH));
  check("coach → clienta: resultado", r, { sent: 1, removed: 0, failed: 0 });
  check("coach → clienta: aviso", recibidos[0]?.payload, {
    title: "Marta te ha escrito", body: "1 mensaje nuevo", tag: `chat-${CLIENT}`, url: "/mensajes" });
  check("cabeceras: VAPID, aes128gcm, TTL 24 h, urgencia alta", recibidos[0]?.headers,
    { vapid: true, enc: "aes128gcm", ttl: 86400, urgency: "high" });
  check("el aviso NO lleva el texto del mensaje", recibidos[0]?.plain.includes(SECRETO), false);
  check("last_used_at actualizado", st.subs[0].last_used_at, "ahora");
}

// ---------- 2. La clienta escribe 3 → aviso a la coach con el número ----------
{
  const { st, store, msg } = makeStore();
  addSub(st, COACH, "https://push.example.invalid/coach-movil");
  addSub(st, COACH, "https://push.example.invalid/coach-ordenador");
  addSub(st, CLIENT, "https://push.example.invalid/clienta-no-debe");
  msg(CLIENT, CLIENT, true); // uno ya leído: no cuenta
  msg(CLIENT, CLIENT); msg(CLIENT, CLIENT);
  recibidos.length = 0;
  const r = await S.notifyMessage(store, send, msg(CLIENT, CLIENT));
  check("clienta → coach: 2 dispositivos de la coach", r, { sent: 2, removed: 0, failed: 0 });
  check("clienta → coach: aviso", recibidos[0]?.payload, {
    title: "Sofía te ha escrito", body: "3 mensajes nuevos", tag: `chat-${CLIENT}`,
    url: `/coach/clientes/${CLIENT}/chat` });
  check("a la clienta no le llega su propio mensaje",
    recibidos.some((x) => x.endpoint.includes("clienta-no-debe")), false);
}

// ---------- 3. Suscripciones caducadas ----------
{
  const { st, store, msg } = makeStore();
  addSub(st, COACH, "https://push.example.invalid/vale");
  addSub(st, COACH, "https://push.example.invalid/caducada-410");
  addSub(st, COACH, "https://push.example.invalid/borrada-404");
  addSub(st, COACH, "https://push.example.invalid/caida-500");
  const r = await S.notifyMessage(store, send, msg(CLIENT, CLIENT));
  check("404/410 se borran, 500 se conserva", r, { sent: 1, removed: 2, failed: 1 });
  check("quedan la válida y la del 500", st.subs.map((s) => s.endpoint.split("/").pop()), ["vale", "caida-500"]);
  check("el 500 se apunta en el log", errores.some((e) => e.includes("500")), true);
}

// ---------- 4. Casos sin envío ----------
{
  const { st, store, msg } = makeStore();
  addSub(st, COACH, "https://push.example.invalid/c");
  check("mensaje inexistente", await S.notifyMessage(store, send, randomUUID()),
    { sent: 0, removed: 0, failed: 0, skipped: "mensaje no encontrado" });
  check("clienta sin coach", await S.notifyMessage(store, send, msg(SOLA, SOLA)),
    { sent: 0, removed: 0, failed: 0, skipped: "sin destinataria" });
  check("ya leído (chat abierto)", await S.notifyMessage(store, send, msg(CLIENT, CLIENT, true)),
    { sent: 0, removed: 0, failed: 0, skipped: "ya leído" });
  check("destinataria sin dispositivos", await S.notifyMessage(store, send, msg(CLIENT, COACH)),
    { sent: 0, removed: 0, failed: 0 });
  st.muted = [`${CLIENT}:chat`];
  check("mensajes desactivados en Perfil", await S.notifyMessage(store, send, msg(CLIENT, COACH)),
    { sent: 0, removed: 0, failed: 0, skipped: "desactivado" });
  st.muted = [];
  st.profiles.get(COACH).full_name = null;
  addSub(st, CLIENT, "https://push.example.invalid/cl");
  recibidos.length = 0;
  await S.notifyMessage(store, send, msg(CLIENT, COACH));
  check("sin nombre: «Tu entrenadora»", recibidos[0]?.payload.title, "Tu entrenadora te ha escrito");
}

// ---------- 5. Aviso de prueba ----------
{
  const { st, store } = makeStore();
  addSub(st, CLIENT, "https://push.example.invalid/p");
  recibidos.length = 0;
  check("prueba: resultado", await S.sendToUser(store, send, CLIENT, S.testPayload()), { sent: 1, removed: 0, failed: 0 });
  check("prueba: título", recibidos[0]?.payload.title, "Avisos activados");
}

// ---------- 6. Secreto compartido ----------
check("secreto correcto", S.checkSecret("Bearer abc123", "abc123"), true);
check("secreto incorrecto", S.checkSecret("Bearer abc124", "abc123"), false);
check("otra longitud", S.checkSecret("Bearer abc", "abc123"), false);
check("sin cabecera", S.checkSecret(null, "abc123"), false);
check("sin Bearer", S.checkSecret("abc123", "abc123"), false);
check("secreto sin configurar", S.checkSecret("Bearer ", undefined), false);

// ---------- 7. La ruta POST /api/push/mensaje ----------
{
  const { st, store, msg } = makeStore();
  addSub(st, COACH, "https://push.example.invalid/ruta");
  // la ruta de verdad, con pushEnv y supabaseStore cambiados por los ficticios
  const mockServer = url(`export * from "${serverUrl}"; export const supabaseStore = (db) => db;`);
  const mockEnv = url(`export const pushEnv = () => globalThis.__pushEnv;`);
  const routeJs = tr("../src/app/api/push/mensaje/route.ts")
    .replace(`from "@/lib/pushServer"`, `from "${mockServer}"`)
    .replace(`from "@/lib/pushEnv"`, `from "${mockEnv}"`);
  const { POST } = await import(url(routeJs));
  process.env.PUSH_WEBHOOK_SECRET = "s3creto-de-prueba";
  const call = async (auth, body) => {
    const res = await POST(new Request("http://localhost/api/push/mensaje", {
      method: "POST", headers: auth ? { authorization: auth, "content-type": "application/json" } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }));
    return [res.status, await res.json()];
  };
  globalThis.__pushEnv = { db: store, send };
  const id = msg(CLIENT, CLIENT);
  check("ruta: sin secreto → 401", (await call(null, { message_id: id }))[0], 401);
  check("ruta: secreto malo → 401", (await call("Bearer otro", { message_id: id }))[0], 401);
  check("ruta: id no válido → 400", (await call("Bearer s3creto-de-prueba", { message_id: "1; drop" }))[0], 400);
  check("ruta: cuerpo roto → 400", (await call("Bearer s3creto-de-prueba", "{no json"))[0], 400);
  check("ruta: correcto → 200 y enviado", await call("Bearer s3creto-de-prueba", { message_id: id }),
    [200, { sent: 1, removed: 0, failed: 0 }]);
  globalThis.__pushEnv = null;
  check("ruta: sin configurar → 503", (await call("Bearer s3creto-de-prueba", { message_id: id }))[0], 503);
}

// ---------- 8. Vuelta tras el login (?next=) ----------
const cid = "/coach/clientes/123/chat";
check("coach vuelve al chat de la clienta", afterLogin("/coach", cid), cid);
check("clienta vuelve a /mensajes", afterLogin("/", "/mensajes"), "/mensajes");
check("clienta no entra al panel", afterLogin("/", cid), "/");
check("coach no va a pestañas de clienta", afterLogin("/coach", "/mensajes"), "/coach");
check("sin next", afterLogin("/", null), "/");
check("enlace externo //", afterLogin("/", "//malo.example/x"), "/");
check("URL absoluta", afterLogin("/", "https://malo.example"), "/");
check("bucle al login", afterLogin("/", "/login?next=/x"), "/");
check("panel exacto", afterLogin("/coach", "/coach"), "/coach");
check("«/coachfalso» no es del panel", afterLogin("/coach", "/coachfalso"), "/coach");

console.error = origError;
console.log(`\n${ok} correctas, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
