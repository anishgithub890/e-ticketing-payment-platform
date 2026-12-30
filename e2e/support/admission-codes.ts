import type { Page } from "@playwright/test";
import jsQR from "jsqr";
import { pdf } from "pdf-to-img";
import { PNG } from "pngjs";

/** Reads a picture the way a ticket scanner does. */
function scan(picture: Buffer): string {
  const { data, width, height } = PNG.sync.read(picture);
  const code = jsQR(new Uint8ClampedArray(data), width, height);
  if (!code) {
    throw new Error("No QR code could be read.");
  }
  return code.data;
}

export async function admissionCodes(page: Page): Promise<string[]> {
  const codes: string[] = [];
  for (const picture of await page.getByRole("img", { name: "Admission code of ticket" }).all()) {
    codes.push(scan(await picture.screenshot()));
  }
  return codes;
}

/** One code from each page, in order. */
export async function codesInPdf(path: string): Promise<string[]> {
  const codes: string[] = [];
  for await (const picture of await pdf(path, { scale: 2 })) {
    codes.push(scan(picture));
  }
  return codes;
}
