import { describe, expect, it } from "vitest";
import {
	DIGIT_PIXELS,
	DIGIT_SIZE,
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

	// The same value is checked in Chromium, Firefox and WebKit, and in Node.
	it("matches the pinned pixel hash", () => {
		const set = generateDrawnSet(100, 1);
		expect(hashBytes(set.images)).toBe("00810219");
		expect(hashBytes(set.labels)).toBe("146617bd");
		const loose = generateDrawnSet(2000, 99, {
			wobble: 1,
			slant: -0.3,
			thickness: 1.4,
		});
		expect(hashBytes(loose.images)).toBe("68628852");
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

	it("keeps ink in a 20 pixel box centered by mass", () => {
		for (let label = 0; label < 10; label++) {
			for (let n = 0; n < 20; n++) {
				const img = drawDigit(label, mixSeed(3, n * 10 + label));
				let mass = 0;
				let sx = 0;
				let sy = 0;
				let minX = DIGIT_SIZE;
				let maxX = 0;
				let minY = DIGIT_SIZE;
				let maxY = 0;
				img.forEach((v, i) => {
					if (v === 0) return;
					const x = i % DIGIT_SIZE;
					const y = Math.floor(i / DIGIT_SIZE);
					mass += v;
					sx += v * (x + 0.5);
					sy += v * (y + 0.5);
					minX = Math.min(minX, x);
					maxX = Math.max(maxX, x);
					minY = Math.min(minY, y);
					maxY = Math.max(maxY, y);
				});
				expect(mass).toBeGreaterThan(255 * 20);
				expect(Math.max(maxX - minX, maxY - minY)).toBeLessThanOrEqual(22);
				expect(Math.abs(sx / mass - 14)).toBeLessThan(1.5);
				expect(Math.abs(sy / mass - 14)).toBeLessThan(1.5);
			}
		}
	});
});
