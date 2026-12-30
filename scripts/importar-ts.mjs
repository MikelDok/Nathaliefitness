// Carga los módulos de importar planes transpilados (para las pruebas en script).
import { readFileSync } from "node:fs";
import ts from "typescript";

const url = (js) => "data:text/javascript;base64," + Buffer.from(js).toString("base64");
const cache = new Map();
/** Transpila src/lib/<name>.ts y, dentro, sus imports "@/lib/…". */
export function lib(name) {
  if (!cache.has(name)) {
    const js = ts.transpileModule(readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    cache.set(name, url(js.replace(/from "@\/lib\/(\w+)"/g, (_, n) => `from "${lib(n)}"`)));
  }
  return cache.get(name);
}
export async function load() {
  const mods = await Promise.all(["importPlan", "pdfPages", "docxPages", "importSave", "programs", "scheme", "ingredients", "shopping", "recipes"].map((n) => import(lib(n))));
  return Object.assign({}, ...mods);
}
