import { describe, expect, it } from "vitest";
import { hashBytes } from "./drawn-digits";
import {
	BITMAP_BYTES,
	decodeBase64,
	fitBitmap,
	realImages,
	unpackRealDigits,
} from "./real-digits";
import { SEALED_PACK } from "./real-digits-sealed";
import { VISIBLE_PACK } from "./real-digits-visible";

const visible = unpackRealDigits(decodeBase64(VISIBLE_PACK));
const sealed = unpackRealDigits(decodeBase64(SEALED_PACK));

function classCounts(labels: Uint8Array): number[] {
	const counts = new Array<number>(10).fill(0);
	labels.forEach((l) => counts[l]++);
	return counts;
}

describe("real digit packs", () => {
	it("holds 1,000 visible digits, 100 per class", () => {
		expect(visible.count).toBe(1000);
		expect(classCounts(visible.labels)).toEqual(new Array(10).fill(100));
	});

	it("holds the 1,797 sealed digits with the published class counts", () => {
		expect(sealed.count).toBe(1797);
		expect(classCounts(sealed.labels)).toEqual([
			178, 182, 177, 183, 181, 182, 181, 179, 174, 180,
		]);
	});

	it("shares no bitmap between the visible and sealed sets", () => {
		const key = (bits: Uint8Array, i: number) =>
			Array.from(bits.subarray(i * BITMAP_BYTES, (i + 1) * BITMAP_BYTES)).join(
				",",
			);
		const sealedKeys = new Set<string>();
		for (let i = 0; i < sealed.count; i++) sealedKeys.add(key(sealed.bits, i));
		for (let i = 0; i < visible.count; i++) {
			expect(sealedKeys.has(key(visible.bits, i))).toBe(false);
		}
	});

	it("matches the pinned hashes of the packs and the fitted images", () => {
		expect(hashBytes(decodeBase64(VISIBLE_PACK))).toBe("f9f5eba7");
		expect(hashBytes(decodeBase64(SEALED_PACK))).toBe("e2eef401");
		expect(hashBytes(realImages(visible))).toBe("f9ac7988");
		expect(hashBytes(realImages(sealed))).toBe("afe94283");
	});

	it("fits every real digit to 20 or 21 pixels, centered by mass", () => {
		for (let i = 0; i < visible.count + sealed.count; i++) {
			const img =
				i < visible.count
					? fitBitmap(visible.bits, i)
					: fitBitmap(sealed.bits, i - visible.count);
			const at = (f: (k: number) => number) =>
				Array.from(img.keys())
					.filter((k) => img[k] > 0)
					.map(f);
			const side = (s: number[]) => Math.max(...s) - Math.min(...s) + 1;
			const longest = Math.max(
				side(at((k) => k % 28)),
				side(at((k) => Math.floor(k / 28))),
			);
			expect([20, 21]).toContain(longest);
			let mass = 0;
			let sx = 0;
			let sy = 0;
			img.forEach((v, k) => {
				mass += v;
				sx += v * ((k % 28) + 0.5);
				sy += v * (Math.floor(k / 28) + 0.5);
			});
			expect(mass).toBeGreaterThan(0);
			expect(Math.abs(sx / mass - 14)).toBeLessThan(1.5);
			expect(Math.abs(sy / mass - 14)).toBeLessThan(1.5);
		}
	});
});
