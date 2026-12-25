import * as Comlink from "comlink";
import type {
	DatasetId,
	LayerActivation,
	NetworkConfig,
	PruneReading,
	TrainingConfig,
	TrainingUpdate,
} from "@/types";

interface FinalMetrics {
	trainLoss: number;
	trainAccuracy: number;
	testLoss: number;
	testAccuracy: number;
}

export interface TrainingWorkerAPI {
	start(
		networkConfig: NetworkConfig,
		trainingConfig: TrainingConfig,
		datasetId: DatasetId,
		snapshotEveryNBatches: number,
		onUpdate: (update: TrainingUpdate) => void,
		// Both are waited for, so the page has the news before `start` resolves.
		onComplete: (finalMetrics: FinalMetrics) => void | Promise<void>,
		onError: (message: string) => void | Promise<void>,
		onLoadProgress: (progress: number) => void,
	): Promise<void>;
	pause(): Promise<void>;
	resume(): Promise<void>;
	reset(): Promise<void>;
	getActivations(sampleIndex: number): Promise<LayerActivation[]>;
	getActivationsBatch(sampleIndices: number[]): Promise<LayerActivation[][]>;
	getTestSamples(n: number): Promise<{ xs: number[][][]; ys: number[] }>;
	scoreSealed(): Promise<number | null>;
	pruneScores(fractions: number[]): Promise<PruneReading[] | null>;
}

interface Loaded {
	worker: Worker;
	api: Comlink.Remote<TrainingWorkerAPI>;
	/** Rejects if the worker's script cannot load or breaks. Race it with a call, which would never answer. */
	failure: Promise<never>;
}

let current: Loaded | null = null;

function load(): Loaded {
	const worker = new Worker(new URL("./training.worker.ts", import.meta.url), {
		type: "module",
	});
	const failure = new Promise<never>((_, reject) => {
		worker.addEventListener("error", (event) => {
			console.warn("Training worker failed", event.message);
			worker.terminate();
			if (current?.worker === worker) current = null; // the next call loads another
			reject(
				new Error(
					"The training code could not be loaded, or it stopped. Check your connection and press Train again.",
				),
			);
		});
	});
	failure.catch(() => undefined); // it may fail before anyone waits for it
	return { worker, api: Comlink.wrap<TrainingWorkerAPI>(worker), failure };
}

/**
 * Create (or return the existing) training Web Worker and its Comlink-wrapped API.
 * It is kept across train, pause, resume and reset.
 */
export function getTrainingWorker(): Loaded {
	current ??= load();
	return current;
}

/**
 * After a failed run, bring in a fresh worker: a graphics failure can last as
 * long as the worker does. The old one stays until the new one answers, so
 * nothing is lost offline, and stays for good if `unused` turns false meanwhile.
 */
export async function renewTrainingWorker(
	unused: () => boolean,
): Promise<void> {
	const next = load();
	const answers = await Promise.race([next.api.reset(), next.failure]).then(
		() => true,
		() => false,
	);
	if (answers && unused()) {
		current?.worker.terminate();
		current = next;
	} else next.worker.terminate();
}

/**
 * Terminate the worker and reset the singleton.
 * Call this when the playground unmounts or user navigates away.
 */
export function terminateTrainingWorker(): void {
	current?.worker.terminate();
	current = null;
}
