import * as tf from "@tensorflow/tfjs";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import type { NetworkConfig, TrainingConfig } from "@/types";
import { hashBytes } from "./drawn-digits";
import { compileModel, penaltyOf, penaltyTracker } from "./model-compiler";
import { pruneSnapshots } from "./prune";
import { extractWeights } from "./weight-extractor";

beforeAll(async () => {
	await tf.setBackend("cpu");
	await tf.ready();
});

const net: NetworkConfig = {
	inputShape: [8, 8, 1],
	layers: [
		{
			type: "conv2d",
			filters: 3,
			kernelSize: 3,
			strides: 1,
			activation: "relu",
			padding: "same",
		},
		{ type: "flatten" },
		{ type: "dense", units: 12, activation: "relu" },
		{ type: "dense", units: 10, activation: "softmax" },
	],
};
const training = (patch: Partial<TrainingConfig>): TrainingConfig => ({
	...DEFAULT_TRAINING_CONFIG,
	seed: 4,
	...patch,
});
const layerConfigs = (model: tf.Sequential) =>
	model.layers.map((l) => {
		const { name: _name, ...rest } = l.getConfig() as Record<string, unknown>;
		return rest;
	});

describe("regularization menu", () => {
	it("None compiles the same layers as before the menu did anything", () => {
		// Hash of this network's layer configs, taken from the compiler as it was before.
		const plain = compileModel(
			net,
			training({ regularization: "none", seed: undefined }),
		);
		const json = JSON.stringify(layerConfigs(plain));
		expect(hashBytes(new TextEncoder().encode(json))).toBe("fb3ae9da");
		expect(json).not.toMatch(/Regularizer":\{/);
		expect(plain.calculateLosses()).toHaveLength(0);
	});

	it("L1 and L2 put a penalty on dense and convolution kernels, not biases", () => {
		for (const kind of ["l1", "l2"] as const) {
			const model = compileModel(
				net,
				training({ regularization: kind, regularizationRate: 0.01 }),
			);
			const penalised = model.layers
				.filter(
					(l) =>
						(l.getConfig() as { kernelRegularizer?: unknown })
							.kernelRegularizer,
				)
				.map((l) => l.getClassName());
			expect(penalised).toEqual(["Conv2D", "Dense", "Dense"]);
			for (const l of model.layers) {
				expect(
					(l.getConfig() as { biasRegularizer?: unknown }).biasRegularizer,
				).toBeFalsy();
			}
		}
	});

	it("penalty is the rate times the sum of |w| (L1) or w squared (L2)", () => {
		for (const [kind, f] of [
			["l1", Math.abs],
			["l2", (w: number) => w * w],
		] as const) {
			const config = training({
				regularization: kind,
				regularizationRate: 0.003,
			});
			const model = compileModel(net, config);
			const sum = extractWeights(model).reduce(
				(total, s) => total + s.weights.reduce((t, w) => t + f(w), 0),
				0,
			);
			const expected = 0.003 * sum;
			expect(penaltyOf(model, config)).toBeCloseTo(expected, 4);
			const inLoss = model
				.calculateLosses()
				.reduce((t, s) => t + s.dataSync()[0], 0);
			expect(inLoss).toBeCloseTo(expected, 4);
		}
		expect(penaltyOf(compileModel(net, training({})), training({}))).toBe(0);
	});

	it("reported loss minus the tracked penalty is the error", async () => {
		const config = training({
			regularization: "l1",
			regularizationRate: 0.02,
			optimizer: "sgd",
			learningRate: 0.0001,
		});
		const model = compileModel(net, config);
		const xs = tf.randomNormal([32, 8, 8, 1], 0, 1, "float32", 3);
		const ys = tf.oneHot(
			tf.tensor1d(
				Array.from({ length: 32 }, (_, i) => i % 10),
				"int32",
			),
			10,
		);
		const tracker = penaltyTracker(model, config);
		let reported = 0;
		await model.fit(xs, ys, {
			epochs: 1,
			batchSize: 32,
			shuffle: false,
			callbacks: {
				onBatchEnd: async (_b, logs) => {
					reported = tracker.afterBatch(32) > 0 ? (logs?.loss ?? 0) : 0;
				},
			},
		});
		const [error] = model.evaluate(xs, ys) as tf.Scalar[];
		// One batch with a tiny step: the loss it reported held the weights' penalty plus the error.
		expect(reported - tracker.average()).toBeCloseTo(error.dataSync()[0], 3);
		expect(tracker.average()).toBeGreaterThan(0.01);
	});

	it("tracks the penalty from before each step and weighs batches by size", () => {
		const config = training({ regularization: "l2", regularizationRate: 0.1 });
		const model = compileModel(net, config);
		const tracker = penaltyTracker(model, config);
		const before = penaltyOf(model, config);
		/** A "step" that doubles every weight, so an L2 penalty grows fourfold. */
		const step = () =>
			model.setWeights(model.getWeights().map((w) => w.mul(2)));
		step();
		expect(tracker.afterBatch(256)).toBeCloseTo(before, 4);
		step();
		expect(tracker.afterBatch(144)).toBeCloseTo(4 * before, 3);
		const average = (256 * before + 144 * 4 * before) / 400;
		expect(tracker.average()).toBeCloseTo(average, 3);
	});
});

describe("pruning", () => {
	const model = compileModel(net, training({}));
	const snapshots = extractWeights(model);
	const total = snapshots.reduce((n, s) => n + s.weights.length, 0);

	it("cuts as many as asked when weights tie, or the product rounds down", () => {
		const layer = (weights: number[]) => ({
			...{ layerIndex: 0, layerName: "a", shape: [weights.length] },
			...{ weights: new Float32Array(weights), biases: new Float32Array(1) },
		});
		const tied = pruneSnapshots([layer([1, 2, 2, 2, 3]), layer([2])], 0.5);
		expect(tied.kept).toBe(3);
		expect(tied.snapshots.map((s) => Array.from(s.weights))).toEqual([
			[0, 0, 0, 2, 3],
			[2],
		]);
		const many = layer(Array.from({ length: 200 }, (_, i) => i + 1));
		expect(pruneSnapshots([many], 0.29).kept).toBe(142);
	});

	it("counts broken weights, keeps biases and leaves its input alone", () => {
		const input = {
			...{ layerIndex: 0, layerName: "a", shape: [2, 2] },
			weights: new Float32Array([NaN, 1, -2, 3]),
			biases: new Float32Array([5, -6]),
		};
		const half = pruneSnapshots([input], 0.5);
		expect(half.kept).toBe(2);
		expect(Array.from(half.snapshots[0].weights)).toEqual([NaN, 0, 0, 3]);
		const all = pruneSnapshots([input], 1);
		expect(all.kept).toBe(0);
		expect(Array.from(all.snapshots[0].weights)).toEqual([0, 0, 0, 0]);
		expect(Array.from(all.snapshots[0].biases)).toEqual([5, -6]);
		expect(Array.from(input.weights)).toEqual([NaN, 1, -2, 3]);
	});

	it("cuts exactly the weakest kernel weights across all layers and leaves biases alone", () => {
		for (const fraction of [0.5, 0.9, 0.995]) {
			const { snapshots: cut, kept } = pruneSnapshots(snapshots, fraction);
			const cutCount = Math.floor(fraction * total);
			expect(kept).toBe(total - cutCount);
			const left = cut
				.flatMap((s) => Array.from(s.weights))
				.filter((w) => w !== 0);
			expect(left.length).toBe(total - cutCount);
			const smallestKept = Math.min(...left.map(Math.abs));
			const biggestCut = Math.max(
				...snapshots.flatMap((s, i) =>
					Array.from(s.weights)
						.filter((_, k) => cut[i].weights[k] === 0)
						.map(Math.abs),
				),
			);
			expect(biggestCut).toBeLessThanOrEqual(smallestKept);
			cut.forEach((s, i) => expect(s.biases).toEqual(snapshots[i].biases));
		}
	});
});
