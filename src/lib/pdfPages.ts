// Lee un PDF en el navegador: texto con su posición y bordes de las tablas.
// El archivo no sale del dispositivo. pdf.js se carga solo al elegir un
// archivo. La lógica de interpretarlo está en src/lib/importPlan.ts.

import type { DocPage, Edge, TextItem } from "@/lib/importPlan";

type PdfJs = typeof import("pdfjs-dist");
type M = [number, number, number, number, number, number];

const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
/** Grosor máximo de una línea dibujada como rectángulo. */
const THIN = 2;

export async function readPages(pdfjs: PdfJs, data: Uint8Array): Promise<DocPage[]> {
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    const pages: DocPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [x0, y0, x1, y1] = page.view;
      const width = x1 - x0, height = y1 - y0;

      const texts: TextItem[] = [];
      for (const it of (await page.getTextContent()).items) {
        if (!("str" in it) || !it.str.trim()) continue;
        const t = it.transform as number[];
        texts.push({ s: it.str.normalize("NFC"), x: t[4] - x0, y: y1 - t[5], w: it.width, h: Math.hypot(t[2], t[3]) || it.height });
      }

      const v: Edge[] = [], h: Edge[] = [];
      let images = 0;
      const { OPS } = pdfjs;
      const ops = await page.getOperatorList();
      let ctm: M = [1, 0, 0, 1, 0, 0];
      const stack: M[] = [];
      ops.fnArray.forEach((fn, i) => {
        const args = ops.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = mul(ctm, args as M);
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) images++;
        else if (fn === OPS.constructPath && args[0] !== OPS.endPath && args[2]) {
          // args[2] = caja del trazado: [x mín, y mín, x máx, y máx]
          const b = args[2] as ArrayLike<number>;
          const px = [b[0], b[2]].flatMap((x) => [b[1], b[3]].map((y) => [ctm[0] * x + ctm[2] * y + ctm[4] - x0, y1 - (ctm[1] * x + ctm[3] * y + ctm[5])]));
          const l = Math.min(...px.map((p) => p[0])), r = Math.max(...px.map((p) => p[0]));
          const t = Math.min(...px.map((p) => p[1])), d = Math.max(...px.map((p) => p[1]));
          if (![l, r, t, d].every(Number.isFinite)) return;
          if (r - l > width * 0.97 && d - t > height * 0.97) return; // fondo de la página
          if (r - l <= THIN && d - t <= THIN) return;
          if (r - l <= THIN) v.push({ at: (l + r) / 2, from: t, to: d });
          else if (d - t <= THIN) h.push({ at: (t + d) / 2, from: l, to: r });
          else {
            v.push({ at: l, from: t, to: d }, { at: r, from: t, to: d });
            h.push({ at: t, from: l, to: r }, { at: d, from: l, to: r });
          }
        }
      });
      pages.push({ width, height, texts, v, h, images });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** Páginas de un archivo elegido por la entrenadora. */
export async function readPdfFile(file: File): Promise<DocPage[]> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJs;
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  return readPages(pdfjs, new Uint8Array(await file.arrayBuffer()));
}
