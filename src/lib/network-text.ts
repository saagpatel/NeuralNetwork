import type { LayerConfig } from "@/types";

/** One layer in plain words, for screen readers and text equivalents. */
export function describeLayer(layer: LayerConfig): string {
	switch (layer.type) {
		case "dense":
			return `Dense, ${layer.units} units, ${layer.activation}`;
		case "conv2d":
			return `Convolution, ${layer.filters} filters, ${layer.kernelSize} by ${layer.kernelSize}, ${layer.padding} padding, ${layer.activation}`;
		case "maxPooling2d":
			return `Max pooling, ${layer.poolSize} by ${layer.poolSize}`;
		case "flatten":
			return "Flatten";
		case "dropout":
			return `Dropout, rate ${layer.rate}`;
	}
}

/** The whole network as one sentence per layer, numbered as in the layer list. */
export function describeNetwork(
	layers: LayerConfig[],
	inputShape: number[],
): string {
	const named = layers.map((layer, i) => `${i + 1}. ${describeLayer(layer)}.`);
	return [`Input, ${inputShape.join(" by ")}.`, ...named].join(" ");
}
