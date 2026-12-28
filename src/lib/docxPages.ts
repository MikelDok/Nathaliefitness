// Lee un Word (.docx) en el navegador, sin subirlo a ningún sitio. mammoth lo
// convierte en HTML sencillo y aquí se recolocan sus tablas y párrafos como
// páginas con texto y bordes, que es lo que interpreta src/lib/importPlan.ts:
// así el PDF y el Word pasan por las mismas reglas. En Word las celdas vienen
// marcadas, no hay que deducirlas de las líneas dibujadas.
// Prueba: node scripts/probar-importar.mjs

import type { DocPage } from "@/lib/importPlan";
import { normalize } from "@/lib/text";

type Mammoth = typeof import("mammoth");
type Cell = { lines: string[]; span: number; rowSpan: number };
type Block = { p: string } | { rows: Cell[][] };

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "br", "table", "tr", "td", "th"]);
const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** HTML de mammoth → párrafos y tablas en orden. Una tabla dentro de una celda se queda como texto de esa celda. */
function toBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const lists: { ordered: boolean; n: number }[] = [];
  let depth = 0, rows: Cell[][] = [], cell: Cell | null = null, text = "", mark = "";

  const flush = () => {
    const s = decode(text).replace(/\s+/g, " ").trim().normalize("NFC");
    text = "";
    if (!s) return;
    // Word convierte "- 100 g arroz" en una lista: se le devuelve la viñeta
    const line = /^[-–—•·*]/.test(s) ? s : mark + s;
    mark = "";
    if (cell) cell.lines.push(line);
    else blocks.push({ p: line });
  };

  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>|([^<]+)/gi)) {
    if (m[4] !== undefined) { text += m[4]; continue; }
    const close = m[1] === "/", tag = m[2].toLowerCase();
    if (!BLOCK_TAGS.has(tag)) continue;
    flush();
    if (tag === "ul" || tag === "ol") {
      if (close) lists.pop(); else lists.push({ ordered: tag === "ol", n: 0 });
    } else if (tag === "li") {
      const list = lists[lists.length - 1];
      mark = close || !list ? "" : list.ordered && !cell ? `${++list.n}. ` : "• ";
    } else if (tag === "table") {
      if (!close) { if (depth++ === 0) rows = []; }
      else if (--depth === 0) blocks.push({ rows });
    } else if (depth === 1 && tag === "tr" && !close) rows.push([]);
    else if (depth === 1 && (tag === "td" || tag === "th")) {
      const attr = (name: string) => Math.max(1, +(new RegExp(`${name}="(\\d+)"`).exec(m[3])?.[1] ?? 1));
      if (close) cell = null;
      else rows[rows.length - 1]?.push(cell = { lines: [], span: attr("colspan"), rowSpan: attr("rowspan") });
    }
  }
  flush();
  return blocks;
}

const has = (row: Cell[], re: RegExp) => row.some((c) => re.test(normalize(c.lines.join(" ")).trim()));
const SERIES = /^series$/, DAY = /^dia ?\d+$/, MONDAY = /^lunes$/;

/** "DÍA 1 · GLÚTEO" escrito encima de la tabla → fila de cabecera, como si estuviera dentro. */
function headingRow(text: string, title = ""): Cell[] | null {
  const m = text.length < 60 ? /^(d[ií]a\s*\d+)\b[\s:.·–-]*(.*)$/i.exec(text.normalize("NFC")) : null;
  if (!m) return null;
  return [
    { lines: [m[1].replace(/\s+/g, " ")], span: 1, rowSpan: 1 },
    { lines: [m[2] || title].filter(Boolean), span: 3, rowSpan: 1 },
  ];
}

const COL = 150, LINE = 12, TOP = 10;

