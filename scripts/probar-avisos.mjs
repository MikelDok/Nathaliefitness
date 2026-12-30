// Prueba local de los avisos automáticos (0034), sin red ni datos reales:
//   node scripts/probar-avisos.mjs
// Usa src/lib/pushEvents.ts con un almacén en memoria.
import { lib } from "./importar-ts.mjs";
const E = await import(lib("pushEvents"));
const { isBirthday, validBirth } = await import(lib("birthday"));

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};

function make() {
  const st = {
    now: 0, log: [], muted: new Set(), devices: new Set(["coach", "ana", "eva"]), sent: [], broken: false,
    events: { plan: { clientId: "ana", live: true }, viejo: { clientId: "ana", live: false }, eva: { clientId: "eva", live: true } },
    daily: { people: [], status: new Map(), billing: [] },
  };
  const names = { coach: "Nathalie Ficticia", ana: "Ana Inventada", eva: "Eva Inventada" };
  const store = {
    getProfile: async (id) => names[id] ? { id, full_name: names[id], role: id === "coach" ? "coach" : "client", coach_id: id === "coach" ? null : "coach" } : null,
    getSubscriptions: async (id) => st.devices.has(id) ? [{ endpoint: id, p256dh: "", auth: "" }] : [],
    deleteSubscription: async () => {}, touchSubscriptions: async () => {},
    isMuted: async (id, kind) => st.muted.has(`${id}:${kind}`),
    getEvent: async (_k, id) => st.events[id] ?? null,
    claim: async (u, k, key, min) => {
      if (st.log.some((l) => l.u === u && l.k === k && l.key === key && l.at > st.now - min)) return null;
      st.log.push({ id: String(st.log.length), u, k, key, at: st.now }); return st.log.at(-1).id;
    },
    release: async (id) => { st.log = st.log.filter((l) => l.id !== id); },
    loadDaily: async () => { if (st.broken) throw new Error("sin datos"); return st.daily; },
  };
  const send = async (s, p) => { st.sent.push({ to: s.endpoint, ...JSON.parse(p) }); };
  const ev = async (kind, id) => { const n = st.sent.length; const r = await E.notifyEvent(store, send, kind, id); return r.skipped ?? st.sent.slice(n).map((x) => `${x.to}: ${x.title} → ${x.url}`).join("; "); };
  return { st, store, send, ev };
}

// ---------- Eventos ----------
{
  const { st, ev } = make();
  check("dieta", await ev("dieta", "plan"), "ana: Tienes nueva dieta → /nutricion");
  check("dieta repetida en segundos", await ev("dieta", "plan"), "repetido");
  check("otro tipo sí sale", await ev("entreno", "plan"), "ana: Tienes nuevo entreno → /entreno");
  st.now = 11;
  check("dieta a los 11 min", await ev("dieta", "plan"), "ana: Tienes nueva dieta → /nutricion");
  check("respuesta", await ev("respuesta", "plan"), "ana: Nathalie ha respondido a tu revisión → /checkin");
  check("cita", await ev("cita", "plan"), "ana: Tienes una cita nueva → /agenda");
  check("check-in de Ana", await ev("checkin", "plan"), "coach: Ana ha enviado su revisión → /coach/clientes/ana");
  check("check-in de Eva justo después: también sale", await ev("checkin", "eva"), "coach: Eva ha enviado su revisión → /coach/clientes/eva");
  check("alta", await ev("alta", "eva"), "coach: Nueva clienta: Eva Inventada → /coach/clientes/eva");
  check("ya desactivado", await ev("dieta", "viejo"), "ya no procede");
  check("borrado", await ev("dieta", "nada"), "no encontrado");
  st.muted.add("ana:cita"); st.now = 60;
  check("tipo desactivado", await ev("cita", "plan"), "desactivado");
  st.devices.clear();
  await ev("dieta", "plan");
  check("sin móviles no se da por enviado", st.log.filter((l) => l.at === 60).length, 0);
}
check("tipos admitidos", ["dieta", "alta", "chat", "cumple", "toString", null].map(E.isEventKind), [true, true, false, false, false, false]);

// ---------- Día en Madrid ----------
check("verano 23:30 UTC ya es mañana", E.madridDay(new Date("2026-07-01T23:30:00Z")), "2026-07-02");
check("invierno 23:30 UTC ya es mañana", E.madridDay(new Date("2026-12-31T23:30:00Z")), "2027-01-01");
check("9:00 de Madrid", E.madridDay(new Date("2026-12-30T08:00:00Z")), "2026-12-30");

