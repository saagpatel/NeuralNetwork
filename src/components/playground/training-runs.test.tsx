import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareRegularizers } from "@/lib/run-training";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { ScorePanel } from "./ScorePanel";
import { TrainingControls } from "./TrainingControls";

const api = vi.hoisted(() => ({
	start: vi.fn(),
	pause: vi.fn(async () => undefined),
	resume: vi.fn(async () => undefined),
	reset: vi.fn(async () => undefined),
	scoreSealed: vi.fn(),
	pruneScores: vi.fn(),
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
			...{ drawnScore: 90 + n, realScore: 70 + n },
		});
	});
const shown = (id: string) => screen.getByTestId(id).textContent;
const finalScore = () =>
	screen.getByRole<HTMLButtonElement>("button", { name: "Final score" });

beforeEach(() => {
	vi.clearAllMocks();
	life.failure = never;
	api.start.mockReturnValue(new Promise(() => undefined));
	useTrainingStore.setState(useTrainingStore.getInitialState());
	useArchitectureStore.setState(useArchitectureStore.getInitialState());
	render(
		<>
			<TrainingControls />
			<ScorePanel />
		</>,
	);
});
afterEach(cleanup);

describe("runs that overlap", () => {
	it("drops a sealed score that arrives after the next run started", async () => {
		let answer: (score: number) => void = () => undefined;
		api.scoreSealed.mockReturnValueOnce(new Promise((r) => (answer = r)));
		await press("Train");
		await send(0, "update");
		await send(0, "complete");
		await press("Final score");
		expect(finalScore().disabled).toBe(true);
		await press("Train");
		await act(async () => answer(71));
		await send(1, "update");
		await send(1, "complete");
		expect(store().sealedScore).toBeNull();
		expect(finalScore().disabled).toBe(false);

		// The same answer for the run it was asked for does land.
		api.scoreSealed.mockResolvedValueOnce(72);
		await press("Final score");
		expect(screen.getByTestId("sealed-score").textContent).toContain("72.0%");
	});

	it("resets without a new worker and ignores what the old run still sends", async () => {
		await press("Train");
		await send(0, "update");
		await press("Reset");
		expect(api.reset).toHaveBeenCalledOnce();
		expect(terminate).not.toHaveBeenCalled();
		for (const kind of ["update", "complete", "error"] as const)
			await send(0, kind);
		expect(store()).toMatchObject({ status: "idle", drawnScore: null });
		expect(store().metricsHistory).toEqual([]);

		await press("Train");
		await send(0, "complete");
		expect(store().status).toBe("loading");
		await send(1, "update");
		expect(store()).toMatchObject({ status: "training", drawnScore: 91 });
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

	it("offers the final score only for a run on drawn digits", async () => {
		act(() => store().setDataset("mnist"));
		await press("Train");
		await send(0, "complete");
		act(() => store().setDataset("drawn"));
		expect(store().status).toBe("complete");
		expect(finalScore().disabled).toBe(true);
		await press("Train");
		await send(1, "complete");
		expect(finalScore().disabled).toBe(false);
	});
});

describe("results and the network they belong to", () => {
	it("hides the scores of a finished run while the network is another one", async () => {
		await press("Train");
		await send(0, "update");
		await send(0, "complete");
		api.scoreSealed.mockResolvedValueOnce(71);
		await press("Final score");
		expect(shown("sealed-score")).toContain("71.0%");

		const { layers } = useArchitectureStore.getState();
		act(() => useArchitectureStore.getState().applyPreset("deep-dense"));
		for (const id of ["drawn-score", "real-score", "sealed-score"])
			expect(shown(id)).not.toMatch(/[0-9]%/);
		expect(finalScore().disabled).toBe(true);

		// Changed back, they fit again.
		act(() => useArchitectureStore.getState().setLayers([...layers]));
		expect(shown("real-score")).toContain("70.0%");
		expect(shown("sealed-score")).toContain("71.0%");
	});
});

describe("the scores after a comparison", () => {
	it("say which of the three networks they belong to", async () => {
		api.pruneScores.mockResolvedValue([
			{ fraction: 0, score: 70, kept: 9, total: 9 },
		]);
		api.start.mockImplementation(async (...args) => {
			await args[4]({
				...{ epoch: 0, batch: 1, totalBatches: 9, weightSnapshots: [] },
				...{ trainLoss: 1, trainAccuracy: 1, valLoss: 1, valAccuracy: 1 },
				...{ drawnScore: 90, realScore: 70 },
			});
			await args[5]({ testLoss: 0, testAccuracy: 1 });
		});
		const scores = () =>
			screen.getByRole("region", { name: "Scores" }).textContent;
		expect(scores()).not.toContain("network");
		await act(async () => compareRegularizers());
		expect(api.start).toHaveBeenCalledTimes(3);
		expect(store().trainingConfig.regularization).toBe("none");
		expect(scores()).toContain("Scores of the L2 network");
		expect(shown("sealed-score")).toBe("Sealed set, L2 network: not scored");
		api.scoreSealed.mockResolvedValueOnce(71);
		await press("Final score");
		expect(shown("sealed-score")).toBe("Sealed set, L2 network: 71.0%");
		await press("Reset");
		expect(scores()).not.toContain("network");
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

	it("says so when the sealed set cannot be scored, and lets you try again", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		await press("Train");
		await send(0, "complete");
		// A worker that lost its network answers with nothing.
		api.scoreSealed.mockRejectedValueOnce(new Error("no memory"));
		api.scoreSealed.mockResolvedValueOnce(null);
		for (let i = 0; i < 2; i++) {
			await press("Final score");
			expect(screen.getByRole("alert").textContent).toContain("Try again");
			expect(shown("sealed-score")).toContain("not scored");
		}
		api.scoreSealed.mockResolvedValueOnce(72);
		await press("Final score");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(shown("sealed-score")).toContain("72.0%");
	});
});
