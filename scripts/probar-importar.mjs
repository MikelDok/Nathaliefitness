// Prueba de importar el documento de una clienta, sin red ni datos reales:
//   node scripts/probar-importar.mjs
// Para ver qué se lee de un documento concreto: node scripts/leer-documento.mjs plan.pdf (o .docx)
import JSZip from "jszip";
import mammoth from "mammoth";
import { load } from "./importar-ts.mjs";

const {
  parseDocument, parseSets, parseRestText, parseMealCell, nameFromIngredients, sentence, guessMuscle,
  matchExercise, parseScheme, schemeShort, schemeSummary, saveImport, readWord, copyProgram,
} = await load();

let ok = 0, fallos = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { fallos++; console.log(`FALLA  ${name}\n   da:       ${g}\n   esperado: ${w}`); }
};

// ---------- series, repeticiones y descanso ----------
const sets = (s, r) => { const x = parseSets(s, r); return [x.scheme, x.note]; };
check("rango", sets("4", "8-10"), ["8-10/8-10/8-10/8-10", null]);
check("fijas", sets("3", "10"), ["10/10/10", null]);
check("por lado: siguen siendo 3 series", sets("3", "10-12/10-12"), ["10-12/10-12/10-12", "10-12/10-12 en cada serie: un lado y el otro."]);
check("una cifra por serie", sets("3", "10/8/6"), ["10/8/6", null]);
check("2 series y 2 cifras: una por serie", sets("2", "10/10"), ["10/10", null]);
check("dos cifras distintas en 3 series: texto", sets("3", "10/8"), ["3 x 10/8", null]);
check("FALLO", sets("4", "FALLO"), ["4 x fallo", null]);
check("1 MINUTO", sets("4", "1 MINUTO"), ["4 x 1 minuto", null]);
check("sin series: no se inventan", sets("", "10-12"), ["10-12", null]);
check("descansos", ["2 MIN", "1.5MIN", "1,5 min", "90 s", "90''", "1'30", "1 min 30 s", "NECESARIO", ""].map(parseRestText),
  [120, 90, 90, 90, 90, 90, 90, null, null]);

// ---------- esquema con texto y nº de series ----------
check("4 x fallo: 4 series", [parseScheme("4 x fallo").count, schemeShort("4 x fallo"), schemeSummary("4 x fallo")], [4, "4×fallo", "4 series · fallo"]);
check("4 x 1 minuto", schemeShort("4 x 1 minuto"), "4×1 minuto");
check("lo de siempre no cambia", ["15 min", "4x10", "4 x 6-10", "8/8/6", "10 min suave"].map(schemeShort), ["15 min", "4×10", "4×6-10", "8/8/6", "10 min suave"]);

// ---------- comidas ----------
check("título, ingredientes partidos en dos líneas y nota", parseMealCell(["GNOCCHIS CON CARNE", "PICADA", "- 100 g de gnocchis", "- 150 gr carne picada de", "ternera", "*canela al", "gusto"]),
  { name: "Gnocchis con carne picada", derivedName: false, ingredients: ["100 g gnocchis", "150 g carne picada de ternera"], instructions: "Canela al gusto" });
check("sin título", parseMealCell(["- 1 pan wasa", "- 31,25 g lomo embuchado"]).name, "Pan wasa con lomo embuchado");
check("comida libre", parseMealCell(["Elige la comida que", "quieras."]), { name: "Elige la comida que quieras.", derivedName: false, ingredients: [], instructions: null });
check("celda vacía", parseMealCell([" "]), null);
check("nombres propuestos", [
  ["30 g proteína en polvo", "200 ml bebida de almendra 0%", "15 g nuez"], ["mandarina", "15 g almendra"],
  ["100 g fiambre de pollo o pavo 92%", "1 plátano"], ["1 yogur (125 g)"], ["1 kiwi", "2 huevos", "pan", "café"],
  ["30 g proteína en polvo", "1 plátano"],
].map(nameFromIngredients), [
  "Batido de proteína con nueces", "Mandarina con almendras", "Fiambre de pollo o pavo con plátano", "Yogur", "Kiwi con huevos y pan",
  "Proteína en polvo con plátano",
]);
check("mayúsculas", [sentence("CURL DE BÍCEPS BARRA Z"), sentence("Ya escrito Así")], ["Curl de bíceps barra Z", "Ya escrito Así"]);

