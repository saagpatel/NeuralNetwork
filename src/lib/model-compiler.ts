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

/**
 * Build a tf.layers.Layer from a LayerConfig.
 * The first layer in the network receives inputShape via the config.
 */
function buildLayer(
	config: LayerConfig,
	inputShape?: number[],
	seed?: number,
): tf.layers.Layer {
	const shapeArgs = inputShape ? { inputShape } : {};
	// Same distribution as the TF.js default, but repeatable when a seed is given.
	const init =
		seed === undefined
			? {}
			: { kernelInitializer: tf.initializers.glorotNormal({ seed }) };

	switch (config.type) {
		case "dense":
			return tf.layers.dense({
				units: config.units,
				activation: config.activation,
				...init,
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

/**
 * Compile a NetworkConfig + TrainingConfig into a ready-to-train tf.Sequential model.
 */
export function compileModel(
	networkConfig: NetworkConfig,
	trainingConfig: TrainingConfig,
): tf.Sequential {
	const model = tf.sequential();

	networkConfig.layers.forEach((layerConfig, i) => {
		const inputShape = i === 0 ? networkConfig.inputShape : undefined;
		// A seed of its own for each layer. TF.js reads 0 as "no seed".
		const seed =
			trainingConfig.seed === undefined
				? undefined
				: mixSeed(trainingConfig.seed, i) || 1;
		model.add(buildLayer(layerConfig, inputShape, seed));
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
