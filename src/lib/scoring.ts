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
