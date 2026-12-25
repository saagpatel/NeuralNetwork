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
import { useUIStore } from "@/stores/ui-store";
import { PrunePanel } from "./PrunePanel";
import { TrainingControls } from "./TrainingControls";

const api = vi.hoisted(() => ({
	start: vi.fn(),
	reset: vi.fn(async () => undefined),
	pruneScores: vi.fn(),
}));
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	renewTrainingWorker: () => undefined,
}));

const STORES = [
	useTrainingStore,
	useArchitectureStore,
	useUIStore,
] as unknown as (typeof useUIStore)[];
const store = () => useTrainingStore.getState();
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const lines = () => document.querySelectorAll("polyline").length;

/** The worker's side: run n ends when told to, and so does each prune scoring. */
let runs: (() => void)[];
let scorings: { answer(score: number): void; fail(score?: number): void }[];
const endRun = (n: number) =>
	act(async () => {
		api.start.mock.calls[n][5]({ testLoss: 0, testAccuracy: 1 });
		runs[n]();
	});
const score = (n: number, value = 70) =>
	act(async () => scorings[n].answer(value));

beforeEach(() => {
	vi.clearAllMocks();
	[runs, scorings] = [[], []];
	api.start.mockImplementation(
		() => new Promise<void>((done) => runs.push(done)),
	);
	api.pruneScores.mockImplementation(
		([fraction]: number[]) =>
			new Promise((done, failed) =>
				scorings.push({
					answer: (value) =>
						done([{ fraction, score: value, kept: 9, total: 9 }]),
					fail: () => failed(new Error("no memory")),
				}),
			),
	);
	for (const each of STORES) each.setState(each.getInitialState());
	render(
		<>
			<TrainingControls />
			<PrunePanel />
		</>,
	);
});
afterEach(cleanup);

describe("prune curves", () => {
	/** Train once with the current settings and draw its curve. */
	async function curve() {
		const n = api.start.mock.calls.length;
		await press("Train");
		await endRun(n);
		await score(scorings.length - 1);
	}

	it("share a chart only when nothing but the kind differs", async () => {
		await curve();
		act(() => store().updateTrainingConfig({ regularization: "l1" }));
		expect(lines()).toBe(1);
		await curve();
		expect(lines()).toBe(2);
		for (const change of [
			() => store().updateTrainingConfig({ epochs: 3 }),
			() => store().setDataset("mnist"),
			() => useArchitectureStore.getState().removeLayer(1),
			() => useUIStore.getState().toggleOverfittingMode(),
		]) {
			const before = STORES.map((each) => each.getState());
			act(change);
			expect(lines()).toBe(0);
			act(() => STORES.forEach((each, i) => each.setState(before[i])));
			expect(lines()).toBe(2);
		}
		act(() => store().updateTrainingConfig({ epochs: 3 }));
		await curve();
		expect(Object.keys(store().pruneCurves)).toEqual(["l1"]);
		await press("Reset");
		expect(store().pruneCurves).toEqual({});
	});

	it("leave a finished run finished when they cannot be scored", async () => {
		await press("Train");
		await endRun(0);
		await act(async () => scorings[0].fail());
		expect(store()).toMatchObject({ status: "complete", errorMessage: null });
		expect(screen.getByRole("alert").textContent).toContain("no memory");
		await press("Train");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("come back when a pen slider is moved and put back", async () => {
		await curve();
		act(() => store().updateTrainingConfig({ thickness: 1.2 }));
		expect(lines()).toBe(0);
		expect(document.body.textContent).toContain("Plain (hidden)");
		expect(document.body.textContent).toContain("L1 (not run)");
		act(() => store().updateTrainingConfig({ thickness: 1 }));
		expect(lines()).toBe(1);
	});

	it("of a run that was replaced or reset say nothing, late", async () => {
		for (const next of ["Train", "Reset"]) {
			for (const late of ["answer", "fail"] as const) {
				await press("Train");
				await endRun(runs.length - 1);
				await press(next);
				await act(async () => scorings.at(-1)?.[late](11));
				expect(store()).toMatchObject({ pruneError: null, pruned: null });
				expect(store().pruneCurves).toEqual({});
			}
		}
	});
});

describe("the prune slider", () => {
	const slider = () =>
		screen.getByRole<HTMLInputElement>("slider", {
			name: "Connections removed",
		});
	const move = (value: number) =>
		act(async () =>
			fireEvent.change(slider(), { target: { value: String(value) } }),
		);
	const readout = () => screen.getByTestId("prune-readout").textContent;
	const asked = () => api.pruneScores.mock.calls.slice(1).map(([f]) => f[0]);
	beforeEach(async () => {
		await press("Train");
		await endRun(0);
		await score(0);
	});

	it("asks once at a time, and next for its last place only", async () => {
		await move(0.5);
		expect(readout()).toContain("Scoring");
		await move(0.6);
		await move(0.7);
		expect(asked()).toEqual([0.5]);
		await score(1, 50);
		expect(store().pruned).toBeNull(); // read at 0.5, but the slider is at 0.7
		expect(asked()).toEqual([0.5, 0.7]);
		await score(2, 40);
		expect(readout()).toContain("Real score 40.0%");
		expect(asked()).toHaveLength(2);
	});

	it("starts at 0 in a new run, which drops readings and errors of the old", async () => {
		await move(0.5);
		await score(1);
		for (const late of ["answer", "fail"] as const) {
			await move(0); // the old request is for the place the new run starts at
			const old = scorings.length - 1;
			await press("Train");
			expect(slider().value).toBe("0");
			await endRun(runs.length - 1);
			await score(old + 1, 80); // the new run's own first reading
			await act(async () => scorings[old][late](11));
			expect(store()).toMatchObject({ pruneError: null });
			expect(store().pruned?.score).toBe(80);
			await score(old + 2, 81); // asked again, for the new run
			expect(store().pruned?.score).toBe(81);
			await move(0.5);
			await score(old + 3);
		}
	});

	it("shows no old reading beside a failure, and clears it on the next move", async () => {
		await move(0.5);
		await act(async () => scorings[1].fail());
		expect(screen.getByRole("alert").textContent).toContain("no memory");
		expect(readout()).toBe("Move the slider to try again.");
		await move(0.6);
		expect(screen.queryByRole("alert")).toBeNull();
		await score(2, 60);
		expect(readout()).toContain("Real score 60.0%");
	});

	it("says so when a fresh worker does not know the network", async () => {
		api.pruneScores.mockResolvedValueOnce(null);
		await move(0.5);
		expect(screen.getByRole("alert").textContent).toContain("is gone");
		expect(readout()).toBe("Train on Drawn here to use the slider.");
	});

	it("waits for a run when the network is another one, and says why", async () => {
		act(() => useArchitectureStore.getState().applyPreset("deep-dense"));
		expect(slider().disabled).toBe(true);
		expect(readout()).toContain("You changed the network");
		expect(lines()).toBe(0);
	});
});
