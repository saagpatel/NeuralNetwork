import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import type { TrainingConfig } from "@/types";
import { buildDrawnDataset } from "./drawn-dataset";
import { generateDrawnSet, hashBytes, mixSeed } from "./drawn-digits";
import { loadDataset } from "./dataset-loader";
import { decodeBase64, realImages, unpackRealDigits } from "./real-digits";
import { SEALED_PACK } from "./real-digits-sealed";
import { VISIBLE_PACK } from "./real-digits-visible";

const hashOf = (floats: Float32Array) =>
	hashBytes(new Uint8Array(floats.map((v) => Math.round(v * 255))));

// Drawing thousands of digits takes a while on a busy machine.
describe("Drawn here dataset", { timeout: 30_000 }, () => {
	it("makes 6,000 training and 1,000 test digits without a request", async () => {
		const real = globalThis.fetch;
		globalThis.fetch = () => Promise.reject(new Error("no requests allowed"));
		try {
			const set = await loadDataset(
				"drawn",
				undefined,
				DEFAULT_TRAINING_CONFIG,
			);
			expect(set.trainLabels.length).toBe(6000);
			expect(set.trainImages.length).toBe(6000 * 784);
			expect(set.testLabels.length).toBe(1000);
		} finally {
			globalThis.fetch = real;
		}
	});

	it("draws the training digits exactly as a set of 6,000 would be drawn", () => {
		const { trainImages } = buildDrawnDataset({
			...DEFAULT_TRAINING_CONFIG,
			seed: 1,
		});
		expect(hashOf(trainImages)).toBe(
			hashBytes(generateDrawnSet(6000, 1).images),
		);
	});

	it.each([1, 1299029])("tests on no digit it trained on, seed %i", (seed) => {
		const set = buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, seed });
		const digits = (images: Float32Array) =>
			Array.from({ length: images.length / 784 }, (_, i) =>
				Buffer.from(images.slice(i * 784, (i + 1) * 784).buffer).toString(
					"latin1",
				),
			);
		const trained = new Set(digits(set.trainImages));
		expect(digits(set.testImages).filter((d) => trained.has(d))).toEqual([]);
	});

	it("gives every digit its own seed, whatever the run seed", () => {
		// mixSeed(seed, i) is one to one in i: each step (xor with a constant,
		// multiply by an odd number, xor with a right shift of itself) can be
		// undone. This undoes them and gets i back, for run seeds of all kinds.
		let inverse = 0xc2b2ae35;
		for (let k = 0; k < 5; k++)
			inverse = Math.imul(inverse, 2 - Math.imul(0xc2b2ae35, inverse));
		const undo = (mixed: number, seed: number) => {
			const shifted = mixed ^ (mixed >>> 13) ^ (mixed >>> 26);
			const start = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b);
			return (Math.imul(shifted, inverse) ^ start ^ (start >>> 15)) >>> 0;
		};
		for (const seed of [0, 1, 1299029, 0x9e3779b9, 2 ** 31 - 1])
			for (const i of [0, 1, 5999, 6000, 6999, 2 ** 32 - 1])
				expect(undo(mixSeed(seed, i), seed)).toBe(i);
	});

	const drawnWith = (change: Partial<TrainingConfig>) =>
		hashOf(
			buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, ...change }).trainImages,
		);

	it("changes the digits with the seed and the pen, and only then", () => {
		const base = drawnWith({});
		expect(drawnWith({})).toBe(base);
		expect(drawnWith({ seed: 4 })).not.toBe(base);
		expect(drawnWith({ wobble: 0.1 })).not.toBe(base);
		expect(drawnWith({ slant: -0.2 })).not.toBe(base);
		expect(drawnWith({ thickness: 1.4 })).not.toBe(base);
	});

	it("never trains or tests on a real digit", () => {
		const set = buildDrawnDataset(DEFAULT_TRAINING_CONFIG);
		const real = [VISIBLE_PACK, SEALED_PACK].flatMap((pack) => {
			const images = realImages(unpackRealDigits(decodeBase64(pack)));
			return Array.from({ length: images.length / 784 }, (_, i) =>
				hashBytes(images.subarray(i * 784, (i + 1) * 784)),
			);
		});
		const realHashes = new Set(real);
		for (const images of [set.trainImages, set.testImages]) {
			for (let i = 0; i < images.length / 784; i++) {
				expect(
					realHashes.has(hashOf(images.subarray(i * 784, (i + 1) * 784))),
				).toBe(false);
			}
		}
		// The code that builds the training set does not even import the real digits.
		for (const file of ["drawn-dataset.ts", "dataset-loader.ts"]) {
			expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(
				/real-digits/,
			);
		}
	});
});
