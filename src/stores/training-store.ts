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
	runId: number; // goes up with each start and reset, so late news of an old run is dropped
	runNetwork: string | null; // the network the results belong to, see networkKey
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
	drawnScore: number | null; // percent right on fresh drawn digits
	realScore: number | null; // percent right on the 1,000 visible real digits
	bestReal: number | null; // best real score of earlier runs, kept in this browser
	sealedScore: number | null; // percent right on the sealed set, on request

	setStatus(status: TrainingStatus): void;
	setProgress(epoch: number, batch: number, totalBatches: number): void;
	appendMetrics(point: MetricsHistoryPoint): void;
	setWeights(snapshots: WeightSnapshot[]): void;
	setConfusionMatrix(matrix: number[][]): void;
	setTestMetrics(metrics: { loss: number; accuracy: number }): void;
	setDataset(id: DatasetId): void;
	setDatasetId(datasetId: DatasetId): void;
	setTrainingConfig(trainingConfig: TrainingConfig): void;
	setError(message: string): void;
	updateTrainingConfig(update: Partial<TrainingConfig>): void;
	setDatasetLoadProgress(progress: number): void;
	setScores(drawn: number | null, real: number | null): void;
	setBestReal(best: number | null): void;
	setSealedScore(score: number | null): void;
	beginRun(epochs: number, network: string): number;
	reset(): void;
}

/** What a run fills in. Both a new run and Reset clear it. */
const NO_RESULTS = {
	currentEpoch: 0,
	currentBatch: 0,
	totalBatches: 0,
	metricsHistory: [] as MetricsHistoryPoint[],
	testMetrics: null as { loss: number; accuracy: number } | null,
	latestWeights: [] as WeightSnapshot[],
	latestConfusionMatrix: null as number[][] | null,
	errorMessage: null,
	datasetLoadProgress: 0,
	drawnScore: null as number | null,
	realScore: null as number | null,
	sealedScore: null as number | null,
};

const INITIAL_STATE = {
	...NO_RESULTS,
	status: "idle" as TrainingStatus,
	runId: 0,
	runNetwork: null as string | null,
	totalEpochs: DEFAULT_TRAINING_CONFIG.epochs,
	datasetId: DEFAULT_DATASET_ID as DatasetId,
	trainingConfig: DEFAULT_TRAINING_CONFIG,
	bestReal: null as number | null,
};

/** From the start of a run to its end, pauses included, the settings are locked. */
export const settingsLocked = (state: TrainingStore) =>
	["loading", "training", "paused"].includes(state.status);

export const useTrainingStore = create<TrainingStore>()(
	devtools(
		(set, get) => ({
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

			setScores(drawnScore, realScore) {
				set({ drawnScore, realScore }, false, "setScores");
			},

			setBestReal(bestReal) {
				set({ bestReal }, false, "setBestReal");
			},

			setSealedScore(sealedScore) {
				set({ sealedScore }, false, "setSealedScore");
			},

			/** Start a run and return its id. */
			beginRun(totalEpochs, runNetwork) {
				const { runId } = get();
				set(
					{
						...NO_RESULTS,
						status: "loading",
						runId: runId + 1,
						runNetwork,
						totalEpochs,
					},
					false,
					"beginRun",
				);
				return runId + 1;
			},

			reset() {
				set(
					(state) => ({
						...NO_RESULTS,
						status: "idle",
						runId: state.runId + 1,
						runNetwork: null,
						totalEpochs: DEFAULT_TRAINING_CONFIG.epochs,
					}),
					false,
					"reset",
				);
			},
		}),
		{ name: "training-store" },
	),
);
