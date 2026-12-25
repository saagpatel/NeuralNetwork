import * as tf from "@tensorflow/tfjs";
import type {
	LayerConfig,
	NetworkConfig,
	OptimizerType,
	TrainingConfig,
} from "@/types";
import { mixSeed } from "./drawn-digits";

/**
 * Dropout with masks that repeat from run to run. Given a seed, the TF.js layer
 * blocks the same inputs in every batch, so this one takes a new seed per batch.
 */
class SeededDropout extends tf.layers.Layer {
	static className = "Dropout";
	private batch = 0;

	constructor(
		private readonly rate: number,
		private readonly seed: number,
		shapeArgs: { inputShape?: number[] },
	) {
		super(shapeArgs);
	}

	override call(
		inputs: tf.Tensor | tf.Tensor[],
		kwargs: { training?: boolean },
	) {
		const x = Array.isArray(inputs) ? inputs[0] : inputs;
		if (!kwargs.training) return x;
		const seed = mixSeed(this.seed, this.batch++);
		return tf.dropout(x, this.rate, undefined, seed);
	}

	override getConfig() {
		return { ...super.getConfig(), rate: this.rate, seed: this.seed };
	}
}

type Penalty = ReturnType<typeof tf.regularizers.l1>;

/**
 * Build a tf.layers.Layer from a LayerConfig.
 * The first layer in the network receives inputShape via the config.
 */
function buildLayer(
	config: LayerConfig,
	inputShape?: number[],
	seed?: number,
	penalty?: Penalty,
): tf.layers.Layer {
	const shapeArgs = inputShape ? { inputShape } : {};
	// Same distribution as the TF.js default, but repeatable when a seed is given.
	const init =
		seed === undefined
			? {}
			: { kernelInitializer: tf.initializers.glorotNormal({ seed }) };
	// With no penalty there is no kernelRegularizer key, so the layer is exactly as before.
	const kernelPenalty = penalty ? { kernelRegularizer: penalty } : {};

	switch (config.type) {
		case "dense":
			return tf.layers.dense({
				units: config.units,
				activation: config.activation,
				...init,
				...kernelPenalty,
				...shapeArgs,
			});

		case "conv2d":
			return tf.layers.conv2d({
				filters: config.filters,
				kernelSize: config.kernelSize,
				strides: config.strides,
				activation: config.activation,
				padding: config.padding,
				...init,
				...kernelPenalty,
				...shapeArgs,
			});

		case "maxPooling2d":
			return tf.layers.maxPooling2d({
				poolSize: config.poolSize,
				strides: config.strides,
				...shapeArgs,
			});

		case "flatten":
			return tf.layers.flatten({ ...shapeArgs });

		case "dropout":
			return seed === undefined
				? tf.layers.dropout({ rate: config.rate, ...shapeArgs })
				: new SeededDropout(config.rate, seed, shapeArgs);
	}
}

/**
 * Map an OptimizerType + learningRate to a TF.js optimizer instance.
 */
function buildOptimizer(
	type: OptimizerType,
	learningRate: number,
): tf.Optimizer {
	switch (type) {
		case "adam":
			return tf.train.adam(learningRate);
		case "sgd":
			return tf.train.sgd(learningRate);
		case "rmsprop":
			return tf.train.rmsprop(learningRate);
		case "adagrad":
			return tf.train.adagrad(learningRate);
	}
}

function buildPenalty(training: TrainingConfig): Penalty | undefined {
	const rate = training.regularizationRate;
	if (training.regularization === "l1") return tf.regularizers.l1({ l1: rate });
	if (training.regularization === "l2") return tf.regularizers.l2({ l2: rate });
	return undefined;
}

/**
 * The penalty the optimizer is adding to the training loss right now:
 * rate times the sum of |w| (L1) or w squared (L2) over dense and convolution
 * kernels. Biases carry no penalty. Zero when the menu is None.
 */
export function penaltyOf(
	model: tf.LayersModel,
	training: TrainingConfig,
): number {
	if (training.regularization === "none") return 0;
	return tf.tidy(() => {
		let sum = tf.scalar(0);
		for (const layer of model.layers) {
			if (!["Dense", "Conv2D"].includes(layer.getClassName())) continue;
			const kernel = layer.getWeights()[0];
			sum = sum.add(
				(training.regularization === "l1"
					? kernel.abs()
					: kernel.square()
				).sum(),
			);
		}
		return sum.mul(training.regularizationRate).dataSync()[0];
	});
}

/**
 * Follows the penalty through an epoch. The loss TF.js reports includes the
 * penalty of the weights each batch started with, so call `afterBatch` once per
 * batch and subtract what it returns (or `average` for the epoch). TF.js weighs
 * each batch by its size, and the last one is often short, so this does too.
 */
export function penaltyTracker(
	model: tf.LayersModel,
	training: TrainingConfig,
) {
	let now = penaltyOf(model, training);
	let sum = 0;
	let samples = 0;
	return {
		afterBatch(size: number): number {
			const used = now;
			sum += used * size;
			samples += size;
			now = penaltyOf(model, training);
			return used;
		},
		average: () => (samples > 0 ? sum / samples : 0),
	};
}

/**
 * Compile a NetworkConfig + TrainingConfig into a ready-to-train tf.Sequential model.
 */
export function compileModel(
	networkConfig: NetworkConfig,
	trainingConfig: TrainingConfig,
): tf.Sequential {
	const model = tf.sequential();
	const penalty = buildPenalty(trainingConfig);

	networkConfig.layers.forEach((layerConfig, i) => {
		const inputShape = i === 0 ? networkConfig.inputShape : undefined;
		// A seed of its own for each layer. TF.js reads 0 as "no seed".
		const seed =
			trainingConfig.seed === undefined
				? undefined
				: mixSeed(trainingConfig.seed, i) || 1;
		model.add(buildLayer(layerConfig, inputShape, seed, penalty));
	});

	const optimizer = buildOptimizer(
		trainingConfig.optimizer,
		trainingConfig.learningRate,
	);

	model.compile({
		loss: "categoricalCrossentropy",
		optimizer,
		metrics: ["accuracy"],
	});

	return model;
}

/**
 * Count trainable parameters in a compiled model.
 */
export function countParams(model: tf.Sequential): number {
	return model.countParams();
}
