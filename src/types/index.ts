// === Network Architecture ===

export type LayerType =
	| "dense"
	| "conv2d"
	| "maxPooling2d"
	| "flatten"
	| "dropout";

// Activations supported as string literals by TF.js ActivationIdentifier
export type ActivationFn =
	| "relu"
	| "sigmoid"
	| "tanh"
	| "softmax"
	| "linear"
	| "elu"
	| "selu"
	| "swish";

export interface DenseLayerConfig {
	type: "dense";
	units: number;
	activation: ActivationFn;
}

export interface Conv2DLayerConfig {
	type: "conv2d";
	filters: number;
	kernelSize: number;
	strides: number;
	activation: ActivationFn;
	padding: "same" | "valid";
}

export interface MaxPooling2DLayerConfig {
	type: "maxPooling2d";
	poolSize: number;
	strides: number;
}

export interface FlattenLayerConfig {
	type: "flatten";
}

export interface DropoutLayerConfig {
	type: "dropout";
	rate: number;
}

export type LayerConfig =
	| DenseLayerConfig
	| Conv2DLayerConfig
	| MaxPooling2DLayerConfig
	| FlattenLayerConfig
	| DropoutLayerConfig;

export interface NetworkConfig {
	layers: LayerConfig[];
	inputShape: number[]; // e.g., [28, 28, 1] for MNIST
}

// === Training ===

export type OptimizerType = "sgd" | "adam" | "rmsprop" | "adagrad";

export type RegularizationType = "none" | "l1" | "l2";

export interface TrainingConfig {
	optimizer: OptimizerType;
	learningRate: number;
	batchSize: number;
	epochs: number;
	validationSplit: number; // 0.0 - 1.0
	regularization: RegularizationType;
	regularizationRate: number;
	maxTrainSamples?: number; // overfitting demo: limits training set size
	// Drawn digits and repeatable runs. Absent in older share links.
	seed?: number;
	wobble?: number;
	slant?: number;
	thickness?: number;
}

export interface WeightSnapshot {
	layerIndex: number;
	layerName: string;
	weights: Float32Array; // flattened weight matrix
	biases: Float32Array;
	shape: number[]; // original weight tensor shape
}

export interface ActivationSnapshot {
	layerIndex: number;
	layerName: string;
	activations: Float32Array; // activations for a sample batch
	shape: number[];
}

export interface TrainingUpdate {
	epoch: number;
	batch: number;
	totalBatches: number;
	trainLoss: number; // error only: the penalty is taken out
	penalty: number; // what L1 or L2 added to the loss, 0 when the menu is None
	trainAccuracy: number;
	valLoss: number | null; // null during batch updates (only on epoch end)
	valAccuracy: number | null;
	weightSnapshots: WeightSnapshot[];
	activationSnapshots: ActivationSnapshot[] | null; // optional, every N epochs
	confusionMatrix?: number[][]; // 10×10, present only at epoch-end
	drawnScore?: number | null; // percent right on fresh drawn digits, epoch-end
	realScore?: number | null; // percent right on the visible real digits
	elapsedMs: number;
}

export interface LayerActivation {
	layerIndex: number;
	layerName: string;
	shape: number[]; // e.g. [26, 26, 32] for conv, [128] for dense
	data: Float32Array; // flattened activations
}

// === Datasets ===

export type DatasetId = "drawn" | "mnist" | "fashion-mnist" | "cifar10";

export interface DatasetMeta {
	id: DatasetId;
	name: string;
	description: string;
	inputShape: number[]; // [28, 28, 1] for MNIST
	numClasses: number;
	trainSize: number;
	testSize: number;
	downloadSizeMB: number;
	classLabels: string[];
	baseUrl: string; // base URL for fetching IDX files
	trainUrl?: string; // overrides baseUrl for combined-format datasets (CIFAR-10)
	testUrl?: string;
}

// === Pruning ===

export interface PruneReading {
	fraction: number;
	score: number; // percent right on the visible real digits
	kept: number; // kernel weights left
	total: number; // all kernel weights
}

export interface PruneCurve {
	rate: number; // penalty rate of the run
	points: PruneReading[];
}

// === Visualization ===

export interface NetworkLayoutNode {
	layerIndex: number;
	neuronIndex: number;
	x: number;
	y: number;
	activation: number; // current activation value (0-1 range, normalized)
}

export interface MetricsHistoryPoint {
	epoch: number;
	trainLoss: number;
	penalty?: number;
	trainAccuracy: number;
	valLoss: number;
	valAccuracy: number;
}

// === Presets ===

export interface NetworkPreset {
	id: string;
	name: string;
	description: string;
	layers: LayerConfig[];
	recommendedDataset: DatasetId;
	inputShape?: number[]; // set architecture store inputShape on preset load
}

// === Tutorials ===

export interface TutorialStep {
	title: string;
	body: string;
	presetId?: string;
	switchTab?: "loss" | "confusion" | "activations";
	enableOverfitting?: boolean;
}

export interface Tutorial {
	id: string;
	title: string;
	description: string;
	steps: TutorialStep[];
}
