import * as Comlink from "comlink";
import { validateArchitecture } from "@/lib/architecture-validator";
import { saveBestReal } from "@/lib/best-real";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import type { RegularizationType, TrainingUpdate } from "@/types";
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
	store.setStatus("training");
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

/** Train with the current settings. Resolves when the run ends. */
export async function startTraining(): Promise<void> {
	const { layers, inputShape } = useArchitectureStore.getState();
	if (
		validateArchitecture(layers, inputShape).some((e) => e.severity === "error")
	)
		return;

	const store = useTrainingStore.getState();
	const { snapshotEveryNBatches, overfittingMode } = useUIStore.getState();
	const config = overfittingMode
		? { ...store.trainingConfig, maxTrainSamples: 500, epochs: 50 }
		: store.trainingConfig;
	store.setStatus("loading");
	// The old scores and cuts belong to the network this run replaces.
	store.setScores(null, null);
	store.setSealedScore(null);
	store.setPruneFraction(0);
	store.setPruned(null);
	store.setTotalEpochs(config.epochs);

	try {
		await getTrainingWorker().api.start(
			{ layers, inputShape },
			config,
			store.datasetId,
			snapshotEveryNBatches,
			Comlink.proxy(async (u: TrainingUpdate) => onUpdate(u)),
			Comlink.proxy(async (m: FinalMetrics) => onComplete(m)),
			Comlink.proxy(async (msg: string) =>
				useTrainingStore.getState().setError(msg),
			),
			Comlink.proxy(async (p: number) =>
				useTrainingStore.getState().setDatasetLoadProgress(p),
			),
		);
		if (useTrainingStore.getState().status === "complete")
			await recordPruneCurve(config.regularization, config.regularizationRate);
	} catch (err) {
		useTrainingStore
			.getState()
			.setError(err instanceof Error ? err.message : String(err));
	}
}

/** Score the finished network at each pruning level and keep the curve. */
async function recordPruneCurve(kind: RegularizationType, rate: number) {
	const points = await getTrainingWorker().api.pruneScores(PRUNE_FRACTIONS);
	if (!points) return;
	const store = useTrainingStore.getState();
	store.setPruneCurve(kind, { rate, points });
	store.setPruned(points[0]); // nothing cut yet: the slider starts at 0
}

/** Train once each with no penalty, L1 and L2, so the prune chart has all three lines. */
export async function compareRegularizers(): Promise<void> {
	const first = useTrainingStore.getState().trainingConfig.regularization;
	for (const kind of ["none", "l1", "l2"] as const) {
		useTrainingStore.getState().reset();
		useTrainingStore.getState().updateTrainingConfig({ regularization: kind });
		await startTraining();
		if (useTrainingStore.getState().status !== "complete") break;
	}
	useTrainingStore.getState().updateTrainingConfig({ regularization: first });
}