/** Tabla → página: cada celda con su texto y sus cuatro bordes. */
function tablePage(rows: Cell[][]): DocPage {
  const page: DocPage = { width: 0, height: 0, texts: [], v: [], h: [], images: 0 };
  // columna de cada celda, saltando las que ocupa una celda combinada de más arriba
  const taken = rows.map(() => new Set<number>());
  const placed = rows.flatMap((row, r) => {
    let c = 0;
    return row.map((cell) => {
      while (taken[r].has(c)) c++;
      const at = { cell, r, c, end: Math.min(rows.length, r + cell.rowSpan) };
      for (let i = r; i < at.end; i++) for (let k = 0; k < cell.span; k++) taken[i].add(c + k);
      c += cell.span;
      return at;
    });
  });
  const heights = rows.map((_, r) => 8 + LINE * Math.max(1, ...placed.filter((p) => p.r === r && p.end === r + 1).map((p) => p.cell.lines.length)));
  for (const p of placed) {
    const room = heights.slice(p.r, p.end).reduce((a, b) => a + b, 0);
    heights[p.end - 1] += Math.max(0, 8 + LINE * p.cell.lines.length - room);
  }
  const ys = heights.reduce((acc, h) => [...acc, acc[acc.length - 1] + h], [TOP]);

  for (const { cell, r, c, end } of placed) {
    const l = TOP + c * COL, e = l + cell.span * COL, t = ys[r], b = ys[end];
    page.v.push({ at: l, from: t, to: b }, { at: e, from: t, to: b });
    page.h.push({ at: t, from: l, to: e }, { at: b, from: l, to: e });
    cell.lines.forEach((s, i) => page.texts.push({ s, x: l + 5, y: t + 14 + i * LINE, w: Math.min(s.length * 5, e - l - 20), h: 10 }));
    page.width = Math.max(page.width, e + TOP);
  }
  page.height = ys[ys.length - 1] + 40;
  return page;
}

function textPage(lines: string[]): DocPage {
  return {
    width: 800, height: 40 + lines.length * 30, v: [], h: [], images: 0,
    texts: lines.map((s, i) => ({ s, x: 20, y: 30 + i * 30, w: Math.min(s.length * 5, 760), h: 10 })),
  };
}

/** HTML de mammoth → páginas para `parseDocument`: una por tabla (o por día de entreno) y una por bloque de texto. */
export function htmlToPages(html: string): DocPage[] {
  const pages: DocPage[] = [];
  let loose: string[] = [];
  const flushText = () => { if (loose.length) pages.push(textPage(loose)); loose = []; };

  for (const b of toBlocks(html)) {
    if ("p" in b) { loose.push(b.p); continue; }
    let rows = b.rows.filter((r) => r.length);
    const training = rows.some((r) => has(r, SERIES));
    if (training) {
      // las viñetas solo significan algo en las comidas
      rows = rows.map((r) => r.map((c) => ({ ...c, lines: c.lines.map((l) => l.replace(/^•\s*/, "")) })));
      if (!rows.some((r) => has(r, DAY))) {
        const n = loose.length;
        const one = n > 0 ? headingRow(loose[n - 1]) : null;
        const two = !one && n > 1 && DAY.test(normalize(loose[n - 2]).trim()) && loose[n - 1].length < 60
          ? headingRow(loose[n - 2], loose[n - 1]) : null;
        if (one || two) { loose = loose.slice(0, one ? -1 : -2); rows = [(one ?? two)!, ...rows]; }
      }
    }
    // en la tabla semanal, una comida combinada en varios días es la misma en todos
    if (rows.some((r) => has(r, MONDAY))) {
      const width = Math.max(...rows.map((r) => r.reduce((n, c) => n + c.span, 0)));
      rows = rows.map((r) => r.flatMap((c) => (c.span > 1 && c.span < width ? Array.from({ length: c.span }, () => ({ ...c, span: 1 })) : [c])));
    }
    flushText();
    if (!training) { if (rows.length) pages.push(tablePage(rows)); continue; }
    // varios días en la misma tabla: cada uno, en su página
    let from = 0;
    for (let r = 1; r <= rows.length; r++) {
      const starts = r === rows.length || has(rows[r], DAY) || (has(rows[r], SERIES) && !has(rows[r - 1], DAY));
      if (starts && rows.slice(from, r).some((x) => has(x, SERIES))) { pages.push(tablePage(rows.slice(from, r))); from = r; }
    }
    if (from < rows.length) pages.push(tablePage(rows.slice(from)));
  }
  flushText();
  return pages;
}

/** Lee el .docx ya cargado. `images`: cuántas lleva (su texto no se puede leer). */
export async function readWord(mammoth: Mammoth, input: Parameters<Mammoth["convertToHtml"]>[0]): Promise<{ pages: DocPage[]; images: number }> {
  let images = 0;
  const { value } = await mammoth.convertToHtml(input, {
    convertImage: mammoth.images.imgElement(async () => { images++; return { src: "" }; }),
  });
  return { pages: htmlToPages(value), images };
}

/** Páginas de un .docx elegido por la entrenadora. mammoth se carga solo al elegir un archivo. */
export async function readDocxFile(file: File) {
  const mod = await import("mammoth");
  const mammoth = ((mod as { default?: Mammoth }).default ?? mod) as Mammoth;
  return readWord(mammoth, { arrayBuffer: await file.arrayBuffer() });
}
