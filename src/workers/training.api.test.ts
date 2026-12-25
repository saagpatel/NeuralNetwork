import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getTrainingWorker,
	renewTrainingWorker,
	terminateTrainingWorker,
} from "./training.api";

/** Stands in for the browser's Worker. `answer` is its reply to a first call. */
class FakeWorker extends EventTarget {
	static made: FakeWorker[] = [];
	terminate = vi.fn();
	answer: () => void = () => undefined;
	reset = () => new Promise<void>((done) => (this.answer = done));
	constructor() {
		super();
		FakeWorker.made.push(this);
	}
	fail() {
		this.dispatchEvent(new Event("error"));
	}
}
vi.mock("comlink", () => ({ wrap: (worker: unknown) => worker }));

beforeEach(() => {
	FakeWorker.made = [];
	vi.stubGlobal("Worker", FakeWorker);
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
	terminateTrainingWorker();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("training worker", () => {
	it("is kept while it works, and dropped when its script fails", async () => {
		const first = getTrainingWorker();
		expect(getTrainingWorker()).toBe(first);
		FakeWorker.made[0].fail();
		await expect(first.failure).rejects.toThrow(/could not be loaded/);
		expect(FakeWorker.made[0].terminate).toHaveBeenCalled();
		expect(getTrainingWorker()).not.toBe(first);
		expect(FakeWorker.made).toHaveLength(2);
	});

	it("is renewed after a failed run, once the new one answers", async () => {
		const old = getTrainingWorker();
		const renewed = renewTrainingWorker(() => true);
		expect(getTrainingWorker()).toBe(old);
		FakeWorker.made[1].answer();
		await renewed;
		expect(getTrainingWorker().worker).toBe(FakeWorker.made[1]);
		expect(FakeWorker.made[0].terminate).toHaveBeenCalled();
	});

	it("stays when the new one cannot load, or a run already uses the old one", async () => {
		const old = getTrainingWorker();
		const offline = renewTrainingWorker(() => true);
		FakeWorker.made[1].fail();
		await offline;
		expect(getTrainingWorker()).toBe(old);
		const late = renewTrainingWorker(() => false);
		FakeWorker.made[2].answer();
		await late;
		expect(getTrainingWorker()).toBe(old);
		expect(FakeWorker.made[0].terminate).not.toHaveBeenCalled();
		expect(FakeWorker.made[2].terminate).toHaveBeenCalled();
	});
});
