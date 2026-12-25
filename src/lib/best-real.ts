import { readStored, store } from "./storage";

const KEY = "nnp-best-real";

/** The best real score kept in this browser, or 0. Anything but a percentage is ignored. */
export function loadBestReal(): number {
	const saved = Number(readStored(KEY));
	return saved > 0 && saved <= 100 ? saved : 0;
}

/** Keep a score if it is the best. Asks the storage again, as another tab may have done better. */
export function keepBestReal(score: number, known: number | null): number {
	const best = Math.max(score, known ?? 0, loadBestReal());
	store(KEY, String(best));
	return best;
}
