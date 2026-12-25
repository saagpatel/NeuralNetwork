import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startTraining } from "@/lib/run-training";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { DatasetSelector } from "./DatasetSelector";
import { HyperparamPanel } from "./HyperparamPanel";
import { NetworkArchitect } from "./NetworkArchitect";
import { PrunePanel } from "./PrunePanel";
import { TrainingControls } from "./TrainingControls";

const api = vi.hoisted(() => ({
	start: vi.fn(),
	pause: vi.fn(async () => undefined),
	resume: vi.fn(async () => undefined),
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
const COMPARE = "Train plain, L1 and L2";
const kinds = () => api.start.mock.calls.map((call) => call[1].regularization);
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
			<div data-testid="settings">
				<DatasetSelector />
				<NetworkArchitect />
				<HyperparamPanel />
			</div>
			<TrainingControls />
			<PrunePanel />
		</>,
	);
});
afterEach(cleanup);

describe("the three-way comparison", () => {
	it("trains all three with one set of settings, and leaves the menu alone", async () => {
		act(() => store().updateTrainingConfig({ regularization: "l2" }));
		await press(COMPARE);
		// A guided tour can change these under a run, whatever the panels do.
		act(() => {
			useArchitectureStore.getState().applyPreset("deep-dense");
			useUIStore.getState().toggleOverfittingMode();
			store().updateTrainingConfig({ epochs: 9 });
		});
		for (const n of [0, 1, 2]) {
			await endRun(n);
			await score(n);
		}
		expect(kinds()).toEqual(["none", "l1", "l2"]);
		const [first, ...others] = api.start.mock.calls.map(
			([net, config, dataset]) => [
				net,
				{ ...config, regularization: "" },
				dataset,
			],
		);
		expect(first[1].epochs).toBe(5);
		for (const other of others) expect(other).toEqual(first);
		expect(store().trainingConfig.regularization).toBe("l2");
		act(() => store().updateTrainingConfig({ epochs: 5 }));
		act(() => {
			useArchitectureStore.getState().applyPreset("simple-dense");
			useUIStore.getState().toggleOverfittingMode();
		});
		expect(lines()).toBe(3);
		expect(screen.queryByText(/to add its line/)).toBeNull();
		expect(store().comparing).toBeNull();
	});

	it("locks every setting until it ends, paused and between runs too", async () => {
		const controls = () => [
			...screen
				.getByTestId("settings")
				.querySelectorAll<HTMLInputElement>("button, input, select"),
			button("Overfit demo"),
		];
		const open = () => controls().filter((c) => !c.disabled);
		await press(COMPARE);
		expect(open()).toEqual([]);
		act(() => store().setStatus("training"));
		await press("Pause");
		expect(store().status).toBe("paused");
		expect(open()).toEqual([]);
		await endRun(0); // now it is complete, and being scored
		expect(store().status).toBe("complete");
		expect(open()).toEqual([]);
		await press("Resume");
		for (const n of [0, 1, 2]) {
			if (n > 0) await endRun(n);
			await score(n);
		}
		expect(open().length).toBeGreaterThan(10);
	});

	it("starts all three the same when the settings lack a seed", async () => {
		// However they got there: the page shows seed 1, so seed 1 it is.
		const { seed: _seed, ...config } = store().trainingConfig;
		act(() => useTrainingStore.setState({ trainingConfig: config }));
		await press(COMPARE);
		for (const n of [0, 1, 2]) {
			await endRun(n);
			await score(n);
		}
		await press("Train");
		const seeds = api.start.mock.calls.map((call) => call[1].seed);
		expect(seeds).toEqual([1, 1, 1, 1]);
	});

	it("keeps the Pause button between runs, and waits there until Resume", async () => {
		await press(COMPARE);
		expect(button("Pause").disabled).toBe(true); // still loading
		act(() => store().setStatus("training"));
		await endRun(0);
		expect(screen.queryByRole("button", { name: "Train" })).toBeNull();
		await press("Pause");
		expect(screen.getByText("Paused")).not.toBeNull();
		await score(0);
		expect(kinds()).toEqual(["none"]);
		expect(lines()).toBe(1);
		await press("Resume");
		expect(kinds()).toEqual(["none", "l1"]);
		expect(store().comparing).toBe("l1");

		// Resumed while still scoring, it goes on by itself.
		await endRun(1);
		await press("Pause");
		await press("Resume");
		expect(kinds()).toHaveLength(2);
		await score(1);
		expect(kinds()).toEqual(["none", "l1", "l2"]);
		await endRun(2);
		await score(2);
		expect(lines()).toBe(3);
		expect(button("Train").disabled).toBe(false);
	});

	it("remembers a Pause that came too late for its run", async () => {
		await press(COMPARE);
		act(() => store().setStatus("training"));
		await press("Pause"); // the last batch is over, the worker is scoring
		await endRun(0);
		expect(screen.getByText("Paused")).not.toBeNull();
		await score(0);
		expect(kinds()).toEqual(["none"]);
		expect(screen.getByText("Paused")).not.toBeNull();
		await press("Resume");
		expect(kinds()).toEqual(["none", "l1"]);
		expect(screen.getByText("Comparing")).not.toBeNull();

		// A pause within a run still stops the worker, and holds nothing after Resume.
		act(() => store().setStatus("training"));
		await press("Pause");
		await press("Resume");
		expect(api.resume).toHaveBeenCalled();
		expect(store().status).toBe("training");
		await endRun(1);
		await score(1);
		expect(kinds()).toEqual(["none", "l1", "l2"]);

		// After the last run there is nothing left to hold.
		act(() => store().setStatus("training"));
		await press("Pause");
		await endRun(2);
		await score(2);
		expect(screen.getByText("Complete")).not.toBeNull();
		expect(button("Train").disabled).toBe(false);
	});

	it("ends at a Reset while it is held", async () => {
		await press(COMPARE);
		await endRun(0);
		await press("Pause");
		await score(0);
		await press("Reset");
		expect(kinds()).toEqual(["none"]);
		expect(store()).toMatchObject({ status: "idle", comparing: null });
		await press("Train");
		expect(button("Train").disabled).toBe(true); // loading, not held
	});

	it("names the network it leaves behind", async () => {
		const readout = () => screen.getByTestId("prune-readout").textContent;
		await press(COMPARE);
		for (const n of [0, 1, 2]) {
			await endRun(n);
			await score(n);
		}
		expect(store().trainingConfig.regularization).toBe("none");
		expect(readout()).toContain("the L2 network");
		await press("Train");
		await endRun(3);
		await score(3);
		expect(readout()).toContain("the plain network");
	});

	it("stops at Reset, and at a run started while another is scored", async () => {
		await press(COMPARE);
		await press("Reset");
		await endRun(0);
		expect(kinds()).toEqual(["none"]);
		expect(store()).toMatchObject({ status: "idle", comparing: null });

		act(() => store().updateTrainingConfig({ regularization: "l1" }));
		await press(COMPARE);
		await endRun(1);
		await act(async () => void startTraining()); // no button does this now
		await score(0);
		expect(kinds()).toEqual(["none", "none", "l1"]);
		expect(store()).toMatchObject({ status: "loading", comparing: null });
		expect(store().pruneCurves).toEqual({});
	});

	it("leaves a newer comparison alone when an older one ends", async () => {
		await press(COMPARE);
		await press("Reset");
		await press(COMPARE);
		await endRun(0);
		expect(store()).toMatchObject({ status: "loading", comparing: "none" });
	});

	it("clears older lines, and cannot start during a run or on a broken network", async () => {
		await press("Train");
		expect(button(COMPARE).disabled).toBe(true);
		await endRun(0);
		await score(0);
		expect(lines()).toBe(1);

		const { layers } = useArchitectureStore.getState();
		act(() => useArchitectureStore.getState().setLayers([layers[1]]));
		expect(button(COMPARE).disabled).toBe(true);
		act(() => useArchitectureStore.getState().setLayers(layers));
		expect(lines()).toBe(1);
		await press(COMPARE);
		expect(store().pruneCurves).toEqual({});
	});
});

