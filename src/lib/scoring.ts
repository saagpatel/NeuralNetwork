import * as tf from "@tensorflow/tfjs";
import { DIGIT_SIZE } from "./drawn-digits";
import { inkToFloats } from "./drawn-dataset";
import { decodeBase64, realImages, unpackRealDigits } from "./real-digits";

export interface ScoringSet {
	images: Float32Array;
	labels: Uint8Array;
}

const cache = new Map<string, ScoringSet>();

/** Decode a packed set of real digits into floats the network can read. */
export function scoringSet(key: string, packed: string): ScoringSet {
	let set = cache.get(key);
	if (!set) {
		const pack = unpackRealDigits(decodeBase64(packed));
		set = { images: inkToFloats(realImages(pack)), labels: pack.labels };
		cache.set(key, set);
	}
	return set;
}

/** Percent right, to one decimal. Images are 28 by 28 floats; inputShape sets the model's view. */
export function accuracyPercent(
	model: tf.LayersModel,
	set: ScoringSet,
	inputShape: number[],
): number {
	const pixels = DIGIT_SIZE * DIGIT_SIZE;
	const total = set.labels.length;
	let right = 0;
	for (let start = 0; start < total; start += 500) {
		const n = Math.min(500, total - start);
		const guesses = tf.tidy(() => {
			const x = tf.tensor(
				set.images.subarray(start * pixels, (start + n) * pixels),
				[n, ...inputShape],
			);
			return (model.predict(x) as tf.Tensor).argMax(-1).dataSync();
		});
		for (let i = 0; i < n; i++)
			if (guesses[i] === set.labels[start + i]) right++;
	}
	return Math.round((right * 1000) / total) / 10;
}
