// Prueba rápida del cálculo de revisiones (src/lib/reviews.ts), sin dependencias:
//   node scripts/probar-revisiones.mjs
// Se ejecuta con la zona de Madrid (process.env.TZ) para cubrir el cambio de hora.
process.env.TZ = "Europe/Madrid";
import { readFileSync } from "node:fs";
import ts from "typescript";

const tr = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (js) => "data:text/javascript;base64," + Buffer.from(js).toString("base64");
const datesUrl = url(tr("../src/lib/dates.ts"));
const reviewsJs = tr("../src/lib/reviews.ts").replace(/from "@\/lib\/dates"/, `from "${datesUrl}"`);
const { reviewStatus, daysBetween, fmtReviewDay, overdueLabel } = await import(url(reviewsJs));

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};

// reviewStatus(última, frecuencia, alta, hoy)
check("toca hoy justo (14 días)", reviewStatus("2026-12-01", 14, null, "2026-12-15"),
  { first: false, next: "2026-12-15", due: true, overdue: 0 });
check("ayer: aún no le toca (falta 1 día)", reviewStatus("2026-12-01", 14, null, "2026-12-14"),
  { first: false, next: "2026-12-15", due: false, overdue: -1 });
check("le tocaba ayer: 1 día de retraso", reviewStatus("2026-12-01", 14, null, "2026-12-16"),
  { first: false, next: "2026-12-15", due: true, overdue: 1 });
check("medida hoy: próxima en 7 días", reviewStatus("2026-12-04", 7, null, "2026-12-04"),
  { first: false, next: "2026-12-11", due: false, overdue: -7 });
check("cambio de mes (nov → dic)", reviewStatus("2026-11-24", 14, null, "2026-12-08"),
  { first: false, next: "2026-12-08", due: true, overdue: 0 });
check("cambio de año (dic → ene, 21 días)", reviewStatus("2026-12-20", 21, null, "2027-01-10"),
  { first: false, next: "2027-01-10", due: true, overdue: 0 });
check("febrero (28 días)", reviewStatus("2027-02-01", 28, null, "2027-03-01"),
  { first: false, next: "2027-03-01", due: true, overdue: 0 });
check("año bisiesto (29 feb 2028)", reviewStatus("2028-02-15", 14, null, "2028-02-29"),
  { first: false, next: "2028-02-29", due: true, overdue: 0 });
check("cambio de hora de marzo (Madrid)", reviewStatus("2027-03-21", 14, null, "2027-04-04"),
  { first: false, next: "2027-04-04", due: true, overdue: 0 });
check("cambio de hora de octubre (Madrid)", reviewStatus("2026-10-18", 14, null, "2026-11-01"),
  { first: false, next: "2026-11-01", due: true, overdue: 0 });
check("primera vez, alta hoy", reviewStatus(null, 14, "2026-12-04", "2026-12-04"),
  { first: true, next: "2026-12-04", due: true, overdue: 0 });
check("primera vez, alta hace 5 días", reviewStatus(null, 14, "2026-11-29", "2026-12-04"),
  { first: true, next: "2026-11-29", due: true, overdue: 5 });
check("primera vez, sin fecha de alta", reviewStatus(null, 14, null, "2026-12-04"),
  { first: true, next: "2026-12-04", due: true, overdue: 0 });
check("mucho retraso (40 días, 7 de frecuencia)", reviewStatus("2026-10-18", 7, null, "2026-12-04").overdue, 40);

check("daysBetween a través del cambio de hora", daysBetween("2027-03-27", "2027-03-29"), 2);
check("fecha en texto", fmtReviewDay("2026-12-15"), "martes 15 dic");
check("etiqueta: toca hoy", overdueLabel({ first: false, next: "", due: true, overdue: 0 }), "toca hoy");
check("etiqueta: 1 día", overdueLabel({ first: false, next: "", due: true, overdue: 1 }), "1 día de retraso");
check("etiqueta: primera vez", overdueLabel({ first: true, next: "", due: true, overdue: 3 }), "medidas iniciales · 3 días de retraso");

console.log(`${ok}/${ok + fallos} casos OK`);
process.exit(fallos ? 1 : 0);
