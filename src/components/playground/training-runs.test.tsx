import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api }),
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
const finalScore = () =>
	screen.getByRole<HTMLButtonElement>("button", { name: "Final score" });

beforeEach(() => {
	vi.clearAllMocks();
	api.start.mockReturnValue(new Promise(() => undefined));
	useTrainingStore.setState(useTrainingStore.getInitialState());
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

	it("keeps no prune curve of a run that was reset while it was scored", async () => {
		const points = [{ fraction: 0, score: 70, kept: 9, total: 9 }];
		for (const reset of [true, false]) {
			let ended: () => void = () => undefined;
			let answer: (value: unknown) => void = () => undefined;
			api.start.mockReturnValueOnce(new Promise<void>((r) => (ended = r)));
			api.pruneScores.mockReturnValueOnce(new Promise((r) => (answer = r)));
			await press("Train");
			await send(reset ? 0 : 1, "complete");
			await act(async () => ended());
			if (reset) await press("Reset");
			await act(async () => answer(points));
			expect(store().pruned).toEqual(reset ? null : points[0]);
			expect(Object.keys(store().pruneCurves)).toHaveLength(reset ? 0 : 1);
		}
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
