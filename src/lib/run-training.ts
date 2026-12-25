import * as Comlink from "comlink";
import { validateArchitecture } from "@/lib/architecture-validator";
import { saveBestReal } from "@/lib/best-real";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import type { PruneReading, TrainingConfig, TrainingUpdate } from "@/types";
import { getTrainingWorker } from "@/workers/training.api";

/** How much of the network is cut at each point of the prune chart. */
export const PRUNE_FRACTIONS = [0, 0.5, 0.8, 0.9, 0.95, 0.98, 0.99, 0.995];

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
	const { layers, inputShape } = useArchitectureStore.getState();
	if (
		validateArchitecture(layers, inputShape).some((e) => e.severity === "error")
	)
		return false;

	const store = useTrainingStore.getState();
	const { snapshotEveryNBatches, overfittingMode } = useUIStore.getState();
	const config = overfittingMode
		? { ...store.trainingConfig, maxTrainSamples: 500, epochs: 50 }
		: store.trainingConfig;
	// This takes down the old results: they belong to the network it replaces.
	const runId = store.beginRun(config.epochs);
	const current = () => useTrainingStore.getState().runId === runId;
	// A run that was reset or replaced can still send news. Drop it.
	const whileCurrent = <T>(handle: (value: T) => void) =>
		Comlink.proxy(async (value: T) => {
			if (current()) handle(value);
		});

	try {
		await getTrainingWorker().api.start(
			{ layers, inputShape },
			config,
			store.datasetId,
			snapshotEveryNBatches,
			whileCurrent(onUpdate),
			whileCurrent(onComplete),
			whileCurrent((msg: string) => useTrainingStore.getState().setError(msg)),
			whileCurrent((p: number) =>
				useTrainingStore.getState().setDatasetLoadProgress(p),
			),
		);
		const finished = () =>
			current() && useTrainingStore.getState().status === "complete";
		if (!finished()) return false;
		const points = await getTrainingWorker().api.pruneScores(PRUNE_FRACTIONS);
		if (!finished()) return false;
		if (points) keepPruneCurve(config, points);
		return true;
	} catch (err) {
		if (current())
			useTrainingStore
				.getState()
				.setError(err instanceof Error ? err.message : String(err));
		return false;
	}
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

/** Keep how the finished network scored at each pruning level. */
function keepPruneCurve(config: TrainingConfig, points: PruneReading[]) {
	const store = useTrainingStore.getState();
	store.setPruneCurve(config.regularization, {
		rate: config.regularizationRate,
		points,
	});
	store.setPruned(points[0]); // nothing cut yet: the slider starts at 0
}

/** Train once each with no penalty, L1 and L2, so the prune chart has all three lines. */
export async function compareRegularizers(): Promise<void> {
	const first = useTrainingStore.getState().trainingConfig.regularization;
	for (const kind of ["none", "l1", "l2"] as const) {
		useTrainingStore.getState().updateTrainingConfig({ regularization: kind });
		if (!(await startTraining())) break;
	}
	useTrainingStore.getState().updateTrainingConfig({ regularization: first });
}
