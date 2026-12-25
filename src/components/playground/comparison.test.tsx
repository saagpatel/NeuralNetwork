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
import { DatasetSelector } from "./DatasetSelector";
import { HyperparamPanel } from "./HyperparamPanel";
import { NetworkArchitect } from "./NetworkArchitect";
import { PrunePanel } from "./PrunePanel";
import { TrainingControls } from "./TrainingControls";

const api = vi.hoisted(() => ({
	start: vi.fn(),
	pause: vi.fn(async () => undefined),
	reset: vi.fn(async () => undefined),
	pruneScores: vi.fn(),
}));
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	renewTrainingWorker: () => undefined,
}));

const COMPARE = "Train plain, L1 and L2";
const store = () => useTrainingStore.getState();
const kinds = () => api.start.mock.calls.map((call) => call[1].regularization);
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)));
const lines = () => document.querySelectorAll("polyline").length;

/** The worker's side: run n ends when told to, and so does each prune scoring. */
let runs: (() => void)[];
let scorings: { answer(score: number): void; fail(): void }[];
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
	for (const each of [useTrainingStore, useArchitectureStore, useUIStore])
		(each as typeof useUIStore).setState(
			(each as typeof useUIStore).getInitialState(),
		);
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
		for (const n of [0, 1, 2]) {
			if (n > 0) await endRun(n);
			await score(n);
		}
		expect(open().length).toBeGreaterThan(10);
	});

	it("stops at Reset, and at a Train pressed while a run is scored", async () => {
		await press(COMPARE);
		await press("Reset");
		await endRun(0);
		expect(kinds()).toEqual(["none"]);
		expect(store()).toMatchObject({ status: "idle", comparing: null });

		act(() => store().updateTrainingConfig({ regularization: "l1" }));
		await press(COMPARE);
		await endRun(1);
		await press("Train");
		await score(0);
		expect(kinds()).toEqual(["none", "none", "l1"]);
		expect(store()).toMatchObject({ status: "loading", comparing: null });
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
			const before = [useTrainingStore, useArchitectureStore, useUIStore].map(
				(each) => each.getState(),
			);
			act(change);
			expect(lines()).toBe(0);
			act(() => {
				useTrainingStore.setState(before[0] as object);
				useArchitectureStore.setState(before[1] as object);
				useUIStore.setState(before[2] as object);
			});
			expect(lines()).toBe(2);
		}
		act(() => store().updateTrainingConfig({ epochs: 3 }));
		await curve();
		expect(Object.keys(store().pruneCurves)).toEqual(["l1"]);
	});

	it("go at Reset and when a comparison starts", async () => {
		await curve();
		await press("Reset");
		expect(store().pruneCurves).toEqual({});
		await curve();
		expect(lines()).toBe(1);
		await press(COMPARE);
		expect(store().pruneCurves).toEqual({});
	});

	it("and the slider wait for a run when the network is another one", async () => {
		const locked = () =>
			screen.getByRole<HTMLInputElement>("slider", {
				name: "Connections removed",
			}).disabled;
		await curve();
		expect(locked()).toBe(false);
		act(() => useArchitectureStore.getState().applyPreset("deep-dense"));
		expect(locked()).toBe(true);
		expect(lines()).toBe(0);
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

	it("drop a slider reading that belongs to an older run", async () => {
		await curve();
		const slider = screen.getByRole("slider", { name: "Connections removed" });
		await act(async () =>
			fireEvent.change(slider, { target: { value: "0.5" } }),
		);
		await press("Train");
		await endRun(1);
		await score(2, 80); // the new run's own first reading
		await score(1, 11); // the old answer, late
		expect(store().pruned?.score).toBe(80);
		await score(3, 81); // asked again, for the new run
		expect(store().pruned?.score).toBe(81);
	});
});
