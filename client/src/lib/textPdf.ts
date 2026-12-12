import { jsPDF } from "jspdf";

export type PdfLine = { kind: "title" | "heading" | "text" | "bullet" | "space"; text?: string };

/** A plain A4 text PDF (cover letters and the interview-day cheat sheet). Made in the browser. */
export function downloadTextPdf(filename: string, lines: PdfLine[]) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 18;
  const width = 210 - margin * 2;
  let y = margin;
  const write = (text: string, size: number, style: "normal" | "bold", indent = 0, color = "#111111") => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(color);
    for (const line of doc.splitTextToSize(text, width - indent) as string[]) {
      if (y > 297 - margin) {
        doc.addPage();
        y = margin;
      }
      y += size * 0.45;
      doc.text(line, margin + indent, y);
    }
  };
  for (const l of lines) {
    if (l.kind === "space") y += 4;
    else if (l.kind === "title") {
      write(l.text ?? "", 18, "bold");
      y += 2;
    } else if (l.kind === "heading") {
      y += 3;
      write((l.text ?? "").toUpperCase(), 10.5, "bold", 0, "#b45309");
      y += 1;
    } else if (l.kind === "bullet") write(`•  ${l.text ?? ""}`, 10.5, "normal", 2);
    else write(l.text ?? "", 10.5, "normal");
  }
  doc.save(filename);
}
