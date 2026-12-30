import { expect, test } from "vitest";
import { toPasses } from "../../../src/confirmation/tickets/admission-pass";
import { qrSquares } from "../../../src/confirmation/tickets/qr-squares";
import { createTicketPdf } from "../../../src/confirmation/tickets/ticket-pdf";
import { ORDER_ID, orderTickets } from "../../support/fake-api";

const passes = toPasses(orderTickets(), "unused");

test("one ticket is one page with everything needed at the entrance", () => {
  const pdf = createTicketPdf(passes.slice(0, 1));
  const content = pdf.output();

  expect(pdf.getNumberOfPages()).toBe(1);
  for (const text of ["Gold", "TKT-000000000001", "AED 100.00", ORDER_ID, "TXN-TEST1", "30 Dec 2026", "Ticket 1 of 3"]) {
    expect(content).toContain(text);
  }
});

test("all tickets are one document with a page each", () => {
  const pdf = createTicketPdf(passes);

  expect(pdf.getNumberOfPages()).toBe(3);
  expect(passes.every(({ ticketNo }) => pdf.output().includes(ticketNo))).toBe(true);
});

test("the same code always gives the same squares, and another code different ones", () => {
  const [first, second] = passes.map((pass) => qrSquares(pass.admissionCode));

  expect(qrSquares(passes[0]?.admissionCode ?? "")).toEqual(first);
  expect(second).not.toEqual(first);
  // The empty margin that scanners need is four squares wide.
  expect(Math.min(...(first?.rows ?? []).map(({ x }) => x))).toBe(4);
});
