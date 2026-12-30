// Prueba rápida de categorizeItem (src/lib/shopping.ts), sin dependencias:
//   node scripts/probar-categorias.mjs
// Compila el .ts con el TypeScript del proyecto y comprueba cada caso.
import { readFileSync } from "node:fs";
import ts from "typescript";

const src = readFileSync(new URL("../src/lib/shopping.ts", import.meta.url), "utf8")
  .replace(/import \{ isFood, type Ingredient \} from "@\/lib\/ingredientText";/, 'const isFood = (i) => typeof i === "object" && i !== null;')
  .replace(/import \{ fmtNum \} from "@\/lib\/progress";/, "const fmtNum = (n) => String(n).replace('.', ',');")
  .replace(/import \{ normalize \} from "@\/lib\/text";/, 'const normalize = (s) => s.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { categorizeItem, groupByCategory, aggregate, toPlainText } =
  await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const FV = "Frutas y verduras", CP = "Carne y pescado", HL = "Huevos y lácteos",
  PC = "Pan, cereales y legumbres", DE = "Despensa", CO = "Congelados", BE = "Bebidas", OT = "Otros";

const casos = [
  // carne y pescado
  ["pechuga de pollo", CP], ["Contramuslo de pollo", CP], ["pavo en lonchas", CP], ["fiambre de pavo", CP],
  ["ternera picada", CP], ["merluza", CP], ["lomos de merluza", CP], ["salmón", CP], ["Salmón ahumado", CP],
  ["atún fresco", CP], ["jamón serrano", CP], ["panceta", CP], ["langostinos", CP],
  // huevos y lácteos
  ["huevo", HL], ["huevos L", HL], ["claras de huevo", HL], ["claras", HL], ["yogur griego 0 %", HL],
  ["yogures naturales", HL], ["queso fresco batido 0%", HL], ["queso havarti light", HL], ["havarti", HL],
  ["leche desnatada", HL], ["queso feta", HL], ["bebida de avena", HL], ["yogur alto en proteína", HL],
  // pan, cereales y legumbres
  ["avena", PC], ["copos de avena", PC], ["arroz blanco", PC], ["arroz integral", PC], ["quinoa", PC],
  ["pasta integral", PC], ["macarrones", PC], ["pan integral", PC], ["pan wasa", PC], ["Pan Wasa", PC],
  ["tortitas de arroz", PC], ["lentejas cocidas", PC], ["garbanzos", PC], ["alubias blancas", PC],
  // frutas y verduras
  ["patata", FV], ["patatas", FV], ["boniato", FV], ["tomate rallado", FV], ["tomates cherry", FV],
  ["plátano", FV], ["platanos", FV], ["manzanas", FV], ["frutos rojos", FV], ["limones", FV],
  ["espinacas", FV], ["brócoli", FV], ["calabacín", FV], ["pimientos rojos", FV], ["cebolla", FV],
  ["verduras salteadas", FV], ["remolacha cocida", FV], ["aguacate", FV], ["judías verdes", FV],
  ["champiñones", FV], ["ajo", FV], ["ajos", FV],
  // despensa
  ["aceite de oliva", DE], ["AOVE", DE], ["crema de cacahuete", DE], ["mantequilla de cacahuete", DE],
  ["whey", DE], ["proteína whey", DE], ["proteína en polvo", DE], ["sal", DE], ["pimienta negra", DE],
  ["nueces", DE], ["almendras", DE], ["frutos secos", DE], ["miel", DE], ["canela", DE],
  ["ajo en polvo", DE], ["salsa de soja", DE], ["vinagre de manzana", DE], ["leche de coco", DE],
  // falsos positivos pedidos
  ["tomate frito", DE], ["atún en lata", DE], ["lata de atún al natural", DE], ["1 lata de atún al natural", DE],
  ["atún al natural", DE], ["sardinas en lata", DE], ["tomate triturado", DE], ["pimientos del piquillo", DE],
  // de la base de alimentos (0026)
  ["Fletán, a la plancha (sin aceite)", CP], ["Acelgas, a la plancha (sin aceite)", FV], ["Atún en aceite, escurrido", DE],
  ["Huevo de gallina, a la plancha (sin aceite)", HL], ["Trigo sarraceno, crudo", PC], ["Hummus", DE],
  // congelados
  ["guisantes congelados", CO], ["verduras congeladas", CO], ["merluza congelada", CO], ["helado", CO],
  // bebidas
  ["agua con gas", BE], ["café", BE], ["té verde", BE], ["zumo de naranja", BE],
  // otros
  ["papel de cocina", OT], ["film transparente", OT],
];

let fallos = 0;
for (const [nombre, esperado] of casos) {
  const r = categorizeItem(nombre);
  if (r !== esperado) { fallos++; console.log(`FALLA  "${nombre}" → ${r} (esperado: ${esperado})`); }
}
// "pan" no debe atrapar "panceta"
if (categorizeItem("panceta") === PC) { fallos++; console.log('FALLA  "panceta" cae en pan'); }
console.log(`${casos.length - fallos}/${casos.length} casos OK`);

// Ejemplo con los ingredientes de demo
const demo = [
  { ingredients: ["- 60 g pan integral", "- 40 g jamón serrano", "- 1 tomate rallado", "- 5 ml aceite de oliva"] },
  { ingredients: ["70 g arroz blanco", "150 g contramuslo de pollo", "200 g verduras salteadas"] },
  { ingredients: ["150 g queso fresco batido", "1 plátano", "20 g nueces"] },
  { ingredients: ["200 g lentejas cocidas", "100 g remolacha cocida", "1 lata de atún al natural", "30 g queso feta"] },
];
console.log("\n" + toPlainText(aggregate(demo, 1), 1, "Plan de ejemplo", "Día 1 · 1 persona"));
process.exit(fallos ? 1 : 0);
