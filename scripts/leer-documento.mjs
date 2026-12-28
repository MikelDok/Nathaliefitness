// Muestra qué lee la app de un PDF o Word (.docx) de Nathalie, sin guardar nada:
//   node scripts/leer-documento.mjs "ruta/al/plan.pdf"
import { readFileSync } from "node:fs";
import mammoth from "mammoth";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { load } from "./importar-ts.mjs";

const { parseDocument, readPages, readWord } = await load();
const data = readFileSync(process.argv[2]);
const plan = parseDocument(/\.docx$/i.test(process.argv[2])
  ? (await readWord(mammoth, { buffer: data })).pages
  : await readPages(pdfjs, new Uint8Array(data)));
console.log(JSON.stringify(plan, null, 1));
