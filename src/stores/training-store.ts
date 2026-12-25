import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
	DEFAULT_DATASET_ID,
	DEFAULT_TRAINING_CONFIG,
} from "@/constants/defaults";
import type {
	DatasetId,
	MetricsHistoryPoint,
	PruneCurve,
	PruneReading,
	RegularizationType,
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
	drawnScore: number | null; // percent right on fresh drawn digits
	realScore: number | null; // percent right on the 1,000 visible real digits
	bestReal: number | null; // best real score of earlier runs, kept in this browser
	sealedScore: number | null; // percent right on the sealed set, on request
	pruneFraction: number; // 0 to 0.995 of the kernel weights cut
	pruned: PruneReading | null; // what the network does at that pruning
	pruneCurves: Partial<Record<RegularizationType, PruneCurve>>; // last run of each kind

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
	setScores(drawn: number | null, real: number | null): void;
	setBestReal(best: number | null): void;
	setSealedScore(score: number | null): void;
	setPruneFraction(fraction: number): void;
	setPruned(reading: PruneReading | null): void;
	setPruneCurve(kind: RegularizationType, curve: PruneCurve): void;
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
	drawnScore: null as number | null,
	realScore: null as number | null,
	bestReal: null as number | null,
	sealedScore: null as number | null,
	pruneFraction: 0,
	pruned: null as PruneReading | null,
	pruneCurves: {} as Partial<Record<RegularizationType, PruneCurve>>,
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
				set({ datasetId: id }, false, "setDataset");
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

			setPruneFraction(pruneFraction) {
				set({ pruneFraction }, false, "setPruneFraction");
			},

			setPruned(pruned) {
				set({ pruned }, false, "setPruned");
			},

			setPruneCurve(kind, curve) {
				set(
					(state) => ({ pruneCurves: { ...state.pruneCurves, [kind]: curve } }),
					false,
					"setPruneCurve",
				);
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
						drawnScore: null,
						realScore: null,
						sealedScore: null,
						pruneFraction: 0,
						pruned: null,
					},
					false,
					"reset",
				);
			},
		}),
		{ name: "training-store" },
	),
);
