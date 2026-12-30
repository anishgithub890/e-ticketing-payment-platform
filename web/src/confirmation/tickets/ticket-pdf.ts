import { jsPDF } from "jspdf";
import type { AdmissionPass } from "./admission-pass";
import { qrSquares } from "./qr-squares";

/** Millimetres. One ticket fills one A5 page. */
const PAGE = { width: 210, height: 148 };
const STUB_X = 128;
const MARGIN = 14;
const QR = { x: STUB_X + 7, y: 24, size: 68 };
/** Without it, some PDF viewers show thin white lines between the rows of the code. */
const ROW_OVERLAP = 0.05;

const INK = "#1f1412";
const COLORS: Readonly<Record<string, { paper: string; text: string }>> = {
  GOLD: { paper: "#f7b71d", text: INK },
  PREMIUM: { paper: "#b5dcee", text: INK },
  VIP: { paper: INK, text: "#ffffff" },
};
const OTHER_COLORS = { paper: "#eeeeee", text: INK };

export function createTicketPdf(passes: readonly AdmissionPass[]): jsPDF {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: [PAGE.width, PAGE.height] });
  pdf.setProperties({ title: passes.length === 1 ? `Ticket ${passes[0]?.ticketNo ?? ""}` : "Tickets" });
  passes.forEach((pass, index) => {
    if (index > 0) {
      pdf.addPage();
    }
    drawFace(pdf, pass);
    drawStub(pdf, pass);
  });
  return pdf;
}

export function downloadTickets(passes: readonly AdmissionPass[], fileName: string): void {
  createTicketPdf(passes).save(fileName);
}

function drawFace(pdf: jsPDF, pass: AdmissionPass): void {
  const { paper, text } = COLORS[pass.code] ?? OTHER_COLORS;
  pdf.setFillColor(paper).rect(0, 0, STUB_X, PAGE.height, "F");
  pdf.setTextColor(text);
  write(pdf, "E-Ticketing admission ticket", MARGIN, 20, 11);
  write(pdf, pass.category, MARGIN, 46, 52, "bold");
  write(pdf, pass.price, MARGIN, 60, 20, "bold");
  write(pdf, pass.position, MARGIN, 69, 12);
  pass.facts.forEach(([label, value], index) => {
    const y = 88 + index * 14;
    write(pdf, label, MARGIN, y, 9);
    write(pdf, value, MARGIN, y + 5, 11, "bold");
  });
}

function drawStub(pdf: jsPDF, pass: AdmissionPass): void {
  pdf.setDrawColor(INK).setLineWidth(0.4).setLineDashPattern([2, 2], 0);
  pdf.line(STUB_X, 0, STUB_X, PAGE.height);
  const { size, rows } = qrSquares(pass.admissionCode);
  const unit = QR.size / size;
  pdf.setFillColor("#000000");
  for (const { x, y, width } of rows) {
    pdf.rect(QR.x + x * unit, QR.y + y * unit, width * unit, unit + ROW_OVERLAP, "F");
  }
  pdf.setTextColor(INK);
  const center = QR.x + QR.size / 2;
  write(pdf, "Show this code at the entrance", center, 100, 10, "normal", "center");
  write(pdf, pass.ticketNo, center, 110, 14, "bold", "center");
  write(pdf, "This is not a payment code.", center, 118, 9, "normal", "center");
}

function write(
  pdf: jsPDF, text: string, x: number, y: number, size: number,
  weight: "normal" | "bold" = "normal", align: "left" | "center" = "left",
): void {
  pdf.setFont("helvetica", weight).setFontSize(size);
  // Formatted amounts contain a space that never breaks. The built-in fonts need a normal one.
  pdf.text(text.replaceAll("\u00a0", " "), x, y, { align });
}
