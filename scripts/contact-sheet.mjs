// Writes a PNG of 100 drawn digits: one column per digit, ten rows.
// Usage: node scripts/contact-sheet.mjs [out.png] [seed]
import { writeFileSync } from "node:fs";
import { drawDigit, mixSeed } from "../src/lib/drawn-digits.ts";
import { digitSheet, encodeGrayPng } from "./png.mjs";

const [out = "docs/drawn-digits-contact-sheet.png", seed = "1"] =
	process.argv.slice(2);
const images = new Uint8Array(100 * 784);
for (let n = 0; n < 100; n++) {
	// Column is the digit, row is the draw number.
	images.set(drawDigit(n % 10, mixSeed(Number(seed), n)), n * 784);
}
const sheet = digitSheet(images, 100, 10);
writeFileSync(out, encodeGrayPng(sheet.pixels, sheet.width, sheet.height));
