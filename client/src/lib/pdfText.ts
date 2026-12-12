import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { LIMITS } from "../types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Extracts the text of a PDF CV in the browser. The file never leaves the device. */
export async function pdfToText(file: File): Promise<string> {
  if (file.size > LIMITS.PDF_BYTES) throw new Error("That PDF is over 5 MB. Please use a smaller file.");
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== "%PDF-") throw new Error("That file isn't a PDF.");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const pages = Math.min(doc.numPages, 10);
    let out = "";
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let lastY: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const y = item.transform[5] as number;
        if (lastY !== null && Math.abs(y - lastY) > 2) out += "\n";
        out += item.str + (item.hasEOL ? "\n" : " ");
        lastY = y;
      }
      out += "\n\n";
      if (out.length > LIMITS.CV) break;
    }
    const text = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 50) throw new Error("No text found in that PDF. If it's a scan, paste your CV as text instead.");
    return text.slice(0, LIMITS.CV);
  } finally {
    await doc.destroy();
  }
}