// ---------- grupo muscular y biblioteca ----------
check("grupos", ["Jalón unilateral en polea", "Curl femoral sentado", "Curl martillo", "Elevaciones laterales", "Press francés", "Crunch abdominal", "Abducción en polea"].map((n) => guessMuscle(n)),
  ["Espalda", "Isquiotibial", "Bíceps", "Hombros", "Tríceps", "Core", "Glúteos"]);
check("nombre desconocido: el del día", guessMuscle("Ejercicio raro", "Espalda + bíceps"), "Espalda");
const lib = [{ id: "a", name: "Hip thrust" }, { id: "b", name: "Press militar (mancuernas)" }, { id: "c", name: "Prensa" }];
const m = (n) => { const r = matchExercise(n, lib); return [r.exact?.id ?? null, r.similar?.id ?? null]; };
check("igual", m("PRENSA"), ["c", null]);
check("parecido: solo se sugiere", m("Hip thrust con barra"), [null, "a"]);
check("sin parecido", m("Press banca"), [null, null]);

// ---------- documento entero (páginas simuladas) ----------
/** Tabla: celdas [columna, fila, ancho en columnas, líneas]. */
function page(xs, ys, cells, loose = []) {
  const p = { width: 800, height: 600, texts: [], v: [], h: [], images: 0 };
  const text = (s, x, y) => p.texts.push({ s, x, y, w: s.length * 5, h: 10 });
  for (const [c, r, span, lines] of cells) {
    const [l, t, e, b] = [xs[c], ys[r], xs[c + span], ys[r + 1]];
    p.v.push({ at: l, from: t, to: b }, { at: e, from: t, to: b });
    p.h.push({ at: t, from: l, to: e }, { at: b, from: l, to: e });
    lines.forEach((s, i) => s && text(s, l + 4, t + 14 + i * 12));
  }
  loose.forEach(([s, x, y]) => text(s, x, y));
  return p;
}
const DIAS = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO", "DOMINGO"];
const cols = Array.from({ length: 8 }, (_, i) => 10 + i * 110);
const comidas = page(cols, [10, 40, 140, 240, 340], [
  ...DIAS.map((d, i) => [i, 0, 1, [d]]),
  ...DIAS.map((_, i) => [i, 1, 1, ["TORTITAS", "- 1 huevo"]]),
  ...DIAS.map((_, i) => [i, 2, 1, i === 4 ? [""] : ["- 100 g arroz", "- pollo"]]),
  ...DIAS.map((_, i) => [i, 3, 1, i === 6 ? ["LIBRE", "*Menos de 900 kcal"] : ["SOPA"]]),
]);
const consejos = page([], [], [], [["Hidratación: bebe agua", 20, 40], ["durante el día.", 20, 53], ["Descansa bien.", 20, 100]]);
const ex = [100, 250, 340, 430, 520];
const dia = (n, title, r, filas) => [
  [0, r, 1, [`DÍA ${n}`]], [1, r, 3, [title]], [0, r + 1, 1, [""]], ["SERIES", "REPETICIONES", "DESCANSO"].map((s, i) => [i + 1, r + 1, 1, [s]]),
  ...filas.map((f, k) => f.map((s, i) => [i, r + 2 + k, 1, [s]])),
].flatMap((c) => (Array.isArray(c[0]) ? c : [c]));
const entreno = page(ex, [20, 45, 70, 100, 130, 155, 180, 210], [
  ...dia(1, "GLÚTEO + FEMORAL", 0, [["HIP THRUST", "4", "8-10", "2 MIN"], ["PRENSA", "3", "10/10", "NECESARIO"]]),
  ...dia(2, "CORE", 4, [["CRUNCH", "4", "FALLO", "1 MIN"]]),
], [["Respira bien.", 100, 400]]);
entreno.images = 1;
// la tabla sigue en otra página sin repetir la cabecera
const sigue = page(ex, [20, 50], [["PLANCHA", "3", "1 MINUTO", "1 MIN"].map((s, i) => [i, 0, 1, [s]])].flat());

