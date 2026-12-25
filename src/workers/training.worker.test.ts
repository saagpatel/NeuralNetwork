import * as tf from "@tensorflow/tfjs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import { buildDrawnDataset } from "@/lib/drawn-dataset";
import type {
	NetworkConfig,
	PruneReading,
	TrainingConfig,
	TrainingUpdate,
} from "@/types";

type Worker = Record<
	| "getActivationsBatch"
	| "getTestSamples"
	| "scoreSealed"
	| "pruneScores"
	| "start"
	| "pause"
	| "resume"
	| "reset",
	(...args: unknown[]) => Promise<unknown>
>;
const hold = vi.hoisted(() => ({
	worker: null as unknown,
	loseGraphics: () => undefined as void,
	checkGraphics: async () => undefined,
}));
vi.mock("comlink", () => ({ expose: (api: unknown) => (hold.worker = api) }));
vi.mock("@/lib/backend-selector", () => ({
	initTFBackend: async () => "cpu",
	onGraphicsLost: (tell: () => void) => (hold.loseGraphics = tell),
	checkGraphics: () => hold.checkGraphics(),
}));
// A hosted set needs files. Drawn digits stand in for them here.
vi.mock("@/lib/dataset-loader", () => ({
	loadDataset: async (
		_id: string,
		_progress: unknown,
		config: TrainingConfig,
	) => buildDrawnDataset(config),
}));

let worker: Worker;
beforeAll(async () => {
	await tf.setBackend("cpu");
	await import("./training.worker");
	worker = hold.worker as Worker;
});

const net = (units: number): NetworkConfig => ({
	inputShape: [28, 28, 1],
	layers: [
		{ type: "flatten" },
		{ type: "dropout", rate: 0.2 },
		{ type: "dense", units, activation: "softmax" },
	],
});

/** A run on 200 digits, 3 batches an epoch, reporting every batch. */
function run(
	change: Partial<TrainingConfig> = {},
	units = 10,
	dataset = "drawn",
) {
	const updates: TrainingUpdate[] = [];
	const [onComplete, onError] = [vi.fn(), vi.fn()];
	const config = {
		...DEFAULT_TRAINING_CONFIG,
		maxTrainSamples: 200,
		epochs: 2,
		...change,
	};
	const update = (u: TrainingUpdate) => updates.push(u);
	const done = worker.start(
		...[net(units), config, dataset, 1, update],
		...[onComplete, onError, () => undefined],
	);
	return { updates, onComplete, onError, done };
}

/** What a run ended with. Layer names count up, so they are left out. */
function result(updates: TrainingUpdate[]) {
	const last = updates.at(-1);
	const weights = last?.weightSnapshots.map((s) => [s.weights, s.biases]);
	return { weights, drawn: last?.drawnScore, real: last?.realScore };
}

