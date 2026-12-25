const KEY = "nnp-best-real";

/** Run a storage call. Storage can be blocked; the score then lasts until the page closes. */
function safely<T>(call: () => T): T | null {
	try {
		return call();
	} catch {
		return null;
	}
}

export const loadBestReal = () =>
	Number(safely(() => localStorage.getItem(KEY)));
export const saveBestReal = (score: number) =>
	safely(() => localStorage.setItem(KEY, String(score)));