// ---------- Cumpleaños ----------
check("cumple hoy", isBirthday("1990-12-30", "2026-12-30"), true);
check("otro día", isBirthday("1990-12-29", "2026-12-30"), false);
check("sin fecha", isBirthday(null, "2026-12-30"), false);
check("nacida hoy", isBirthday("2026-12-30", "2026-12-30"), false);
check("29 feb en año normal", [isBirthday("2000-02-29", "2027-02-28"), isBirthday("2000-02-29", "2027-03-01")], [true, false]);
check("29 feb en bisiesto", [isBirthday("2000-02-29", "2028-02-28"), isBirthday("2000-02-29", "2028-02-29")], [false, true]);
check("fechas válidas", [validBirth("1990-05-17", "2026-12-30"), validBirth("0019-05-17", "2026-12-30"), validBirth("2027-01-01", "2026-12-30")], [true, false, false]);

// ---------- Diario ----------
const today = "2026-12-30";
const p = (id, o = {}) => ({ id, full_name: `${id} X`, coach_id: "coach", created_at: "2026-01-10T10:00:00Z", birth_date: null, review_every_days: 14, last_review: "2026-12-29", ...o });
const bill = (id, next_due, o = {}) => ({ client_id: id, amount: 50, period: "mensual", starts_on: "2026-01-30", next_due, method: "bizum", note: null, ...o });
const daily = (people, billing = [], status = {}) =>
  E.dailyNotices({ people, billing, status: new Map(Object.entries(status)) }, today).map((n) => `${n.userId} ${n.kind}: ${n.payload.title}${n.kind === "cuotas" ? ` · ${n.payload.body}` : ""}`);

const review = (last) => daily([p("ana", { last_review: last })]);
check("revisión: falta un día", review("2026-12-17"), []);
check("revisión: toca hoy", review("2026-12-16"), ["ana revision: Hoy toca revisión"]);
check("revisión: un día tarde", review("2026-12-15"), []);
check("revisión: dos días tarde", review("2026-12-14"), ["ana revision: Tu revisión sigue pendiente"]);
check("revisión: tres días tarde", review("2026-12-13"), []);
check("revisión: cada 7 días", daily([p("ana", { last_review: "2026-12-23", review_every_days: 7 })]), ["ana revision: Hoy toca revisión"]);
check("sin medidas, dos días tras el alta", daily([p("ana", { last_review: null, created_at: "2026-12-28T10:00:00Z" })]), ["ana revision: Registra tus medidas iniciales"]);
check("cumpleaños: a ella y a la coach", daily([p("ana", { birth_date: "1990-12-30" })]), ["ana cumple: ¡Feliz cumpleaños, ana!", "coach cumple: Hoy cumple años ana"]);
for (const s of ["pausada", "finalizada"]) {
  check(`${s}: ningún aviso`, daily([p("ana", { last_review: "2026-12-16", birth_date: "1990-12-30" })], [bill("ana", "2026-12-01")], { ana: s }), []);
}
check("cuotas: una vencida y una hoy, un solo aviso a la coach", daily([p("ana"), p("eva")], [bill("ana", "2026-12-20"), bill("eva", today)]),
  ["coach cuotas: Cuotas pendientes · 1 clienta con la cuota vencida y 1 cuota vence hoy."]);
check("cuotas: vence mañana", daily([p("ana")], [bill("ana", "2026-12-31")]), []);
check("cuotas: dos vencidas", daily([p("ana"), p("eva")], [bill("ana", "2026-12-20"), bill("eva", "2026-10-20")]),
  ["coach cuotas: Cuotas pendientes · 2 clientas con la cuota vencida."]);
{
  const { st, store, send } = make();
  st.daily = { people: [p("ana", { last_review: "2026-12-16", birth_date: "1990-12-30" })], billing: [bill("ana", "2026-12-01")], status: new Map() };
  const at = new Date("2026-12-30T08:00:00Z");
  check("diario: envía", await E.runDaily(store, send, at), { notices: 4, sent: 4, skipped: 0, failed: 0 });
  check("diario lanzado dos veces: no repite", await E.runDaily(store, send, at), { notices: 4, sent: 0, skipped: 4, failed: 0 });
  st.broken = true;
  check("sin poder leer, no envía", await E.runDaily(store, send, at).catch((e) => e.message), "sin datos");
}

console.log(`\n${ok} correctas, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
