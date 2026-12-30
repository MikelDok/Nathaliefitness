// Prueba de cuotas, vencimientos e ingresos (src/lib/billing.ts):
//   node scripts/probar-pagos.mjs
import { lib } from "./importar-ts.mjs";

const { nextRenewal, coverage, dueDates, currentStatus, dueGroups, monthFigures, lastMonths, byClient, fmtEuro, fmtMonth, sum } =
  await import(lib("billing"));
const { parseNum } = await import(lib("numbers"));

let ok = 0, fallos = 0;
const check = (que, sale, esperado) => {
  if (JSON.stringify(sale) === JSON.stringify(esperado)) ok++;
  else { fallos++; console.log(`FALLO ${que}: ${JSON.stringify(sale)} (esperado ${JSON.stringify(esperado)})`); }
};

// ---------- importes ----------
check("coma", parseNum("59,95", 2), 59.95);
check("punto", parseNum("59.95", 2), 59.95);
check("miles", parseNum("1.250,50", 2), 1250.5);
check("tres decimales con coma: redondea", parseNum("59,999", 2), 60);
check("no es una cifra", Number.isNaN(parseNum("50 €", 2)), true);
check("los demás campos siguen con 1 decimal", parseNum("59,95"), 60);
check("euros", fmtEuro(1900), "1.900,00 €");
check("suma sin decimales sueltos", sum([0.1, 0.2, 59.9]), 60.2);

// ---------- renovaciones ----------
const cuota = (x = {}) => ({ client_id: "a", amount: 50, period: "mensual", starts_on: "2026-01-31", next_due: "2026-01-31", method: "bizum", note: null, ...x });
check("31 ene → 28 feb", nextRenewal(cuota(), "2026-01-31"), "2026-02-28");
check("28 feb → 31 mar (vuelve a fin de mes)", nextRenewal(cuota(), "2026-02-28"), "2026-03-31");
check("bisiesto", nextRenewal(cuota(), "2028-01-31"), "2028-02-29");
check("corregida a mano al 10: sigue el 10", nextRenewal(cuota(), "2026-02-10"), "2026-03-10");
check("trimestral con cambio de año", nextRenewal(cuota({ period: "trimestral", starts_on: "2026-11-15" }), "2026-11-15"), "2027-02-15");
check("anual", nextRenewal(cuota({ period: "anual", starts_on: "2026-05-01" }), "2026-05-01"), "2027-05-01");
check("puntual: ninguna", nextRenewal(cuota({ period: "puntual" }), "2026-01-31"), null);
check("periodo que cubre", coverage(cuota({ starts_on: "2026-12-05" }), "2026-12-05"), { from: "2026-12-05", to: "2027-01-04" });
check("cuotas sin pagar", dueDates(cuota(), "2026-04-29"), ["2026-01-31", "2026-02-28", "2026-03-31"]);
check("puntual: una sola", dueDates(cuota({ period: "puntual" }), "2026-12-31"), ["2026-01-31"]);

// ---------- estado ----------
const cambio = (client_id, status, changed_on, created_at = "1") => ({ client_id, status, changed_on, created_at });
const estado = currentStatus([cambio("p", "pausada", "2026-12-10"), cambio("p", "activa", "2026-01-01", "2"),
  cambio("f", "activa", "2026-12-01", "1"), cambio("f", "finalizada", "2026-12-01", "2")]);
check("manda la fecha, no cuándo se apuntó", estado.get("p"), "pausada");
check("el mismo día, lo último apuntado", estado.get("f"), "finalizada");

// ---------- vencimientos (hoy, 15 dic 2026) ----------
const HOY = "2026-12-15";
const clientas = ["a", "b", "c", "d", "e", "p", "f"].map((id) => ({ id, full_name: id }));
const q = (client_id, next_due, x = {}) => cuota({ client_id, next_due, starts_on: next_due, ...x });
const cuotas = [q("a", "2026-11-14"), q("b", HOY), q("c", "2026-12-22"), q("d", "2026-12-23"), q("e", "2027-01-02"),
  q("p", "2026-10-01"), q("f", "2026-10-01")];
const g = dueGroups(clientas, cuotas, estado, HOY);
const quien = (l) => l.map((d) => d.client.id).join("");
check("vencidas (ni pausada ni finalizada)", quien(g.overdue), "a");
check("lleva 2 cuotas", [g.overdue[0].late, g.overdue[0].lateAmount], [2, 100]);
check("hoy y dentro de 7 días", quien(g.soon), "bc");
check("resto del mes", quien(g.month), "d");
check("a fin de mes, los 7 días pasan al mes siguiente", quien(dueGroups(clientas, [q("e", "2027-01-02")], estado, "2026-12-28").soon), "e");

const pago = (client_id, paid_on, amount, covers_from = null) => ({ id: paid_on, client_id, paid_on, amount, method: "bizum", covers_from, covers_to: covers_from, note: null });
const pagos = [pago("e", "2026-12-02", 50, "2026-12-02"), pago("f", "2026-12-03", 30, "2026-09-01"), pago("b", "2026-11-30", 40, "2026-12-01"), pago("a", "2025-12-31", 99)];
check("cifras del mes", monthFigures(clientas, cuotas, estado, pagos, HOY),
  // previsto: pagadas e (50) y b (40) + sin pagar a (14 dic), b, c y d (4 × 50)
  { collected: 80, expected: 290, overdue: 100 });

// ---------- ingresos ----------
check("12 meses", [lastMonths("2026-03-31")[0], lastMonths("2026-03-31")[1], lastMonths("2026-03-31").at(-1)], ["2026-03", "2026-02", "2025-04"]);
check("por clienta, de más a menos", byClient(pagos, clientas, "2026-12").map((r) => [r.client.id, r.total]), [["e", 50], ["f", 30]]);
check("nombre del mes", fmtMonth("2026-12"), "diciembre 2026");

console.log(`${ok} OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
