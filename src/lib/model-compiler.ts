import * as tf from "@tensorflow/tfjs";
import type {
	LayerConfig,
	NetworkConfig,
	OptimizerType,
	TrainingConfig,
} from "@/types";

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
			return tf.layers.dropout({
				// No seed: TF.js would then block the same inputs in every batch.
				rate: config.rate,
				...shapeArgs,
			});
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
		const seed =
			trainingConfig.seed === undefined ? undefined : trainingConfig.seed + i;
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