const plan = parseDocument([comidas, consejos, entreno, sigue]);
check("comidas: 21 celdas menos la vacía", plan.meals.length, 20);
check("franjas supuestas", [plan.slots, plan.slotsFromDoc], [["Desayuno", "Comida", "Cena"], false]);
check("cada comida, en su día y fila", plan.meals.filter((x) => x.day === 7).map((x) => [x.row, x.name, x.instructions]),
  [[0, "Tortitas", null], [1, "Arroz con pollo", null], [2, "Libre", "Menos de 900 kcal"]]);
check("consejos de nutrición", plan.mealNotes, "Hidratación: bebe agua durante el día.\n\nDescansa bien.");
check("días y ejercicios", plan.days.map((d) => [d.title, d.exercises.map((e) => [e.name, e.scheme, e.rest])]), [
  ["Glúteo + femoral", [["Hip thrust", "8-10/8-10/8-10/8-10", 120], ["Prensa", "10/10/10", null]]],
  ["Core", [["Crunch", "4 x fallo", 60], ["Plancha", "3 x 1 minuto", 60]]],
]);
check("lo no numérico se conserva en la nota", plan.days[0].exercises[1].note, "10/10 en cada serie: un lado y el otro.\nDescanso: necesario.");
check("indicaciones del entreno", plan.trainingNotes, "Día 1: Glúteo + femoral\nDía 2: Core\n\nRespira bien.");
check("avisos: imagen, lados y kcal", [/imagen/, /un lado y el otro/, /kcal/].map((re) => plan.warnings.filter((w) => re.test(w)).length), [1, 1, 1]);
const vacio = parseDocument([consejos]);
check("otro documento: no se inventa nada", [vacio.meals.length, vacio.days.length], [0, 0]);

// ---------- Word (.docx de verdad, creado aquí y leído con mammoth) ----------
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** "• texto" va como lista automática de Word, que es lo que hace al teclear "- ". */
const par = (s) => `<w:p>${s.startsWith("• ") ? '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' : ""}<w:r><w:t xml:space="preserve">${esc(s.replace(/^• /, ""))}</w:t></w:r></w:p>`;
/** Celda: líneas, o [columnas que ocupa, líneas]. */
const tabla = (filas) => `<w:tbl>${filas.map((f) => `<w:tr>${f.map((c) => {
  const [span, lines] = typeof c[0] === "number" ? c : [1, c];
  return `<w:tc><w:tcPr><w:gridSpan w:val="${span}"/></w:tcPr>${(lines.length ? lines : [""]).map(par).join("")}</w:tc>`;
}).join("")}</w:tr>`).join("")}</w:tbl>`;
async function docx(...body) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/_rels/document.xml.rels", `<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${R}/numbering" Target="numbering.xml"/></Relationships>`);
  zip.file("word/numbering.xml", `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);
  zip.file("word/document.xml", `<w:document ${W}><w:body>${body.map((b) => (Array.isArray(b) ? tabla(b) : par(b))).join("")}</w:body></w:document>`);
  return { buffer: await zip.generateAsync({ type: "nodebuffer" }) };
}
const word = async (...body) => parseDocument((await readWord(mammoth, await docx(...body))).pages);
const CAB = [[""], ["SERIES"], ["REPETICIONES"], ["DESCANSO"]];
const mismo = await word(
  [
    DIAS.map((d) => [d]),
    DIAS.map(() => ["TORTITAS", "• 1 huevo"]),
    DIAS.map((_, i) => (i === 4 ? [] : ["- 100 g arroz", "• pollo"])),
    DIAS.map((_, i) => (i === 6 ? ["LIBRE", "*Menos de 900 kcal"] : ["SOPA"])),
  ],
  "Hidratación: bebe agua durante el día.", "Descansa bien.",
  [
    [["DÍA 1"], [3, ["GLÚTEO + FEMORAL"]]], CAB, [["HIP THRUST"], ["4"], ["8-10"], ["2 MIN"]], [["PRENSA"], ["3"], ["10/10"], ["NECESARIO"]],
    [["DÍA 2"], [3, ["CORE"]]], CAB, [["CRUNCH"], ["4"], ["FALLO"], ["1 MIN"]], [["PLANCHA"], ["3"], ["1 MINUTO"], ["1 MIN"]],
  ],
  "Respira bien.",
);
// el PDF avisa además de su imagen
check("Word: se lee lo mismo que en el PDF", { ...mismo, warnings: [] }, { ...plan, warnings: [] });
const suelto = await word("• Pesa en crudo", "DÍA 1: ESPALDA", [CAB, [["• REMO"], ["4"], ["10-12"], ["90 s"]]], "DÍA 2", "PIERNA", [CAB, [["PRENSA"], ["3"], ["10"], ["1 MIN"]]]);
check("Word: título del día encima de la tabla", [suelto.days.map((d) => [d.title, d.exercises.map((e) => e.name)]), suelto.mealNotes, suelto.trainingNotes],
  [[["Espalda", ["Remo"]], ["Pierna", ["Prensa"]]], "Pesa en crudo", "Día 1: Espalda\nDía 2: Pierna"]);