describe("prune curves", () => {
	/** Train once with the current settings and draw its curve. */
	async function curve() {
		const n = api.start.mock.calls.length;
		await press("Train");
		await endRun(n);
		await score(scorings.length - 1);
	}

	it("share a chart only when nothing but the kind differs", async () => {
		const hint = () => screen.queryByText(/to add its line/);
		expect(hint()).toBeNull();
		await curve();
		expect(hint()).not.toBeNull();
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
		await press("Train");
		expect(slider().value).toBe("0");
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

	it("keeps its own place and reading while the chart is still being scored", async () => {
		await press("Train");
		await endRun(1);
		await move(0.5);
		await score(1); // the chart's points, the first of them for 0
		expect(store().pruned).toBeNull();
		await score(2, 50);
		expect(readout()).toContain("Real score 50.0%");

		// A chart that fails later leaves the good reading where it is.
		await press("Train");
		await endRun(2);
		await move(0.5);
		await score(4, 51);
		await act(async () => scorings[3].fail());
		expect(screen.getByRole("alert").textContent).toContain("no memory");
		expect(readout()).toContain("Real score 51.0%");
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
		const live = screen.getByTestId("prune-readout").getAttribute("aria-live");
		expect(live).toBe("off"); // the page says it once already
		expect(lines()).toBe(0);
	});
});
