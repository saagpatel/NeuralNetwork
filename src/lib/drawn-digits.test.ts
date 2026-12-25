import { describe, expect, it } from "vitest";
import { PIXEL_FIXTURES } from "./drawn-digits.fixtures";
import {
	DIGIT_PIXELS,
	CENTER_TOLERANCE,
	DEFAULT_DRAW_PARAMS,
	DIGIT_SIZE,
	DRAW_LIMITS,
	INK_BOX,
	INK_REACH,
	drawDigit,
	generateDrawnSet,
	hashBytes,
	mixSeed,
} from "./drawn-digits";

describe("drawn digits", () => {
	it("gives the same pixels for the same seed", () => {
		const a = generateDrawnSet(100, 1);
		const b = generateDrawnSet(100, 1);
		expect(hashBytes(a.images)).toBe(hashBytes(b.images));
	});

	// `pnpm test:pixels` checks the same fixtures in Chromium, Firefox and WebKit.
	it("matches the pinned pixel hashes", () => {
		for (const { count, seed, params, hash } of PIXEL_FIXTURES) {
			expect(hashBytes(generateDrawnSet(count, seed, params).images)).toBe(
				hash,
			);
		}
		expect(hashBytes(generateDrawnSet(100, 1).labels)).toBe("146617bd");
	});

	it("changes with the seed", () => {
		const base = hashBytes(generateDrawnSet(50, 1).images);
		expect(hashBytes(generateDrawnSet(50, 2).images)).not.toBe(base);
	});

	it("draws each digit from its own seed, so a longer set keeps the same start", () => {
		const short = generateDrawnSet(10, 5);
		const long = generateDrawnSet(30, 5);
		expect(long.images.subarray(0, 10 * DIGIT_PIXELS)).toEqual(short.images);
		expect(Array.from(long.labels.subarray(0, 20))).toEqual([
			0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
		]);
	});

	it("keeps ink within reach and centered by mass at every pen setting", () => {
		const pens = [
			undefined,
			{ wobble: 1, slant: 0.5, thickness: 1.6 },
			{ wobble: 1, slant: -0.5, thickness: 0.6 },
			{ wobble: 0, slant: -0.5, thickness: 0.6 },
			{ wobble: 0, slant: 0, thickness: 1.6 },
		];
		const draws = pens.flatMap((pen) =>
			Array.from({ length: 400 }, (_, n) =>
				drawDigit(n % 10, mixSeed(3, n), pen),
			),
		);
		draws.push(
			drawDigit(2, 1285651844), // 21 pixels tall
			drawDigit(1, 45382, { wobble: 1, slant: 0.5, thickness: 1.6 }), // moved up by 2
		);
		for (const img of draws) {
			let mass = 0;
			let sx = 0;
			let sy = 0;
			const xs = new Set<number>();
			const ys = new Set<number>();
			img.forEach((v, i) => {
				if (v === 0) return;
				const x = i % DIGIT_SIZE;
				const y = Math.floor(i / DIGIT_SIZE);
				mass += v;
				sx += v * (x + 0.5);
				sy += v * (y + 0.5);
				xs.add(x);
				ys.add(y);
			});
			const side = (s: Set<number>) => Math.max(...s) - Math.min(...s) + 1;
			const longest = Math.max(side(xs), side(ys));
			expect(longest).toBeLessThanOrEqual(INK_REACH);
			expect(longest).toBeGreaterThanOrEqual(INK_BOX - 1);
			expect(mass).toBeGreaterThan(255 * 20);
			expect(Math.abs(sx / mass - 14)).toBeLessThanOrEqual(CENTER_TOLERANCE);
			expect(Math.abs(sy / mass - 14)).toBeLessThanOrEqual(CENTER_TOLERANCE);
		}
	});

	it("refuses pen settings outside its limits", () => {
		const pen = DEFAULT_DRAW_PARAMS;
		for (const [key, [low, high]] of Object.entries(DRAW_LIMITS)) {
			expect(() => drawDigit(4, 1914, { ...pen, [key]: low })).not.toThrow();
			expect(() => drawDigit(4, 1914, { ...pen, [key]: high })).not.toThrow();
			for (const bad of [low - 0.01, high + 0.01, NaN]) {
				expect(() => drawDigit(4, 1914, { ...pen, [key]: bad })).toThrow(
					RangeError,
				);
			}
		}
	});
});
