import * as tf from "@tensorflow/tfjs";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import type { NetworkConfig, TrainingConfig } from "@/types";
import { compileModel, countParams } from "./model-compiler";

// TF.js needs a backend — use CPU for tests
beforeAll(async () => {
	await tf.setBackend("cpu");
	await tf.ready();
});

const defaultTrainingConfig: TrainingConfig = {
	...DEFAULT_TRAINING_CONFIG,
	optimizer: "adam",
	learningRate: 0.001,
};

describe("compileModel", () => {
	it("compiles Simple Dense [flatten→128→10] with correct param count", () => {
		const config: NetworkConfig = {
			inputShape: [28, 28, 1],
			layers: [
				{ type: "flatten" },
				{ type: "dense", units: 128, activation: "relu" },
				{ type: "dense", units: 10, activation: "softmax" },
			],
		};

		const model = compileModel(config, defaultTrainingConfig);
		// 784×128 + 128 (bias) + 128×10 + 10 (bias) = 100352 + 128 + 1280 + 10 = 101770
		expect(countParams(model)).toBe(101770);
		model.dispose();
	});

	it("compiles Deep Dense with correct layer count", () => {
		const config: NetworkConfig = {
			inputShape: [28, 28, 1],
			layers: [
				{ type: "flatten" },
				{ type: "dense", units: 256, activation: "relu" },
				{ type: "dense", units: 128, activation: "relu" },
				{ type: "dense", units: 64, activation: "relu" },
				{ type: "dense", units: 10, activation: "softmax" },
			],
		};

		const model = compileModel(config, defaultTrainingConfig);
		// Count trainable layers (excluding input layer added by TF.js)
		const trainableLayers = model.layers.filter(
			(l) => l.getWeights().length > 0,
		);
		expect(trainableLayers).toHaveLength(4); // 4 dense layers
		model.dispose();
	});

	it("compiles all 5 layer types without throwing", () => {
		const config: NetworkConfig = {
			inputShape: [28, 28, 1],
			layers: [
				{
					type: "conv2d",
					filters: 8,
					kernelSize: 3,
					strides: 1,
					activation: "relu",
					padding: "same",
				},
				{ type: "maxPooling2d", poolSize: 2, strides: 2 },
				{ type: "flatten" },
				{ type: "dropout", rate: 0.25 },
				{ type: "dense", units: 10, activation: "softmax" },
			],
		};

		expect(() => compileModel(config, defaultTrainingConfig)).not.toThrow();
		const model = compileModel(config, defaultTrainingConfig);
		model.dispose();
	});

	it("compiles with all optimizer types", () => {
		const baseConfig: NetworkConfig = {
			inputShape: [28, 28, 1],
			layers: [
				{ type: "flatten" },
				{ type: "dense", units: 10, activation: "softmax" },
			],
		};

		const optimizers = ["adam", "sgd", "rmsprop", "adagrad"] as const;
		for (const optimizer of optimizers) {
			const model = compileModel(baseConfig, {
				...defaultTrainingConfig,
				optimizer,
			});
			expect(model).toBeDefined();
			model.dispose();
		}
	});

	it("compiles with all supported activation functions", () => {
		const activations = [
			"relu",
			"sigmoid",
			"tanh",
			"linear",
			"elu",
			"selu",
			"swish",
		] as const;

		for (const activation of activations) {
			const config: NetworkConfig = {
				inputShape: [4],
				layers: [
					{ type: "dense", units: 8, activation },
					{ type: "dense", units: 2, activation: "softmax" },
				],
			};
			expect(() => compileModel(config, defaultTrainingConfig)).not.toThrow();
			const model = compileModel(config, defaultTrainingConfig);
			model.dispose();
		}
	});
});

describe("seeded initializers", () => {
	const net: NetworkConfig = {
		inputShape: [28, 28, 1],
		layers: [
			{ type: "flatten" },
			{ type: "dense", units: 16, activation: "relu" },
			{ type: "dense", units: 10, activation: "softmax" },
		],
	};
	const first = (seed?: number) => {
		const model = compileModel(net, { ...defaultTrainingConfig, seed });
		const values = Array.from(
			model.layers[1].getWeights()[0].dataSync().slice(0, 8),
		);
		model.dispose();
		return values;
	};

	it("starts from the same weights for the same seed", () => {
		expect(first(5)).toEqual(first(5));
		expect(first(5)).not.toEqual(first(6));
	});
});

describe("seeded dropout", () => {
	const net: NetworkConfig = {
		inputShape: [12],
		layers: [
			{ type: "dense", units: 16, activation: "relu" },
			{ type: "dropout", rate: 0.5 },
			{ type: "dense", units: 3, activation: "softmax" },
		],
	};
	const build = (seed?: number) =>
		compileModel(net, { ...defaultTrainingConfig, seed });

	it("blocks other inputs in each batch, and the same ones in each run", () => {
		const masks = (seed: number) => {
			const layer = build(seed).layers[1];
			return [1, 2, 3].map(() =>
				(layer.apply(tf.ones([4, 16]), { training: true }) as tf.Tensor)
					.dataSync()
					.join(),
			);
		};
		expect(new Set(masks(5)).size).toBe(3);
		expect(masks(5)).toEqual(masks(5));
		expect(masks(5)).not.toEqual(masks(6));
		expect(masks(5)[0]).toMatch(/0/);
		expect(masks(5)[0]).toMatch(/2/); // what is left is scaled up
	});

	it("lets everything through when it is not training", () => {
		const out = build(5).layers[1].apply(tf.ones([1, 16])) as tf.Tensor;
		expect(out.dataSync().every((v) => v === 1)).toBe(true);
	});

	it("ends two short runs on the same weights, and only with a seed", async () => {
		const xs = tf.randomUniform([40, 12], 0, 1, "float32", 9);
		const ys = tf.oneHot(tf.range(0, 40, 1, "int32").mod(3).toInt(), 3);
		const train = async (seed?: number) => {
			const model = build(seed);
			await model.fit(xs, ys, { epochs: 3, batchSize: 8, shuffle: false });
			return model.getWeights().map((w) => Array.from(w.dataSync()));
		};
		expect(await train(5)).toEqual(await train(5));
		expect(await train(0)).toEqual(await train(0));
		expect(await train()).not.toEqual(await train());
	});

	it("gives every layer its own seed, seed 0 included", () => {
		const twins: NetworkConfig = {
			inputShape: [16],
			layers: [
				{ type: "dropout", rate: 0.5 },
				{ type: "dropout", rate: 0.5 },
				{ type: "dense", units: 16, activation: "relu" },
				{ type: "dense", units: 16, activation: "relu" },
			],
		};
		for (const seed of [0, 5]) {
			const config = { ...defaultTrainingConfig, seed };
			const { layers } = compileModel(twins, config);
			const kernel = (i: number) => layers[i].getWeights()[0].dataSync().join();
			expect(kernel(2)).not.toBe(kernel(3));
			const [a, b] = [layers[0].getConfig(), layers[1].getConfig()];
			expect(a).toMatchObject({ rate: 0.5, seed: expect.any(Number) });
			expect(a.seed).not.toBe(b.seed);
		}
	});
});
