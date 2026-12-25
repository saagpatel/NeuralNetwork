import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { NetworkArchitect } from "./NetworkArchitect";
import { TrainingControls } from "./TrainingControls";

const api = vi.hoisted(() => ({
	start: vi.fn(),
	pause: vi.fn(async () => undefined),
	resume: vi.fn(async () => undefined),
	reset: vi.fn(async () => undefined),
}));
const terminate = vi.hoisted(() => vi.fn());
const renew = vi.hoisted(() => vi.fn());
const never = vi.hoisted(() => new Promise<never>(() => undefined));
const life = vi.hoisted(() => ({ failure: never }));
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, ...life }),
	renewTrainingWorker: renew,
	terminateTrainingWorker: terminate,
}));

const store = () => useTrainingStore.getState();
const press = (name: string) =>
	act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
/** Send news from run number `n`, as the worker would. */
const send = (n: number, kind: "update" | "complete" | "error") =>
	act(async () => {
		const [onUpdate, onComplete, onError] = api.start.mock.calls[n].slice(4);
		if (kind === "error") return onError("boom");
		if (kind === "complete")
			return onComplete({ testLoss: 0, testAccuracy: 1 });
		return onUpdate({
			...{ epoch: 0, batch: 1, totalBatches: 9, weightSnapshots: [] },
			...{ trainLoss: 1, trainAccuracy: 1, valLoss: 1, valAccuracy: 1 },
		});
	});

beforeEach(() => {
	vi.clearAllMocks();
	life.failure = never;
	api.start.mockReturnValue(new Promise(() => undefined));
	useTrainingStore.setState(useTrainingStore.getInitialState());
	useArchitectureStore.setState(useArchitectureStore.getInitialState());
	render(
		<>
			<TrainingControls />
			<NetworkArchitect />
		</>,
	);
});
afterEach(cleanup);

describe("runs that overlap", () => {
	it("resets without a new worker and ignores what the old run still sends", async () => {
		await press("Train");
		await send(0, "update");
		await press("Reset");
		expect(api.reset).toHaveBeenCalledOnce();
		expect(terminate).not.toHaveBeenCalled();
		for (const kind of ["update", "complete", "error"] as const)
			await send(0, kind);
		expect(store().status).toBe("idle");
		expect(store().metricsHistory).toEqual([]);

		await press("Train");
		await send(0, "complete");
		expect(store().status).toBe("loading");
		await send(1, "update");
		expect(store().status).toBe("training");
		expect(store().metricsHistory).toHaveLength(1);
	});

	it("stays paused when a last batch reports, and complete wins over a late pause", async () => {
		await press("Train");
		await send(0, "update");
		await press("Pause");
		await send(0, "update");
		expect(store().status).toBe("paused");
		await send(0, "complete");
		expect(store().status).toBe("complete");
	});
});

describe("settings", () => {
	it("locks the network from the start of a run to its end, pauses included", async () => {
		const locked = () =>
			screen.getByRole<HTMLSelectElement>("combobox", { name: /preset/i })
				.disabled;
		expect(locked()).toBe(false);
		await press("Train");
		expect(locked()).toBe(true);
		await send(0, "update");
		await press("Pause");
		expect(store().status).toBe("paused");
		expect(locked()).toBe(true);
		await send(0, "complete");
		expect(locked()).toBe(false);
	});
});

describe("failures", () => {
	it("says so when the worker cannot load, and Train works again", async () => {
		life.failure = Promise.reject(new Error("could not be loaded"));
		await press("Train");
		expect(screen.getByRole("alert").textContent).toContain("could not be");
		expect(renew).toHaveBeenCalledOnce();
		life.failure = never;
		await press("Train");
		expect(screen.queryByRole("alert")).toBeNull();
		await send(1, "update");
		expect(store().status).toBe("training");
	});
});
