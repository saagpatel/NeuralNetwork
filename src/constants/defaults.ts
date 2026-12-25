import type { TrainingConfig } from "@/types";

export const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
	optimizer: "adam",
	learningRate: 0.001,
	batchSize: 64,
	epochs: 5,
	validationSplit: 0.2,
	regularization: "none",
	regularizationRate: 0.0001,
	seed: 1,
};

export const DEFAULT_SNAPSHOT_EVERY_N_BATCHES = 10;

export const DEFAULT_DATASET_ID = "drawn" as const;
