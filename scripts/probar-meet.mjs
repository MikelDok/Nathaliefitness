// Prueba de los enlaces de Meet y de cuándo sale el botón (src/lib/meet.ts):
//   node scripts/probar-meet.mjs
import { readFileSync } from "node:fs";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../src/lib/meet.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { isMeetUrl, meetLink, canJoin } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

let ok = 0, fallos = 0;
const check = (que, sale, esperado) => {
  if (sale === esperado) ok++;
  else { fallos++; console.log(`FALLO ${que}: ${sale} (esperado ${esperado})`); }
};

check("enlace normal", isMeetUrl("https://meet.google.com/abc-defg-hij"), true);
for (const malo of ["", "https://meet.google.com/", "http://meet.google.com/abc", "meet.google.com/abc",
  "https://meet.google.com.malo.example/abc", "https://zoom.us/j/1", "javascript:alert(1)", "https://meet.google.com/a b"])
  check(`no vale: ${malo}`, isMeetUrl(malo), false);

const FIJO = "https://meet.google.com/fijo", PROPIO = "https://meet.google.com/propio";
const cita = { kind: "videollamada", status: "confirmada", meet_url: null, starts_at: "2026-12-30T17:00:00Z", duration_min: 45 };
check("sin enlace propio: el fijo", meetLink(cita, FIJO), FIJO);
check("con enlace propio: el suyo", meetLink({ ...cita, meet_url: PROPIO }, FIJO), PROPIO);
check("sin ninguno: nada", meetLink(cita, null), null);
check("presencial: nada", meetLink({ ...cita, kind: "presencial" }, FIJO), null);
check("cancelada: nada", meetLink({ ...cita, status: "cancelada" }, FIJO), null);

const a = (h) => canJoin(cita, Date.parse(`2026-12-30T${h}Z`));
check("16 min antes", a("16:44:00"), false);
check("15 min antes", a("16:45:00"), true);
check("durante", a("17:30:00"), true);
check("al final", a("17:45:00"), false);

console.log(`${ok} OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
