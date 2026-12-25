import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import type { DatasetId, LayerConfig, TrainingConfig } from "@/types";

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
export const setupKey = ({ config, ...rest }: RunSetup) =>
	JSON.stringify([rest, { ...config, regularization: "" }]);

/** False when the network on screen is not the one the results belong to. */
export function useResultsFit(): boolean {
	const layers = useArchitectureStore((s) => s.layers);
	const inputShape = useArchitectureStore((s) => s.inputShape);
	const datasetId = useTrainingStore((s) => s.datasetId);
	const ran = useTrainingStore((s) => s.runNetwork);
	return ran === null || ran === networkKey({ layers, inputShape, datasetId });
}
