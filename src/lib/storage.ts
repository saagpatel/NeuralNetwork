/** Browser storage. It can be refused altogether, and then nothing is kept. */
export function readStored(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function store(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Refused or full: the value lasts until the page closes.
	}
}
