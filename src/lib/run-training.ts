import * as Comlink from "comlink";
import { validateArchitecture } from "@/lib/architecture-validator";
import { saveBestReal } from "@/lib/best-real";
import { networkKey, setupOf } from "@/lib/run-setup";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import type { TrainingUpdate } from "@/types";
import { getTrainingWorker, renewTrainingWorker } from "@/workers/training.api";

interface FinalMetrics {
	trainLoss: number;
	trainAccuracy: number;
	testLoss: number;
	testAccuracy: number;
}

function onUpdate(update: TrainingUpdate) {
	const store = useTrainingStore.getState();
	// A batch that ends after Pause was pressed must not undo it.
	if (store.status === "loading") store.setStatus("training");
	store.setProgress(update.epoch, update.batch, update.totalBatches);
	if (update.weightSnapshots.length > 0) {
		store.setWeights(update.weightSnapshots);
	}
	// Append metrics only on epoch-end (valLoss non-null)
	if (update.valLoss !== null) {
		store.appendMetrics({
			epoch: update.epoch,
			trainLoss: update.trainLoss,
			penalty: update.penalty,
			trainAccuracy: update.trainAccuracy,
			valLoss: update.valLoss,
			valAccuracy: update.valAccuracy ?? 0,
		});
	}
	if (update.drawnScore !== undefined) {
		store.setScores(update.drawnScore, update.realScore ?? null);
	}
	if (update.confusionMatrix) {
		store.setConfusionMatrix(update.confusionMatrix);
	}
}

function onComplete(metrics: FinalMetrics) {
	const store = useTrainingStore.getState();
	store.setStatus("complete");
	const { realScore, bestReal } = store;
	if (realScore !== null && (bestReal === null || realScore > bestReal)) {
		store.setBestReal(realScore);
		saveBestReal(realScore);
	}
	store.setTestMetrics({
		loss: metrics.testLoss,
		accuracy: metrics.testAccuracy,
	});
}

/**
 * Train with the current settings. Resolves when the run ends: true if it ran to
 * the end, false if it failed, or was reset or replaced by a newer run.
 */
export async function startTraining(): Promise<boolean> {
	const setup = setupOf({
		...useArchitectureStore.getState(),
		...useTrainingStore.getState(),
		...useUIStore.getState(),
	});
	const { layers, inputShape, datasetId, config } = setup;
	if (
		validateArchitecture(layers, inputShape).some((e) => e.severity === "error")
	)
		return false;

	// This takes down the old results: they belong to the network it replaces.
	const store = useTrainingStore.getState();
	const runId = store.beginRun(config.epochs, networkKey(setup));
	const current = () => useTrainingStore.getState().runId === runId;
	// A run that was reset or replaced can still send news. Drop it.
	const whileCurrent = <T>(handle: (value: T) => void) =>
		Comlink.proxy(async (value: T) => {
			if (current()) handle(value);
		});

	const failed = () =>
		current() && useTrainingStore.getState().status === "error";

	try {
		const { api, failure } = getTrainingWorker();
		const run = api.start(
			{ layers, inputShape },
			config,
			datasetId,
			useUIStore.getState().snapshotEveryNBatches,
			whileCurrent(onUpdate),
			whileCurrent(onComplete),
			whileCurrent((msg: string) => useTrainingStore.getState().setError(msg)),
			whileCurrent((p: number) =>
				useTrainingStore.getState().setDatasetLoadProgress(p),
			),
		);
		await Promise.race([run, failure]);
	} catch (err) {
		if (current())
			useTrainingStore
				.getState()
				.setError(err instanceof Error ? err.message : String(err));
	}
	if (failed()) void renewTrainingWorker(failed);
	return current() && useTrainingStore.getState().status === "complete";
}

/** Pause or resume. Status first: if the run ends meanwhile, "complete" has the last word. */
export async function togglePause(): Promise<void> {
	const store = useTrainingStore.getState();
	const pausing = store.status === "training";
	store.setStatus(pausing ? "paused" : "training");
	const { api } = getTrainingWorker();
	await (pausing ? api.pause() : api.resume());
}

/** Cancel the run and clear its results. The loaded worker stays: offline, a new one might not load. */
export async function resetTraining(): Promise<void> {
	useTrainingStore.getState().reset();
	await getTrainingWorker().api.reset();
}
