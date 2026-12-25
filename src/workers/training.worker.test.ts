import * as tf from "@tensorflow/tfjs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import { buildDrawnDataset } from "@/lib/drawn-dataset";
import type { NetworkConfig, TrainingConfig, TrainingUpdate } from "@/types";

type Worker = Record<
	"getTestSamples" | "start",
	(...args: unknown[]) => Promise<unknown>
>;
const hold = vi.hoisted(() => ({ worker: null as unknown }));
vi.mock("comlink", () => ({ expose: (api: unknown) => (hold.worker = api) }));
vi.mock("@/lib/backend-selector", () => ({
	initTFBackend: async () => "cpu",
}));

let worker: Worker;
beforeAll(async () => {
	await tf.setBackend("cpu");
	await import("./training.worker");
	worker = hold.worker as Worker;
});

const net: NetworkConfig = {
	inputShape: [28, 28, 1],
	layers: [
		{ type: "flatten" },
		{ type: "dropout", rate: 0.2 },
		{ type: "dense", units: 10, activation: "softmax" },
	],
};

/** Train on 200 digits for 2 epochs and return the weights it ends with. */
async function train(change: Partial<TrainingConfig> = {}) {
	const updates: TrainingUpdate[] = [];
	const [onComplete, onError] = [vi.fn(), vi.fn()];
	const config = {
		...DEFAULT_TRAINING_CONFIG,
		maxTrainSamples: 200,
		epochs: 2,
		...change,
	};
	const update = (u: TrainingUpdate) => updates.push(u);
	await worker.start(
		...[net, config, "drawn", 1, update],
		...[onComplete, onError, () => undefined],
	);
	expect(onError).not.toHaveBeenCalled();
	expect(onComplete).toHaveBeenCalledOnce();
	return updates.at(-1)?.weightSnapshots.map((s) => [s.weights, s.biases]);
}

describe("training worker", { timeout: 30_000 }, () => {
	it("ends on the same weights for the same seed, and only then", async () => {
		const first = await train();
		expect(first).toHaveLength(1);
		expect(await train()).toEqual(first);
		expect(await train({ seed: 2 })).not.toEqual(first);
	});

	it("draws its digits with the seed and pen of the run", async () => {
		const pen = { seed: 5, wobble: 0.2, slant: -0.3, thickness: 1.4 };
		await train(pen);
		const { xs } = (await worker.getTestSamples(3)) as { xs: number[][][][] };
		const config = { ...DEFAULT_TRAINING_CONFIG, ...pen };
		const { testImages } = buildDrawnDataset(config);
		expect(xs.flat(3)).toEqual(Array.from(testImages.subarray(0, 3 * 784)));
	});
});
