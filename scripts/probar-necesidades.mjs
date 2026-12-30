// Prueba local de la calculadora nutricional, sin red ni datos reales:
//   node scripts/probar-necesidades.mjs
// Lo tecleado, los avisos y cuándo "ha cambiado". Las cuentas las hace la
// base: se comprueban en supabase/diagnostico_escrituras.sql ("Calculadora: …").
import { lib } from "./importar-ts.mjs";
const N = await import(lib("needs"));

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};

// ---------- Cuestionario ----------
const today = "2026-12-30";
const d = { ...N.EMPTY_DRAFT, sex: "mujer", birth: "1990-05-17", height: "165", weight: "64,5", job: "sentado", steps: "7.500", days: "3", minutes: "60", intensity: "alta", goal: "perdida" };
const err = (o, step, w = true) => N.intakeErrors({ ...d, ...o }, step, today, w).length;
check("completo", [0, 1, 2, 3, 4].map((s) => err({}, s)), [0, 0, 0, 0, 0]);
check("vacío", [0, 1, 2, 3].map((s) => N.intakeErrors(N.EMPTY_DRAFT, s, today, true).length), [4, 2, 1, 1]);
check("altura en metros", err({ height: "1,65" }, 0), 1);
check("altura con texto", err({ height: "165 cm" }, 0), 1);
check("peso no pedido si ya hay medición", err({ weight: "" }, 0, false), 0);
check("fecha futura", err({ birth: "2027-01-01" }, 0), 1);
check("sin entrenar no pide duración ni intensidad", err({ days: "0", minutes: "", intensity: "" }, 2), 0);
const pay = N.intakePayload(d, { allergies: "  lactosa " });
check("payload", [pay.height_cm, pay.steps, pay.session_min, pay.allergies, pay.wanted_foods], [165, 7500, 60, "lactosa", ""]);
check("payload sin entreno", (({ training_days, session_min, intensity }) => [training_days, session_min, intensity])(N.intakePayload({ ...d, days: "0", minutes: "", intensity: "" }, {})), [0, 0, "baja"]);

// ---------- Cifras con signo ----------
check("con signo", ["-7,5", "−20", "+10", "0", "", "- 5"].map((x) => N.parseSigned(x)), [-7.5, -20, 10, 0, null, -5]);
check("no es cifra", Number.isNaN(N.parseSigned("-a")), true);

// ---------- Configuración ----------
const def = { steps_1: "5.000", steps_2: "7500", steps_3: "10000", factor_1: "1,2", factor_2: "1,375", factor_3: "1,55", factor_4: "1,725",
  loss_min: "-25", loss_def: "-20", loss_max: "-10", keep_min: "-5", keep_def: "0", keep_max: "5", gain_min: "5", gain_def: "10", gain_max: "15",
  recomp_min: "-10", recomp_def: "-7,5", recomp_max: "-5", protein_min: "1,8", protein_def: "2", protein_max: "2,2", fat_min: "0,8", fat_def: "0,9", fat_max: "1",
  carbs_low: "100", bmr_kg: "10", bmr_cm: "6,25", bmr_age: "5", bmr_male: "5", bmr_female: "-161" };
const cfg = N.readConfig(def);
check("valores por defecto", [cfg.values?.steps_1, cfg.values?.factor_2, cfg.values?.recomp_def, cfg.values?.bmr_cm, cfg.values?.bmr_female], [5000, 1.375, -7.5, 6.25, -161]);
check("todas las columnas", Object.keys(cfg.values).sort(), [...N.CONFIG_KEYS].sort());
const bad = (o) => N.readConfig({ ...def, ...o }).error ?? "sin error";
check("tramos desordenados", bad({ steps_1: "9000" }), "Los pasos tienen que ir de menos a más.");
check("factor con punto (se lee como miles)", bad({ factor_2: "1.375" }), "Los factores van de 1 a 3. Escríbelos con coma: 1,375.");
check("defecto fuera del rango", bad({ protein_def: "3" }), "Proteína (g por kg): el valor por defecto tiene que estar entre el mínimo y el máximo.");
check("campo vacío", bad({ fat_min: "" }), "Revisa «Grasa (g por kg): Mínimo».");
check("rango por objetivo", N.goalRange(cfg.values, "recomposicion"), { min: -10, def: -7.5, max: -5 });

// ---------- Avisos ----------
const calc = { job: "sentado", activity_level: 2, training_days: 3, carbs_g: 150, age: 30 };
const w = (o) => N.calcWarnings({ ...calc, ...o }, 100).length;
check("sin avisos", w({}), 0);
check("físico y sedentaria", w({ job: "fisico", activity_level: 1 }), 1);
check("entrena 5 días y sedentaria", w({ activity_level: 1, training_days: 5 }), 1);
check("hidratos bajos y negativos", [w({ carbs_g: 99 }), w({ carbs_g: -3 }), w({ carbs_g: 100 })], [1, 1, 0]);
check("menor", w({ age: 17 }), 1);

// ---------- ¿Ha cambiado? ----------
const c = (id, kcal) => ({ id, kcal, protein_g: 1, fat_g: 1, carbs_g: 1 });
check("mismo cálculo", N.calcChanged({ calc_id: "a" }, [c("a", 1500)]), false);
check("otro resultado", N.calcChanged({ calc_id: "a" }, [c("b", 1600), c("a", 1500)]), true);
check("otra fila con las mismas cifras", N.calcChanged({ calc_id: "a" }, [c("b", 1500), c("a", 1500)]), false);
check("sin planificación", N.calcChanged(null, [c("a", 1500)]), false);
check("kcal de los macros", N.kcalOf(130, 59, 115), 1511);

console.log(`\n${ok} correctas, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
