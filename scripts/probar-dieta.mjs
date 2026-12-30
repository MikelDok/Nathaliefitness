// Prueba del día de la dieta: ingredientes con alimentos, totales, recetas por
// raciones y suma en la lista de la compra. Sin red ni datos reales:
//   node scripts/probar-dieta.mjs
import { load } from "./importar-ts.mjs";

const {
  toIngredient, ingredientMacros, ingredientText, dishTotals, isFoodDish, perServing, proposedName, renamed,
  recipeDish, aggregate, formatItem, groupByCategory, toPlainText,
} = await load();

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};
const food = (id, name, kcal, protein_g, fat_g, carbs_g, brand = null) =>
  ({ id, coach_id: null, source: "propio", source_ref: null, name, brand, kcal, protein_g, fat_g, carbs_g });
const pollo = food("p", "Pechuga de pollo", 110, 23, 1.5, 0);
const arroz = food("a", "Arroz blanco, cocido (media)", 130, 2.7, 0.3, 28);
const avena = food("v", "Copos de avena", 375, 13.5, 7, 58.7, "Marca");

// ---------- ingredientes y totales ----------
const ing = toIngredient(avena, 40);
check("copia los valores por 100 g", ing, { name: "Copos de avena (Marca)", qty: 40, unit: "g", food_id: "v", kcal100: 375, protein100: 13.5, fat100: 7, carbs100: 58.7 });
check("valores para sus gramos", ingredientMacros(ing), { kcal: 150, protein_g: 5.4, fat_g: 2.8, carbs_g: 23.5 });
const comida = [toIngredient(pollo, 150), toIngredient(arroz, 100)];
check("total de la comida", dishTotals(comida), { kcal: 295, protein_g: 37.2, fat_g: 2.6, carbs_g: 28 });
check("suma sin errores de coma flotante", dishTotals(Array(3).fill({ ...ing, qty: 100, kcal100: 0.1 })).kcal, 0.3);
check("una comida a mano no se calcula", [isFoodDish(["200 g lentejas"]), isFoodDish([]), isFoodDish(null), isFoodDish(comida)], [false, false, false, true]);
check("lo que ve la clienta: sin kcal ni macros", [ing, "- 120 g pan", "sal"].map(ingredientText), ["40 g Copos de avena (Marca)", "120 g pan", "sal"]);

// ---------- nombre propuesto ----------
check("nombre por los alimentos", proposedName(comida), "Pechuga de pollo con arroz blanco");
check("se actualiza mientras sea el propuesto", renamed("Pechuga de pollo", [comida[0]], comida), "Pechuga de pollo con arroz blanco");
check("si lo ha escrito ella, no cambia", renamed("Mi bol", [comida[0]], comida), "Mi bol");

// ---------- recetas ----------
const receta = { id: "r", category_id: "c", name: "Bol", servings: 4, kcal: 1, protein_g: 1, fat_g: 1, carbs_g: 1,
  ingredients: [toIngredient(pollo, 600), toIngredient(arroz, 400)], instructions: "x", photo_url: null };
const plato = recipeDish(receta);
check("receta de 4 raciones → una ración", [plato.ingredients.map((i) => i.qty), plato.kcal, plato.protein_g], [[150, 100], 295, 37.2]);
check("la receta no cambia y la comida no lleva raciones", [receta.ingredients[0].qty, "servings" in plato, "id" in plato], [600, false, false]);
check("receta a mano: tal cual", recipeDish({ ...receta, ingredients: ["100 g pan"] }).kcal, 1);
check("nunca 0 g", perServing([toIngredient(pollo, 0.1)], 8)[0].qty, 0.1);

// ---------- lista de la compra ----------
const lista = (comidas, personas = 1) => aggregate(comidas.map((ingredients) => ({ ingredients })), personas).map((i) => formatItem(i, personas));
check("el mismo alimento de la semana, sumado", lista(Array(6).fill([toIngredient(pollo, 150)])), ["900 g · Pechuga de pollo"]);
check("a partir de 1.000 g, en kg", lista(Array(7).fill([toIngredient(pollo, 175.5)])), ["1,23 kg · Pechuga de pollo"]);
check("por personas", lista([[toIngredient(pollo, 150)]], 2), ["300 g · Pechuga de pollo"]);
check("mismo alimento con otro nombre: se suma", lista([[toIngredient(pollo, 100)], [toIngredient({ ...pollo, name: "Pollo (pechuga)" }, 50)]]), ["150 g · Pechuga de pollo"]);
check("alimentos distintos: aparte", lista([[toIngredient(arroz, 100), toIngredient({ ...arroz, id: "b", name: "Arroz blanco, crudo" }, 50)]]),
  ["100 g · Arroz blanco, cocido (media)", "50 g · Arroz blanco, crudo"]);
check("con las comidas escritas a mano", lista([["- 200 g pechuga de pollo", "sal", "2 huevos", ""], [toIngredient(pollo, 150)], ["2 huevos"], null]),
  ["4 × · huevos", "350 g · pechuga de pollo", "sal"]);
const claves = (...comidas) => aggregate(comidas.map((ingredients) => ({ ingredients })), 1).map((i) => i.key);
check("clave de la casilla: no cambia con la cantidad", claves([toIngredient(pollo, 150)]), claves([toIngredient(pollo, 90)], [toIngredient(pollo, 10)]));
check("clave de la casilla: ni con tildes, mayúsculas o espacios", claves(["100 g  Plátano  maduro"]), claves(["250 g platano maduro"]));
check("clave de la casilla: distinta por unidad", claves(["2 huevos", "100 g huevos"]).length, 2);
check("decimales", lista(Array(3).fill([toIngredient(pollo, 0.1)])), ["0,3 g · Pechuga de pollo"]);
const original = [toIngredient(pollo, 100)];
lista([original, original]);
check("sumar no cambia la comida", original[0].qty, 100);
check("categorías del súper", groupByCategory(aggregate([{ ingredients: comida }], 1)).map((g) => g.category), ["Carne y pescado", "Pan, cereales y legumbres"]);
check("texto de WhatsApp", toPlainText(aggregate([{ ingredients: [comida[0]] }], 1), 1, "P", "Día 1").split("\n").slice(3), ["*Carne y pescado*", "• 150 g Pechuga de pollo"]);

console.log(`${ok} OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