const combinada = await word([DIAS.map((d) => [d]), [...DIAS.slice(0, 5).map(() => ["SOPA"]), [2, ["LIBRE"]]]]);
check("Word: celda combinada en sábado y domingo", combinada.meals.map((x) => [x.day, x.name]).slice(4), [[5, "Sopa"], [6, "Libre"], [7, "Libre"]]);
const semanas = await word(...Array.from({ length: 5 }, () => [DIAS.map((d) => [d]), DIAS.map(() => ["SOPA"])]));
check("Word: 5 tablas de comidas, 4 semanas y aviso", [semanas.mealWeeks, semanas.meals.length, semanas.warnings.length], [4, 28, 1]);
const carta = await word("Hola, Nathalie", [[["Nombre"], ["Lara"]]]);
check("Word sin tablas de plan: no se inventa nada", [carta.meals.length, carta.days.length], [0, 0]);

// ---------- guardar (Supabase simulado) ----------
/** failOn: "insert meals", o "insert meals#2" para que falle la segunda vez. */
function fakeSb(failOn = "") {
  const seen = {};
  const db = { exercises: [], programs: [], program_exercises: [], meal_plans: [], meals: [] }, rpc = [];
  let n = 0;
  const from = (t) => {
    const st = { op: "", data: null, where: null };
    const q = {
      insert: (d) => { st.op = "insert"; st.data = [d].flat(); return q; },
      update: (d) => { st.op = "update"; st.data = d; return q; },
      delete: () => { st.op = "delete"; return q; },
      select: () => q, single: () => { st.single = true; return q; }, maybeSingle: () => { st.single = true; return q; },
      order: () => q, range: (a, b) => { st.range = [a, b + 1]; return q; },
      eq: (k, v) => { st.where = (r) => r[k] === v; return q; },
      in: (k, v) => { st.where = (r) => v.includes(r[k]); return q; },
      then: (res) => {
        const key = `${st.op || "select"} ${t}`;
        seen[key] = (seen[key] ?? 0) + 1;
        if (failOn === key || failOn === `${key}#${seen[key]}`) return res({ data: null, error: { message: "fallo" } });
        if (!st.op) {
          const rows = db[t].filter(st.where).slice(...(st.range ?? [])).map(({ id, program_id, ...r }) => r);
          return res({ data: st.single ? rows[0] ?? null : rows, error: null });
        }
        if (st.op === "insert") {
          const rows = st.data.map((r) => ({ id: `${t}-${++n}`, ...r })); db[t].push(...rows);
          return res({ data: st.single ? rows[0] : rows, error: null });
        }
        if (st.op === "update") db[t].filter(st.where).forEach((r) => Object.assign(r, st.data));
        if (st.op === "delete") {
          const gone = db[t].filter(st.where).map((r) => r.id);
          db[t] = db[t].filter((r) => !gone.includes(r.id));
          if (t === "programs") db.program_exercises = db.program_exercises.filter((r) => !gone.includes(r.program_id));
          if (t === "meal_plans") db.meals = db.meals.filter((r) => !gone.includes(r.meal_plan_id));
        }
        return res({ data: null, error: null });
      },
    };
    return q;
  };
  return { db, calls: rpc, from, rpc: async (f) => { rpc.push(f); return { error: null }; } };
}
const input = (over = {}) => ({
  coachId: "coach", clientId: "lara", activate: false,
  program: {
    title: "P", weeks: 2, days: 2, notes: "n",
    rows: [["Hip thrust", 1, "a"], ["Crunch", 1, null], ["Crunch", 2, null]].map(([name, day, exerciseId], i) =>
      ({ name, day, position: i + 1, exerciseId, muscle: "Core", scheme: "10/10", rest: 60, note: null })),
  },
  mealPlan: { title: "N", weeks: 1, notes: "agua", slots: plan.slots, meals: plan.meals },
  ...over,
});
const counts = (sb) => Object.values(sb.db).map((t) => t.length);
const error = console.error; console.error = () => {};
let sb = fakeSb(), r = await saveImport(sb, input());
check("plantilla y copia: 1 ejercicio nuevo, y dos veces 3 filas × 2 semanas y 20 comidas", [r.ok, counts(sb), sb.calls], [true, [1, 2, 12, 2, 40], []]);
check("una plantilla sin clienta y una copia para ella", [sb.db.programs.map((x) => [x.client_id, x.is_template]), sb.db.meal_plans.map((x) => x.client_id)],
  [[[null, true], ["lara", false]], [null, "lara"]]);
