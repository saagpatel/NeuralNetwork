import * as Comlink from "comlink";
import { validateArchitecture } from "@/lib/architecture-validator";
import { keepBestReal } from "@/lib/best-real";
import { networkKey, type RunSetup, setupKey, setupOf } from "@/lib/run-setup";
import { useArchitectureStore } from "@/stores/architecture-store";
import { runPhase, useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import type { TrainingUpdate } from "@/types";
import { getTrainingWorker, renewTrainingWorker } from "@/workers/training.api";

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
	if (realScore !== null) store.setBestReal(keepBestReal(realScore, bestReal));
	store.setTestMetrics({
		loss: metrics.testLoss,
		accuracy: metrics.testAccuracy,
	});
}

const currentSetup = () =>
	setupOf({
		...useArchitectureStore.getState(),
		...useTrainingStore.getState(),
		...useUIStore.getState(),
	});

export const messageOf = (err: unknown) =>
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

	// This takes down the old results: they belong to the network it replaces.
	const store = useTrainingStore.getState();
	const kind = config.regularization;
	const runId = store.beginRun(
		config.epochs,
		networkKey(setup),
		comparing ? kind : null,
		kind,
	);
	const current = () => useTrainingStore.getState().runId === runId;
	// A run that was reset or replaced can still send news. Drop it.
	const whileCurrent = <T>(handle: (value: T) => void) =>
		Comlink.proxy(async (value: T) => {
			if (current()) handle(value);
		});

	const failed = () =>
		current() && useTrainingStore.getState().status === "error";

	const { api, failure } = getTrainingWorker();
	try {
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
		if (current()) useTrainingStore.getState().setError(messageOf(err));
	}
	if (failed()) void renewTrainingWorker(failed);

	const finished = () =>
		current() && useTrainingStore.getState().status === "complete";
	if (!finished()) return false;
	try {
		const scores = api.pruneScores(PRUNE_FRACTIONS);
		const points = await Promise.race([scores, failure]);
		if (!finished()) return false;
		if (points) {
			store.setPruneCurve(config.regularization, points, setupKey(setup));
			store.setPruned(points[0]); // nothing cut yet: the slider starts at 0
		}
		return true;
	} catch (err) {
		// The network is trained and its scores stand. Only the pruning is missing.
		if (current()) store.setPruneError(messageOf(err));
		return false;
	}
}

/**
 * Pause or resume. Status first: if the run ends meanwhile, "complete" has the
 * last word. A comparison remembers the pause and holds its next run.
 */
export async function togglePause(): Promise<void> {
	const store = useTrainingStore.getState();
	const pausing = runPhase(store) === "training";
	if (store.comparing !== null) store.setHeld(pausing);
	if (store.status === "complete") return; // between two runs: nothing to stop
	store.setStatus(pausing ? "paused" : "training");
	const { api } = getTrainingWorker();
	await (pausing ? api.pause() : api.resume());
}

/** Cancel the run and clear its results. The loaded worker stays: offline, a new one might not load. */
export async function resetTraining(): Promise<void> {
	useTrainingStore.getState().reset();
	await getTrainingWorker().api.reset();
}

/** Resolves once no pause is held. Reset and a new run end it too. */
const released = () =>
	new Promise<void>((done) => {
		if (!useTrainingStore.getState().held) return done();
		const stop = useTrainingStore.subscribe(({ held }) => {
			if (held) return;
			stop();
			done();
		});
	});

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
		if (regularization === "l2") break; // the last one: nothing left to hold
		const { runId } = useTrainingStore.getState();
		await released();
		if (useTrainingStore.getState().runId !== runId) break;
	}
	if (mine === comparison) useTrainingStore.getState().endComparison();
}
