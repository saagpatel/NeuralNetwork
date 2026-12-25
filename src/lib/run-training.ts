import * as Comlink from "comlink";
import { validateArchitecture } from "@/lib/architecture-validator";
import { saveBestReal } from "@/lib/best-real";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import type {
	DatasetId,
	LayerConfig,
	TrainingConfig,
	TrainingUpdate,
} from "@/types";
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

/** Everything that decides how a run goes. Read once, so nothing can change under it. */
export interface RunSetup {
	layers: LayerConfig[];
	inputShape: number[];
	datasetId: DatasetId;
	config: TrainingConfig;
}

type Choices = Pick<RunSetup, "layers" | "inputShape" | "datasetId"> & {
	trainingConfig: TrainingConfig;
	overfittingMode: boolean;
};

export function setupOf(choices: Choices): RunSetup {
	const { layers, inputShape, datasetId, trainingConfig } = choices;
	const config = choices.overfittingMode
		? { ...trainingConfig, maxTrainSamples: 500, epochs: 50 }
		: trainingConfig;
	return { layers, inputShape, datasetId, config };
}

const currentSetup = () =>
	setupOf({
		...useArchitectureStore.getState(),
		...useTrainingStore.getState(),
		...useUIStore.getState(),
	});

/** Two setups with the same key differ at most in the kind of regularization. */
export const setupKey = ({ config, ...rest }: RunSetup) =>
	JSON.stringify([rest, { ...config, regularization: "" }]);

const messageOf = (err: unknown) =>
	err instanceof Error ? err.message : String(err);

/** Train with the current settings. */
export const startTraining = () => train(currentSetup(), false);

/**
 * Resolves when the run ends: true if it ran to the end and was scored, false if
 * something failed, or if it was reset or replaced by a newer run.
 */
async function train(setup: RunSetup, comparing: boolean): Promise<boolean> {
	const { layers, inputShape, datasetId, config } = setup;
	if (
		validateArchitecture(layers, inputShape).some((e) => e.severity === "error")
	)
		return false;

	const store = useTrainingStore.getState();
	// This takes down the old results: they belong to the network it replaces.
	const kind = config.regularization;
	const runId = store.beginRun(
		config.epochs,
		datasetId,
		comparing ? kind : null,
	);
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
			datasetId,
			useUIStore.getState().snapshotEveryNBatches,
			whileCurrent(onUpdate),
			whileCurrent(onComplete),
			whileCurrent((msg: string) => useTrainingStore.getState().setError(msg)),
			whileCurrent((p: number) =>
				useTrainingStore.getState().setDatasetLoadProgress(p),
			),
		);
	} catch (err) {
		if (current()) useTrainingStore.getState().setError(messageOf(err));
		return false;
	}

	const finished = () =>
		current() && useTrainingStore.getState().status === "complete";
	if (!finished()) return false;
	try {
		const points = await getTrainingWorker().api.pruneScores(PRUNE_FRACTIONS);
		if (!finished()) return false;
		if (points) {
			const curve = { rate: config.regularizationRate, points };
			store.setPruneCurve(kind, curve, setupKey(setup));
			store.setPruned(points[0]); // nothing cut yet: the slider starts at 0
		}
		return true;
	} catch (err) {
		// The network is trained and its scores stand. Only the pruning is missing.
		if (current()) store.setPruneError(messageOf(err));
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

/** Goes up with each comparison, so an older one that is ending leaves the new one alone. */
let comparison = 0;

/**
 * Train once each with no penalty, L1 and L2, so the prune chart has all three
 * lines. All three use the settings of this moment. The menu keeps its choice.
 */
export async function compareRegularizers(): Promise<void> {
	const setup = currentSetup();
	const mine = ++comparison;
	useTrainingStore.getState().clearPruneCurves();
	for (const regularization of ["none", "l1", "l2"] as const) {
		const config = { ...setup.config, regularization };
		if (!(await train({ ...setup, config }, true))) break;
	}
	if (mine === comparison) useTrainingStore.getState().endComparison();
}
