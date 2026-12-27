// Muestra qué lee la app de un PDF de Nathalie, sin guardar nada:
//   node scripts/leer-documento.mjs "ruta/al/plan.pdf"
import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { load } from "./importar-ts.mjs";

const { parseDocument, readPages } = await load();
const plan = parseDocument(await readPages(pdfjs, new Uint8Array(readFileSync(process.argv[2]))));
console.log(JSON.stringify(plan, null, 1));
