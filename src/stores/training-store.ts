import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
	DEFAULT_DATASET_ID,
	DEFAULT_TRAINING_CONFIG,
} from "@/constants/defaults";
import type {
	DatasetId,
	MetricsHistoryPoint,
	TrainingConfig,
	WeightSnapshot,
} from "@/types";

type TrainingStatus =
	| "idle"
	| "loading"
	| "training"
	| "paused"
	| "complete"
	| "error";

interface TrainingStore {
	status: TrainingStatus;
	currentEpoch: number;
	currentBatch: number;
	totalBatches: number;
	metricsHistory: MetricsHistoryPoint[];
	testMetrics: { loss: number; accuracy: number } | null;
	totalEpochs: number;
	latestWeights: WeightSnapshot[];
	latestConfusionMatrix: number[][] | null;
	errorMessage: string | null;
	datasetId: DatasetId;
	trainingConfig: TrainingConfig;
	datasetLoadProgress: number; // 0–1, updated during dataset download

	setStatus(status: TrainingStatus): void;
	setProgress(epoch: number, batch: number, totalBatches: number): void;
	appendMetrics(point: MetricsHistoryPoint): void;
	setWeights(snapshots: WeightSnapshot[]): void;
	setConfusionMatrix(matrix: number[][]): void;
	setTestMetrics(metrics: { loss: number; accuracy: number }): void;
	setTotalEpochs(epochs: number): void;
	setDataset(id: DatasetId): void;
	setDatasetId(datasetId: DatasetId): void;
	setTrainingConfig(trainingConfig: TrainingConfig): void;
	setError(message: string): void;
	updateTrainingConfig(update: Partial<TrainingConfig>): void;
	setDatasetLoadProgress(progress: number): void;
	reset(): void;
}

const INITIAL_STATE = {
	status: "idle" as TrainingStatus,
	currentEpoch: 0,
	currentBatch: 0,
	totalBatches: 0,
	metricsHistory: [] as MetricsHistoryPoint[],
	testMetrics: null as { loss: number; accuracy: number } | null,
	totalEpochs: DEFAULT_TRAINING_CONFIG.epochs,
	latestWeights: [] as WeightSnapshot[],
	latestConfusionMatrix: null as number[][] | null,
	errorMessage: null,
	datasetId: DEFAULT_DATASET_ID as DatasetId,
	trainingConfig: DEFAULT_TRAINING_CONFIG,
	datasetLoadProgress: 0,
};

export const useTrainingStore = create<TrainingStore>()(
	devtools(
		(set) => ({
			...INITIAL_STATE,

			setStatus(status) {
				set({ status }, false, "setStatus");
			},

			setProgress(epoch, batch, totalBatches) {
				set(
					{ currentEpoch: epoch, currentBatch: batch, totalBatches },
					false,
					"setProgress",
				);
			},

			appendMetrics(point) {
				set(
					(state) => ({ metricsHistory: [...state.metricsHistory, point] }),
					false,
					"appendMetrics",
				);
			},

			setWeights(snapshots) {
				set({ latestWeights: snapshots }, false, "setWeights");
			},

			setConfusionMatrix(matrix) {
				set({ latestConfusionMatrix: matrix }, false, "setConfusionMatrix");
			},

			setTestMetrics(testMetrics) {
				set({ testMetrics }, false, "setTestMetrics");
			},

			setTotalEpochs(totalEpochs) {
				set({ totalEpochs }, false, "setTotalEpochs");
			},

			setDataset(id) {
				set(
					({ trainingConfig }) => ({
						datasetId: id,
						// Settings from an old link have no seed. Drawn digits need one.
						trainingConfig:
							id === "drawn" && trainingConfig.seed === undefined
								? { ...trainingConfig, seed: DEFAULT_TRAINING_CONFIG.seed }
								: trainingConfig,
					}),
					false,
					"setDataset",
				);
			},

			setDatasetId(datasetId) {
				set({ datasetId }, false, "setDatasetId");
			},

			setTrainingConfig(trainingConfig) {
				set({ trainingConfig }, false, "setTrainingConfig");
			},

			setError(message) {
				set({ status: "error", errorMessage: message }, false, "setError");
			},

			updateTrainingConfig(update) {
				set(
					(state) => ({
						trainingConfig: { ...state.trainingConfig, ...update },
					}),
					false,
					"updateTrainingConfig",
				);
			},

			setDatasetLoadProgress(progress) {
				set({ datasetLoadProgress: progress }, false, "setDatasetLoadProgress");
			},

			reset() {
				set(
					{
						status: "idle",
						currentEpoch: 0,
						currentBatch: 0,
						totalBatches: 0,
						metricsHistory: [],
						testMetrics: null,
						totalEpochs: DEFAULT_TRAINING_CONFIG.epochs,
						latestWeights: [],
						latestConfusionMatrix: null,
						errorMessage: null,
					},
					false,
					"reset",
				);
			},
		}),
		{ name: "training-store" },
	),
);