describe("training worker", { timeout: 30_000 }, () => {
	it("gives the same weights and scores for the same seed, with dropout", async () => {
		const ends = [];
		for (let i = 0; i < 2; i++) {
			const { updates, onComplete, done } = run();
			await done;
			expect(onComplete).toHaveBeenCalledOnce();
			ends.push(result(updates));
		}
		expect(ends[0].weights).toHaveLength(1);
		expect(ends[0].real).toBeGreaterThan(10);
		expect(ends[1]).toEqual(ends[0]);
		const other = run({ seed: 2 });
		await other.done;
		expect(result(other.updates).weights).not.toEqual(ends[0].weights);
	});

	it("scores the sealed set with the weights it trained", async () => {
		// Untrained, this network gets about one digit in ten.
		await run({ maxTrainSamples: 1000, epochs: 3, learningRate: 0.01 }).done;
		expect(await worker.scoreSealed()).toBeGreaterThan(40);
	});

	it("prunes a copy: a high cut changes the score, and 0 is always the network itself", async () => {
		const learned = { maxTrainSamples: 1000, epochs: 3, learningRate: 0.01 };
		const { updates, done } = run(learned);
		await done;
		const read = async (...fractions: number[]) =>
			(await worker.pruneScores(fractions)) as PruneReading[];
		const tensors = tf.memory().numTensors;
		const [uncut] = await read(0);
		const score = updates.at(-1)?.realScore;
		expect(uncut).toEqual({ fraction: 0, score, kept: 7840, total: 7840 });
		const [cut, again] = await read(0.99, 0);
		expect(cut).toMatchObject({ fraction: 0.99, kept: 79 });
		expect(cut.score).toBeLessThan(uncut.score - 5);
		expect(again).toEqual(uncut);
		expect(tf.memory().numTensors).toBe(tensors);
	});

	it("gives no real score for a network trained on other digits", async () => {
		const { updates, done } = run({}, 10, "mnist");
		await done;
		expect(updates.at(-1)?.realScore).toBeNull();
		expect(await worker.pruneScores([0])).toBeNull();
		expect(await worker.scoreSealed()).toBeNull();
	});

	it("draws its digits with the seed and pen of the run", async () => {
		const pen = { seed: 5, wobble: 0.2, slant: -0.3, thickness: 1.4 };
		await run(pen).done;
		const { xs } = (await worker.getTestSamples(3)) as { xs: number[][][][] };
		const config = { ...DEFAULT_TRAINING_CONFIG, ...pen };
		const { testImages } = buildDrawnDataset(config);
		expect(xs.flat(3)).toEqual(Array.from(testImages.subarray(0, 3 * 784)));
	});

	it("reports the error without the penalty, for batches and epochs", async () => {
		// Steps this small leave the weights as they are, so the penalty stays
		// what it was and the error is the one a run without a penalty reports.
		// 400 digits in batches of 256 leave a short last batch.
		const small = { optimizer: "sgd", learningRate: 1e-7 } as const;
		const change = { ...small, maxTrainSamples: 500, batchSize: 256 };
		const plain = run(change);
		await plain.done;
		const l1 = run({
			...change,
			regularization: "l1",
			regularizationRate: 0.1,
		});
		await l1.done;
		expect(l1.updates).toHaveLength(6); // two batches and an end, twice
		for (const [i, update] of l1.updates.entries()) {
			const { weights } = update.weightSnapshots[0];
			const sum = weights.reduce((total, w) => total + Math.abs(w), 0);
			expect(update.penalty).toBeCloseTo(0.1 * sum, 2);
			expect(update.trainLoss).toBeCloseTo(plain.updates[i].trainLoss, 2);
			expect(plain.updates[i].penalty).toBe(0);
		}

		// With real steps the epoch's penalty weighs its two batches by size.
		const big = run({ ...change, regularization: "l1", learningRate: 0.1 });
		await big.done;
		const [first, last, epoch] = big.updates.map((u) => u.penalty);
		expect(Math.abs(first - last)).toBeGreaterThan(1e-4);
		expect(epoch).toBeCloseTo((256 * first + 144 * last) / 400, 6);
	});

	it("fits every digit but the validation ones, in a new order each epoch", async () => {
		const pixels = (data: Float32Array) =>
			Array.from({ length: data.length / 784 }, (_, i) =>
				data.subarray(i * 784, (i + 1) * 784).join(),
			);
		const fits: { fitted: string[]; held: string[]; labels: number[] }[] = [];
		const real = tf.LayersModel.prototype.fit;
		const spy = vi
			.spyOn(tf.LayersModel.prototype, "fit")
			.mockImplementation(function (this: tf.LayersModel, x, y, args) {
				const [valX] = args?.validationData as tf.Tensor[];
				fits.push({
					fitted: pixels((x as tf.Tensor).dataSync() as Float32Array),
					held: pixels(valX.dataSync() as Float32Array),
					labels: Array.from((y as tf.Tensor).argMax(-1).dataSync()),
				});
				expect(args?.shuffle).toBe(false); // the order given is the order used
				return real.call(this, x, y, args);
			});
		await run().done;
		spy.mockRestore();

		const drawn = pixels(
			buildDrawnDataset(DEFAULT_TRAINING_CONFIG).trainImages.subarray(
				0,
				200 * 784,
			),
		);
		expect(fits).toHaveLength(2);
		for (const { fitted, held, labels } of fits) {
			expect(held).toEqual(drawn.slice(160));
			expect([...fitted].sort()).toEqual(drawn.slice(0, 160).sort());
			expect(fitted).not.toEqual(drawn.slice(0, 160));
			// Each digit kept its own label: digit i is drawn as i modulo 10.
			expect(labels).toEqual(fitted.map((d) => drawn.indexOf(d) % 10));
		}
		expect(fits[1].fitted).not.toEqual(fits[0].fitted);
	});

	it("reset ends the run, forgets its network, and the next run is untouched", async () => {
		const alone = run();
		await alone.done;
		expect(await worker.scoreSealed()).toBeGreaterThan(10);

		// Epochs this short end before TF.js would let a message in.
		const old = run({ epochs: 200, seed: 7, maxTrainSamples: 20 });
		await vi.waitFor(
			() => expect(old.updates.length).toBeGreaterThan(1),
			15_000,
		);
		await worker.reset();
		expect(await worker.scoreSealed()).toBeNull();
		const next = run(); // starts while the old one is still winding down
		await Promise.all([old.done, next.done]);
		expect(old.onComplete).not.toHaveBeenCalled();
		expect(old.onError).not.toHaveBeenCalled();
		expect(result(next.updates)).toEqual(result(alone.updates));
	});

	it("pause holds within an epoch, and reset ends a paused run", async () => {
		const paused = run({ maxTrainSamples: 6000, batchSize: 16 }); // 300 batches
		await vi.waitFor(
			() => expect(paused.updates.length).toBeGreaterThan(1),
			15_000,
		);
		await worker.pause();
		await new Promise((r) => setTimeout(r, 300)); // the batch under way may end
		const count = paused.updates.length;
		await new Promise((r) => setTimeout(r, 500));
		expect(paused.updates.length).toBe(count);
		await worker.resume();
		await vi.waitFor(
			() => expect(paused.updates.length).toBeGreaterThan(count),
			15_000,
		);
		await worker.pause();
		await worker.reset();
		await paused.done;
		expect(paused.updates.length).toBeLessThan(300);
		expect(paused.onComplete).not.toHaveBeenCalled();
	});

	it("gives no score once the graphics device is gone, and does not complete", async () => {
		const gone = async () => {
			throw new Error("lost");
		};
		const alive = hold.checkGraphics;
		await run().done;
		hold.checkGraphics = gone;
		await expect(worker.scoreSealed()).rejects.toThrow("lost");
		await expect(worker.pruneScores([0])).rejects.toThrow("lost");
		await expect(worker.getActivationsBatch([0])).rejects.toThrow("lost");
		const early = run();
		await early.done;
		expect(early.updates.every((u) => u.valLoss === null)).toBe(true);
		// Lost only after the last epoch was scored: two epochs, then the end.
		let checks = 0;
		hold.checkGraphics = () => (++checks > 2 ? gone() : alive());
		const late = run();
		await late.done;
		hold.checkGraphics = alive;
		for (const { onComplete, onError } of [early, late]) {
			expect(onError).toHaveBeenCalledExactlyOnceWith("lost");
			expect(onComplete).not.toHaveBeenCalled();
		}
	});

	it("breaks out loud when the graphics device is lost, so the page drops it", async () => {
		await run({ epochs: 1 }).done;
		const later = vi.spyOn(globalThis, "setTimeout");
		later.mockReturnValue(0 as unknown as ReturnType<typeof setTimeout>);
		hold.loseGraphics();
		const [breaks] = later.mock.calls[0];
		later.mockRestore();
		expect(breaks).toThrow("Graphics device lost");
	});

	it("ends only after the page has heard how the run went", async () => {
		for (const units of [10, 11]) {
			const { onComplete, onError, done } = run({ epochs: 1 }, units);
			const news = units === 10 ? onComplete : onError;
			let heard: () => void = () => undefined;
			news.mockReturnValue(new Promise<void>((r) => (heard = r)));
			let ended = false;
			void done.then(() => (ended = true));
			await vi.waitFor(() => expect(news).toHaveBeenCalledOnce(), 15_000);
			await new Promise((r) => setTimeout(r, 50));
			expect(ended).toBe(false);
			heard();
			await done;
		}
	});

	it("frees its tensors after a run, a score and a failed run", async () => {
		await run().done;
		const before = tf.memory().numTensors;
		await run().done;
		await worker.scoreSealed();
		await worker.getTestSamples(20);
		expect(await worker.getActivationsBatch([0, 1])).toHaveLength(2);
		expect(tf.memory().numTensors).toBe(before);
		for (let i = 0; i < 2; i++) {
			const { onError, done } = run({}, 11); // 11 outputs for 10 digits
			await done;
			expect(onError).toHaveBeenCalledOnce();
		}
		expect(tf.memory().numTensors).toBe(before);
	});
});
