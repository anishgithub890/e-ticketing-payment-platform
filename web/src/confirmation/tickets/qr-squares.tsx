import { QRCodeSVG } from "qrcode.react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

/** The page and the PDF use the same settings. The empty margin is part of what scanners need. */
export const QR_SETTINGS = { level: "M", marginSize: 4 } as const;

interface Row {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface QrSquares {
  /** Squares along one side, including the margin. */
  readonly size: number;
  /** Dark squares, with neighbours in a row joined. */
  readonly rows: readonly Row[];
}

/** Lets the library that draws the code on the page also deliver it as squares, which stay sharp in a PDF. */
export function qrSquares(text: string): QrSquares {
  const holder = document.createElement("div");
  const root = createRoot(holder);
  flushSync(() => {
    root.render(<QRCodeSVG value={text} {...QR_SETTINGS} />);
  });
  const size = Number(holder.querySelector("svg")?.getAttribute("viewBox")?.split(" ")[2]);
  const path = holder.querySelector("path:last-of-type")?.getAttribute("d") ?? "";
  root.unmount();

  const rows = [...path.matchAll(/M\s*(\d+)[ ,](\d+)\s*h(\d+)v1H\d+z/g)].map(([, x, y, width]) => ({
    x: Number(x),
    y: Number(y),
    width: Number(width),
  }));
  // A changed drawing format must fail here, not at the entrance.
  if (!size || rows.length === 0 || rows.length !== path.split("M").length - 1) {
    throw new Error("The QR code could not be read.");
  }
  return { size, rows };
}
