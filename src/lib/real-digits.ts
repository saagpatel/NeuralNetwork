/**
 * Real handwritten digits, packed as bits.
 *
 * Source: UCI "Optical Recognition of Handwritten Digits" (original 32 by 32
 * bitmaps), E. Alpaydin and C. Kaynak, Bogazici University. CC BY 4.0.
 * https://archive.ics.uci.edu/dataset/80/optical+recognition+of+handwritten+digits
 *
 * Pack layout: `count` label bytes, then `count` bitmaps of 128 bytes each
 * (32 rows, 32 bits per row, most significant bit first, 1 is ink).
 */
import { DIGIT_PIXELS, DIGIT_SIZE, INK_BOX } from "./drawn-digits";

export const BITMAP_SIZE = 32;
export const BITMAP_BYTES = (BITMAP_SIZE * BITMAP_SIZE) / 8;

export function decodeBase64(text: string): Uint8Array {
	const bin = atob(text);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export interface RealDigitPack {
	count: number;
	labels: Uint8Array;
	/** count × 128 bytes of packed bits. */
	bits: Uint8Array;
}

export function unpackRealDigits(bytes: Uint8Array): RealDigitPack {
	const count = Math.floor(bytes.length / (1 + BITMAP_BYTES));
	if (count * (1 + BITMAP_BYTES) !== bytes.length) {
		throw new Error("Digit pack has the wrong length");
	}
	return {
		count,
		labels: bytes.subarray(0, count),
		bits: bytes.subarray(count),
	};
}

function bitAt(bits: Uint8Array, base: number, x: number, y: number): number {
	const n = y * BITMAP_SIZE + x;
	return (bits[base + (n >> 3)] >> (7 - (n & 7))) & 1;
}

/**
 * Fit one 32 by 32 bitmap to 28 by 28 the way the drawn digits are fitted:
 * ink 20 pixels on its longest side (21 where it falls between two pixels),
 * aspect kept, center of mass in the middle.
 * Returns 0..255 ink values.
 */
export function fitBitmap(bits: Uint8Array, index: number): Uint8Array {
	const base = index * BITMAP_BYTES;
	let minX = BITMAP_SIZE;
	let maxX = -1;
	let minY = BITMAP_SIZE;
	let maxY = -1;
	let mass = 0;
	let sx = 0;
	let sy = 0;
	for (let y = 0; y < BITMAP_SIZE; y++) {
		for (let x = 0; x < BITMAP_SIZE; x++) {
			if (!bitAt(bits, base, x, y)) continue;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
			mass++;
			sx += x + 0.5;
			sy += y + 0.5;
		}
	}
	const out = new Uint8Array(DIGIT_PIXELS);
	if (mass === 0) return out;

	const span = Math.max(maxX - minX + 1, maxY - minY + 1);
	const scale = INK_BOX / span; // output pixels per source pixel
	const half = DIGIT_SIZE / 2;
	let offX = half - (sx / mass) * scale;
	let offY = half - (sy / mass) * scale;
	offX = Math.min(
		Math.max(offX, 1 - minX * scale),
		DIGIT_SIZE - 1 - (maxX + 1) * scale,
	);
	offY = Math.min(
		Math.max(offY, 1 - minY * scale),
		DIGIT_SIZE - 1 - (maxY + 1) * scale,
	);

	const sub = 4;
	for (let oy = 0; oy < DIGIT_SIZE; oy++) {
		for (let ox = 0; ox < DIGIT_SIZE; ox++) {
			let hits = 0;
			for (let j = 0; j < sub; j++) {
				const srcY = Math.floor((oy + (j + 0.5) / sub - offY) / scale);
				if (srcY < 0 || srcY >= BITMAP_SIZE) continue;
				for (let i = 0; i < sub; i++) {
					const srcX = Math.floor((ox + (i + 0.5) / sub - offX) / scale);
					if (srcX < 0 || srcX >= BITMAP_SIZE) continue;
					hits += bitAt(bits, base, srcX, srcY);
				}
			}
			out[oy * DIGIT_SIZE + ox] = Math.round((hits * 255) / (sub * sub));
		}
	}
	return out;
}

/** Fit every bitmap in a pack. Returns count × 784 ink bytes. */
export function realImages(pack: RealDigitPack): Uint8Array {
	const out = new Uint8Array(pack.count * DIGIT_PIXELS);
	for (let i = 0; i < pack.count; i++) {
		out.set(fitBitmap(pack.bits, i), i * DIGIT_PIXELS);
	}
	return out;
}
