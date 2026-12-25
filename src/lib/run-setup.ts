import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import type { DatasetId, LayerConfig, TrainingConfig } from "@/types";
import { drawParamsOf } from "./drawn-dataset";

/** Everything that decides how a run goes. Read once, so nothing can change under it. */
export interface RunSetup {
	layers: LayerConfig[];
	inputShape: number[];
	datasetId: DatasetId;
	config: TrainingConfig;
}

type Choices = Omit<RunSetup, "config"> & {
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

/** Results belong to one network, trained on one dataset. */
export const networkKey = (setup: Omit<RunSetup, "config">) =>
	JSON.stringify([setup.layers, setup.inputShape, setup.datasetId]);

/** Two setups with the same key differ at most in the kind of regularization. */
export function setupKey(setup: RunSetup): string {
	// An unset pen counts as the default one, and the order of the keys not at all.
	const { regularization: _kind, ...config } = setup.config;
	const settings = { ...config, ...drawParamsOf(setup.config) };
	return JSON.stringify([networkKey(setup), Object.entries(settings).sort()]);
}

/** False when the network on screen is not the one the results belong to. */
export function useResultsFit(): boolean {
	const layers = useArchitectureStore((s) => s.layers);
	const inputShape = useArchitectureStore((s) => s.inputShape);
	const datasetId = useTrainingStore((s) => s.datasetId);
	// The network of the last run, once that run has something to show.
	const ran = useTrainingStore((s) =>
		s.status === "complete" || s.metricsHistory.length + s.latestWeights.length
			? s.runNetwork
			: null,
	);
	return ran === null || ran === networkKey({ layers, inputShape, datasetId });
}
