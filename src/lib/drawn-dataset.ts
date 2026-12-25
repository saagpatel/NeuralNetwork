import { DATASETS } from "@/constants/datasets";
import type { TrainingConfig } from "@/types";
import {
	DEFAULT_DRAW_PARAMS,
	generateDrawnSet,
	mixSeed,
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
 * The "Drawn here" set: fresh drawn digits for training and a separate drawn
 * set for the drawn score. No real digit is ever used here.
 */
export function buildDrawnDataset(config?: TrainingConfig) {
	const meta = DATASETS.drawn;
	const seed = config?.seed ?? 1;
	const params = drawParamsOf(config);
	const train = generateDrawnSet(meta.trainSize, seed, params);
	const test = generateDrawnSet(meta.testSize, mixSeed(seed, 0xd0d0), params);
	return {
		trainImages: inkToFloats(train.images),
		trainLabels: train.labels,
		testImages: inkToFloats(test.images),
		testLabels: test.labels,
		meta,
	};
}
