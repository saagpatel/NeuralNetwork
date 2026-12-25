import type { WeightSnapshot } from "@/types";

export interface Pruned {
	snapshots: WeightSnapshot[];
	/** Kernel weights left, and all kernel weights. Biases are never counted or cut. */
	kept: number;
	total: number;
}

/** A broken weight (NaN) counts as the strongest, so it is cut last and counted right. */
const strength = (weight: number) =>
	Number.isNaN(weight) ? Infinity : Math.abs(weight);

/**
 * Global magnitude pruning. Cuts the weakest `fraction` of all kernel weights
 * across every layer at once. Biases are copied untouched. At 0 nothing is cut.
 * Ties at the cut are broken by position, so the same input always gives the
 * same result and exactly floor(fraction * total) weights are zeroed.
 * The small nudge is for products like 0.29 * 200, which comes out just below 58.
 */
export function pruneSnapshots(
	snapshots: WeightSnapshot[],
	fraction: number,
): Pruned {
	const total = snapshots.reduce((n, s) => n + s.weights.length, 0);
	const cut = Math.min(total, Math.floor(fraction * total + 1e-6));
	if (cut <= 0) return { snapshots, kept: total, total };

	const magnitudes = new Float32Array(total);
	let at = 0;
	for (const s of snapshots) {
		for (let i = 0; i < s.weights.length; i++)
			magnitudes[at++] = strength(s.weights[i]);
	}
	const threshold = magnitudes.slice().sort()[cut - 1];
	let ties = 0;
	for (let i = 0; i < total; i++) if (magnitudes[i] < threshold) ties++;
	ties = cut - ties; // how many weights equal to the threshold to cut too

	const pruned = snapshots.map((s) => {
		const weights = new Float32Array(s.weights);
		for (let i = 0; i < weights.length; i++) {
			const m = strength(weights[i]);
			if (m < threshold || (m === threshold && ties-- > 0)) weights[i] = 0;
		}
		return { ...s, weights };
	});
	return { snapshots: pruned, kept: total - cut, total };
}
