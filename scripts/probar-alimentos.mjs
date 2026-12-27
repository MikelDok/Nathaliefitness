// Prueba rápida de la base de alimentos (src/lib/foods.ts), sin red ni dependencias:
//   node scripts/probar-alimentos.mjs
import { readFileSync } from "node:fs";
import ts from "typescript";

const tr = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (js) => "data:text/javascript;base64," + Buffer.from(js).toString("base64");
const foodsJs = tr("../src/lib/foods.ts")
  .replace(/from "@\/lib\/numbers"/, `from "${url(tr("../src/lib/numbers.ts"))}"`)
  .replace(/from "@\/lib\/text"/, `from "${url(tr("../src/lib/text.ts"))}"`);
const { macrosFor, per100Problem, offToFood, offIdentity, isBarcode, codeVariants, searchWords, rankFoods, foodTitle } =
  await import(url(foodsJs));

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};
const m = (kcal, protein_g, fat_g, carbs_g) => ({ kcal, protein_g, fat_g, carbs_g });

// ---------- macrosFor ----------
const avena = m(375, 13.5, 7, 58.7);
check("0 g", macrosFor(avena, 0), m(0, 0, 0, 0));
check("100 g = los valores por 100 g", macrosFor(avena, 100), avena);
check("150 g", macrosFor(avena, 150), m(562.5, 20.3, 10.5, 88.1));
check("gramos con decimales (37,5 g)", macrosFor(avena, 37.5), m(140.6, 5.1, 2.6, 22));
check("medio decimal exacto: 2,3 × 150 = 3,45 → 3,5", macrosFor(m(0, 2.3, 0, 0), 150).protein_g, 3.5);
check("medio decimal exacto: 0,3 × 150 = 0,45 → 0,5", macrosFor(m(0, 0.3, 0, 0), 150).protein_g, 0.5);
check("cantidad mínima (0,1 g)", macrosFor(m(900, 0, 100, 0), 0.1), m(0.9, 0, 0.1, 0));
check("valores 0 (agua)", macrosFor(m(0, 0, 0, 0), 500), m(0, 0, 0, 0));
check("orden: kcal, proteína, grasa, hidratos", Object.keys(macrosFor(avena, 50)), ["kcal", "protein_g", "fat_g", "carbs_g"]);

// ---------- valores posibles ----------
check("aceite: válido", per100Problem(m(900, 0, 100, 0)), null);
check("envase entero en vez de 100 g", per100Problem(m(1200, 40, 50, 60)) !== null, true);
check("macro de más de 100 g", per100Problem(m(400, 0, 0, 101)) !== null, true);

// ---------- Open Food Facts ----------
const nutr = (k, p, f, c) => ({ "energy-kcal_100g": k, proteins_100g: p, fat_100g: f, carbohydrates_100g: c });
check("formato del buscador (marca con xx:, decimales largos)",
  offToFood({ code: "8480000213334", product_name: " Leche  desnatada ", brands: ["xx:Hacendado", "xx:Mercadona"], nutriments: nutr(35, 3.4857, 0.29285, 4.8) }),
  { id: null, coach_id: null, source: "off", source_ref: "8480000213334", name: "Leche desnatada", brand: "Hacendado", ...m(35, 3.5, 0.3, 4.8) });
check("formato de la ficha (marca en texto, nombre en español)",
  offToFood({ code: "1", product_name: "Oats", product_name_es: "Avena", brands: "Quaker,PepsiCo", nutriments: nutr("375", "11", "8", "60") }),
  { id: null, coach_id: null, source: "off", source_ref: "1", name: "Avena", brand: "Quaker", ...m(375, 11, 8, 60) });
check("un 0 es un valor (aceite)", offToFood({ code: "1", product_name: "Aceite", nutriments: nutr(900, 0, 100, 0) })?.protein_g, 0);
check("falta un valor: fuera", offToFood({ code: "1", product_name: "X", nutriments: { ...nutr(100, 1, 1, 1), fat_100g: undefined } }), null);
check("valor vacío: fuera", offToFood({ code: "1", product_name: "X", nutriments: nutr(100, "", 1, 1) }), null);
check("sin nutriments: fuera", offToFood({ code: "1", product_name: "X" }), null);
check("sin nombre: fuera", offToFood({ code: "1", nutriments: nutr(100, 1, 1, 1) }), null);
check("negativo: fuera", offToFood({ code: "1", product_name: "X", nutriments: nutr(100, -1, 1, 1) }), null);
check("avena de 3,4 kcal (dato mal metido): fuera", offToFood({ code: "1", product_name: "Avena", nutriments: nutr(3.4, 11, 7.5, 58) }), null);
check("mejillones con los kJ como kcal (690 en vez de 165): fuera", offToFood({ code: "1", product_name: "Mejillón", nutriments: nutr(690, 17, 9, 4) }), null);
check("fruta en almíbar con los kJ como kcal: fuera", offToFood({ code: "1", product_name: "Cóctel", nutriments: nutr(302, 0.5, 0.5, 17) }), null);
check("mejillones con sus kcal: se quedan", offToFood({ code: "1", product_name: "Mejillón", nutriments: nutr(165, 17, 9, 4) })?.kcal, 165);
check("vino (las kcal son del alcohol): se queda", offToFood({ code: "1", product_name: "Vino", nutriments: nutr(85, 0.1, 0, 2.6) })?.kcal, 85);
check("eritritol (hidratos sin kcal): se queda", offToFood({ code: "1", product_name: "Eritritol", nutriments: nutr(0, 0, 0, 100) })?.kcal, 0);
check("incompleto: conserva nombre y marca para crearlo a mano",
  offIdentity({ code: "2607854002938", product_name: "Pechuga de pollo", brands: ["xx:gadis"] }),
  { name: "Pechuga de pollo", brand: "gadis", source_ref: "2607854002938" });

// ---------- Códigos y búsqueda ----------
check("código de barras", ["8480000213587", "20204006", "pan", "1234567", "84800002135x7"].map(isBarcode), [true, true, false, false, false]);
check("UPC de 12 cifras = EAN-13 con 0", codeVariants("012345678905").includes("0012345678905") && codeVariants("0012345678905").includes("012345678905"), true);
check("palabras sin tildes ni comodines", searchWords("  Plátano, 0% (PIÑA)_*"), ["platano", "0", "pina"]);
check("orden: empieza por lo escrito, luego más corto",
  rankFoods([{ name: "Mermelada de plátano" }, { name: "Plátano macho" }, { name: "Plátano" }], "platano").map((f) => f.name),
  ["Plátano", "Plátano macho", "Mermelada de plátano"]);
check("orden: palabra entera antes que un trozo de otra",
  rankFoods([{ name: "Repollo" }, { name: "Pechuga de pollo, cruda" }, { name: "Pollo asado" }], "pollo").map((f) => f.name),
  ["Pollo asado", "Pechuga de pollo, cruda", "Repollo"]);
check("título con y sin marca", [foodTitle({ name: "Avena", brand: "Quaker" }), foodTitle({ name: "Avena", brand: null })], ["Avena (Quaker)", "Avena"]);

console.log(`${ok}/${ok + fallos} casos OK`);
process.exit(fallos ? 1 : 0);
