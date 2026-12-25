import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import { buildDrawnDataset } from "./drawn-dataset";
import { hashBytes } from "./drawn-digits";
import { loadDataset } from "./dataset-loader";
import { decodeBase64, realImages, unpackRealDigits } from "./real-digits";
import { SEALED_PACK } from "./real-digits-sealed";
import { VISIBLE_PACK } from "./real-digits-visible";

const hashOf = (floats: Float32Array) =>
	hashBytes(new Uint8Array(floats.map((v) => Math.round(v * 255))));

describe("Drawn here dataset", () => {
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

	it("gives the same digits for the same seed and new ones for a new seed", () => {
		const a = hashOf(
			buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, seed: 3 }).trainImages,
		);
		expect(
			hashOf(
				buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, seed: 3 }).trainImages,
			),
		).toBe(a);
		expect(
			hashOf(
				buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, seed: 4 }).trainImages,
			),
		).not.toBe(a);
	});

	it("changes the training set with wobble, slant and thickness", () => {
		const base = hashOf(buildDrawnDataset(DEFAULT_TRAINING_CONFIG).trainImages);
		for (const change of [
			{ wobble: 0.1 },
			{ slant: -0.2 },
			{ thickness: 1.4 },
		]) {
			const set = buildDrawnDataset({ ...DEFAULT_TRAINING_CONFIG, ...change });
			expect(hashOf(set.trainImages)).not.toBe(base);
		}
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