check("se abre la copia de la clienta", [r.programId, r.mealPlanId], [sb.db.programs[1].id, sb.db.meal_plans[1].id]);
check("todas las filas con su ejercicio", sb.db.program_exercises.every((x) => x.exercise_id), true);
check("franja e indicaciones", [sb.db.meals.find((x) => x.name === "Sopa").slot, sb.db.meal_plans.map((x) => x.notes)], ["Cena", ["agua", "agua"]]);
sb = fakeSb(); await saveImport(sb, input({ activate: true }));
check("activar", sb.calls, ["set_active_program", "set_active_meal_plan"]);
sb = fakeSb(); await saveImport(sb, input({ clientId: null, activate: true }));
check("sin clienta: solo la plantilla, sin activar", [sb.calls, sb.db.programs[0].is_template, counts(sb)], [[], true, [1, 1, 6, 1, 20]]);
for (const f of ["insert exercises", "insert programs", "insert program_exercises", "insert meal_plans", "insert meals", "insert programs#2", "insert program_exercises#2", "insert meal_plans#2", "insert meals#2"]) {
  sb = fakeSb(f); r = await saveImport(sb, input());
  check(`si falla "${f}", no queda nada`, [r.ok, counts(sb)], [false, [0, 0, 0, 0, 0]]);
}
sb = fakeSb("update meal_plans"); r = await saveImport(sb, input());
check("sin la 0027: se guarda y avisa", [r.ok, r.warnings.length, counts(sb)], [true, 1, [1, 2, 12, 2, 40]]);

// ---------- copiar un programa (Plantillas y Programas) ----------
/** Plantilla con 1.500 ejercicios: más de los 1.000 que da la API por consulta. */
const conPlantilla = (failOn) => {
  const s = fakeSb(failOn);
  s.db.programs.push({ id: "tpl", coach_id: "coach", client_id: null, is_template: true, title: "T", weeks: 4, days_per_week: 3, notes: "n" });
  s.db.program_exercises.push(...Array.from({ length: 1500 }, (_, i) => ({ id: `x${i}`, program_id: "tpl", exercise_id: "a", week: 1, day: 1, position: i, hidden: i === 0 })));
  return s;
};
sb = conPlantilla(); r = await copyProgram(sb, "tpl", "lara", " T ");
const [tpl, copia] = sb.db.programs, filas = sb.db.program_exercises.filter((x) => x.program_id === r.id);
check("copiar: entera, para la clienta y sin tocar la plantilla", [copia.client_id, copia.is_template, copia.title, copia.notes, filas.length, filas[0].hidden, tpl.client_id, sb.db.program_exercises.length],
  ["lara", false, "T", "n", 1500, true, null, 3000]);
for (const f of ["select programs", "select program_exercises#2", "insert programs", "insert program_exercises"]) {
  sb = conPlantilla(f); r = await copyProgram(sb, "tpl", null, "T (copia)");
  check(`copiar: si falla "${f}", no queda nada`, ["error" in r, sb.db.programs.length, sb.db.program_exercises.length], [true, 1, 1500]);
}
console.error = error;

console.log(`${ok} OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
