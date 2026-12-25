import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepBestReal, loadBestReal } from "./best-real";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("keeps the best score, also against another tab", () => {
	expect(loadBestReal()).toBe(0);
	expect(keepBestReal(70, null)).toBe(70);
	expect(loadBestReal()).toBe(70);
	expect(keepBestReal(60, null)).toBe(70); // a tab that has not seen the 70
	expect(loadBestReal()).toBe(70);
	expect(keepBestReal(80, 70)).toBe(80);
	expect(loadBestReal()).toBe(80);
});

it("ignores a saved value that is no percentage", () => {
	for (const bad of ["9999", "Infinity", "-5", "words"]) {
		localStorage.setItem("nnp-best-real", bad);
		expect(loadBestReal()).toBe(0);
		expect(keepBestReal(50, null)).toBe(50);
		expect(loadBestReal()).toBe(50);
	}
});

it("still knows the best of this visit when storage is refused", () => {
	vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	expect(loadBestReal()).toBe(0);
	expect(keepBestReal(70, null)).toBe(70);
	expect(keepBestReal(60, 70)).toBe(70);
});
