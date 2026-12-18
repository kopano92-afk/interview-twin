import { jsPDF } from "jspdf";
import type { CvFix } from "../types";
import { blocks, type Block } from "./cvText";

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;

/** Lays the CV out at a given base font size; returns the height used. Draws only when `draw` is true. */
function layout(doc: jsPDF, items: Block[], base: number, draw: boolean): number {
  const width = PAGE_W - MARGIN * 2;
  const lh = (size: number) => size * 0.42;
  let y = MARGIN;
  const text = (t: string, x: number, size: number, style: "normal" | "bold", maxW: number, color = "#111111") => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(t, maxW) as string[];
    for (const line of lines) {
      y += lh(size);
      if (draw) {
        // Fill-in notes are printed in orange so they can't be missed before sending the CV.
        doc.setTextColor(/\[ADD:/.test(line) ? "#87570c" : color);
        doc.text(line, x, y);
      }
    }
  };
  for (const b of items) {
    switch (b.kind) {
      case "name":
        text(b.text, MARGIN, base * 2, "bold", width);
        y += 1;
        break;
      case "sub":
        text(b.text, MARGIN, base * 0.95, "normal", width, "#444444");
        break;
      case "heading":
        y += base * 0.45;
        text(b.text.toUpperCase(), MARGIN, base * 1.05, "bold", width, "#b4441f");
        y += 1;
        if (draw) {
          doc.setDrawColor("#dddddd");
          doc.line(MARGIN, y, PAGE_W - MARGIN, y);
        }
        y += 1;
        break;
      case "role": {
        const rightW = 42;
        const startY = y;
        text(b.left, MARGIN, base, "bold", width - rightW);
        const endY = y;
        y = startY;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(base * 0.9);
        y += lh(base);
        if (draw) {
          doc.setTextColor(/\[ADD:/.test(b.right) ? "#87570c" : "#555555");
          doc.text(b.right, PAGE_W - MARGIN, y, { align: "right" });
        }
        y = Math.max(endY, y);
        break;
      }
      case "para":
        text(b.text, MARGIN, base, "normal", width);
        break;
      case "bullet": {
        const startY = y;
        text(b.text, MARGIN + 4, base, "normal", width - 4);
        if (draw) {
          doc.setTextColor("#111111");
          doc.text("•", MARGIN + 0.5, startY + lh(base));
        }
        break;
      }
    }
  }
  return y + MARGIN;
}

/** Builds a clean one-page A4 PDF in the browser, shrinking the type until everything fits. */
export function downloadCvPdf(cv: CvFix) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const items = blocks(cv);
  let size = 10.5;
  while (size > 7 && layout(doc, items, size, false) > PAGE_H) size -= 0.25;
  layout(doc, items, size, true);
  const safe = (cv.candidateName || "cv").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cv";
  doc.save(`${safe}-tailored-cv.pdf`);
}

