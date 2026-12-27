// Pasa a SQL el Excel de alimentos genéricos que revisa Nathalie (BLS 4.0):
//   node scripts/generar-alimentos-bls.mjs <excel> <salida.sql> [cabecera.sql]
// Las filas en "No" se borran de la base común; las de "Sí" se crean o se
// actualizan por su código (los usos del historial se conservan).
import { readFileSync, writeFileSync } from "node:fs";
import xlsx from "xlsx";

const [, , excel, salida, cabecera] = process.argv;
if (!excel || !salida) { console.error("Uso: node scripts/generar-alimentos-bls.mjs <excel> <salida.sql> [cabecera.sql]"); process.exit(1); }

const rows = xlsx.utils.sheet_to_json(xlsx.read(readFileSync(excel)).Sheets["Alimentos"], { defval: "" });
const COLS = ["Kcal", "Proteína (g)", "Grasa (g)", "Hidratos (g)"];
const errores = [], codigos = new Set(), nombres = new Set(), si = [], no = [];

for (const [i, r] of rows.entries()) {
  const fila = `fila ${i + 2}`, code = String(r["Código"]).trim(), incluir = String(r["Incluir"]).trim();
  if (!/^[A-Z][0-9A-Z]{6}$/.test(code)) { errores.push(`${fila}: código "${code}" no válido`); continue; }
  if (codigos.has(code)) errores.push(`${fila}: código ${code} repetido`);
  codigos.add(code);
  if (incluir === "No") { no.push(code); continue; }
  if (incluir !== "Sí") errores.push(`${fila}: Incluir debe ser Sí o No`);
  const name = String(r["Nombre en la app"]).trim().replace(/\s+/g, " "), v = COLS.map((c) => r[c]);
  if (!name || name.length > 200) errores.push(`${fila}: nombre vacío o demasiado largo`);
  if (nombres.has(name.toLowerCase())) errores.push(`${fila}: nombre "${name}" repetido`);
  nombres.add(name.toLowerCase());
  // mismos límites que la app (per100Problem)
  if (v.some((n) => typeof n !== "number" || !(n >= 0)) || v[0] > 1000 || v.slice(1).some((n) => n > 100)) errores.push(`${fila}: valores no válidos (${v.join(" / ")})`);
  si.push([code, name, ...v]);
}
if (errores.length || !si.length) { console.error(errores.join("\n") || "Sin alimentos"); process.exit(1); }

const q = (s) => `'${s.replaceAll("'", "''")}'`;
const sql = `${cabecera ? readFileSync(cabecera, "utf8").trimEnd() + "\n\n" : ""}insert into public.foods (source, source_ref, name, kcal, protein_g, fat_g, carbs_g) values
${si.map(([c, n, ...v]) => `  ('bls', ${q(c)}, ${q(n)}, ${v.map((x) => Math.round(x * 10) / 10).join(", ")})`).join(",\n")}
on conflict (source, source_ref) where source_ref is not null do update
  set name = excluded.name, kcal = excluded.kcal, protein_g = excluded.protein_g,
      fat_g = excluded.fat_g, carbs_g = excluded.carbs_g;
${no.length ? `\ndelete from public.foods where source = 'bls' and source_ref in (${no.map(q).join(", ")});\n` : ""}
-- ---------- Comprobación ----------
select count(*) as alimentos_bls, count(*) filter (where coach_id is not null) as con_coach,
  (select kcal || ' | ' || protein_g || ' | ' || fat_g || ' | ' || carbs_g from public.foods
    where source = 'bls' and source_ref = ${q(si[0][0])}) as primero
from public.foods where source = 'bls';
-- Esperado: ${si.length} | 0 | ${si[0].slice(2).map((x) => x.toFixed(1)).join(" | ")}  (${si[0][1]})
`;
writeFileSync(salida, sql);
console.log(`${si.length} alimentos, ${no.length} quitados → ${salida}`);
