import { DATASETS } from "@/constants/datasets";
import type { TrainingConfig } from "@/types";
import {
	DEFAULT_DRAW_PARAMS,
	DIGIT_PIXELS,
	generateDrawnSet,
	type DrawParams,
} from "./drawn-digits";

/** Draw settings from a training config. Older configs have none, so use the defaults. */
export function drawParamsOf(config?: TrainingConfig): DrawParams {
	return {
		wobble: config?.wobble ?? DEFAULT_DRAW_PARAMS.wobble,
		slant: config?.slant ?? DEFAULT_DRAW_PARAMS.slant,
		thickness: config?.thickness ?? DEFAULT_DRAW_PARAMS.thickness,
	};
}

/** Ink bytes 0..255 to floats 0..1. */
export function inkToFloats(ink: Uint8Array): Float32Array {
	const out = new Float32Array(ink.length);
	for (let i = 0; i < ink.length; i++) out[i] = ink[i] / 255;
	return out;
}

/**
 * The "Drawn here" set: 6,000 drawn digits for training, then the next 1,000 of
 * the same series for the drawn score. No real digit is ever used here.
 *
 * Digit i is drawn from mixSeed(seed, i), which is one to one in i, so no test
 * digit has the same seed as a training digit, whatever the run seed is.
 */
export function buildDrawnDataset(config?: TrainingConfig) {
	const meta = DATASETS.drawn;
	const seed = config?.seed ?? 1;
	const count = meta.trainSize + meta.testSize;
	const all = generateDrawnSet(count, seed, drawParamsOf(config));
	const images = inkToFloats(all.images);
	const split = meta.trainSize * DIGIT_PIXELS;
	return {
		trainImages: images.slice(0, split),
		trainLabels: all.labels.slice(0, meta.trainSize),
		testImages: images.slice(split),
		testLabels: all.labels.slice(meta.trainSize),
		meta,
	};
}
