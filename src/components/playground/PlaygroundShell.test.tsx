import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { networkKey } from "@/lib/run-setup";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { NetworkCanvas } from "./NetworkCanvas";
import { PlaygroundShell } from "./PlaygroundShell";

const image = Array.from({ length: 28 }, () => Array(28).fill([0]));
const api = {
	start: () => new Promise(() => undefined),
	reset: async () => undefined,
	getTestSamples: async () => ({ xs: [image], ys: [3] }),
	getActivationsBatch: async () => [
		[{ layerName: "output", shape: [1, 2], data: new Float32Array([0, 1]) }],
	],
};
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	terminateTrainingWorker: () => undefined,
}));

const STORES = [
	useTrainingStore,
	useArchitectureStore,
	useUIStore,
] as unknown as (typeof useUIStore)[];
const training = () => useTrainingStore.getState();
const NOTICE = /You changed the network or dataset/;

const noObserver = class {
	observe() {}
	disconnect() {}
};
beforeEach(() => {
	vi.stubGlobal("ResizeObserver", noObserver);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	for (const each of STORES) each.setState(each.getInitialState());
	useUIStore.setState({ rightPanelTab: "activations" });
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const samples = () => screen.queryByText(/test samples/i);
const press = (name: string) =>
	act(async () => screen.getByRole("button", { name }).click());
/** Train, and let the run end. */
async function finishRun() {
	await press("Train");
	await act(async () => training().setStatus("complete"));
	expect(samples()).not.toBeNull();
}

it("takes the results of a run away with Train, Reset or another network", async () => {
	render(<PlaygroundShell />);
	await finishRun();
	await press("Train");
	expect(samples()).toBeNull();

	await finishRun();
	await press("Reset");
	expect(samples()).toBeNull();

	await finishRun();
	act(() => useArchitectureStore.getState().applyPreset("deep-dense"));
	expect(samples()).toBeNull();
	expect(screen.queryAllByText(NOTICE)).not.toEqual([]);
});

it("speaks of old results only when there are some, and for a dataset too", async () => {
	render(<PlaygroundShell />);
	await press("Train");
	act(() => training().setError("no memory"));
	act(() => training().setDataset("fashion-mnist"));
	expect(screen.queryAllByText(NOTICE)).toEqual([]);

	act(() => training().setDataset("drawn"));
	await finishRun();
	act(() => training().setDataset("fashion-mnist")); // the layers stay the same
	expect(screen.queryAllByText(NOTICE)).not.toEqual([]);
	expect(samples()).toBeNull();
});

it("locks every setting while a run is going or paused", async () => {
	render(<PlaygroundShell />);
	const open = () =>
		[
			...screen
				.getByRole("complementary", { name: "Dataset and network" })
				.querySelectorAll<HTMLInputElement>("button, input, select"),
			screen.getByRole<HTMLButtonElement>("button", { name: "Overfit demo" }),
		].filter((c) => !c.disabled && c.textContent !== "Close");
	expect(open().length).toBeGreaterThan(10);
	await press("Train");
	for (const status of ["loading", "training", "paused"] as const) {
		act(() => training().setStatus(status));
		expect(open()).toEqual([]);
	}
});

it("holds a tour step that changes the network until the run ends", async () => {
	render(<PlaygroundShell />);
	const layers = () => useArchitectureStore.getState().layers;
	const before = layers();
	const tour = (id: string) =>
		act(() => useUIStore.getState().setActiveTutorial(id));
	await press("Train");
	tour("how-cnns-see-images");
	expect(screen.getByText("Waiting for your run")).not.toBeNull();
	expect(screen.queryByText(/We've loaded/)).toBeNull();
	expect(layers()).toBe(before);
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled,
	).toBe(true);
	act(() => training().setStatus("complete"));
	// The fresh results stay until Next.
	expect(screen.getByText("Your run is over")).not.toBeNull();
	expect(layers()).toBe(before);
	await press("Next");
	expect(screen.getByText(/We've loaded the Simple CNN/)).not.toBeNull();
	expect(layers()).not.toBe(before);

	// A run started from the step itself changes nothing about it.
	await press("Train");
	expect(screen.getByText(/We've loaded the Simple CNN/)).not.toBeNull();
	tour("why-overfitting-happens");
	expect(useUIStore.getState().overfittingMode).toBe(false);
	await press("Reset");
	expect(useUIStore.getState().overfittingMode).toBe(false);
	await press("Next");
	expect(useUIStore.getState().overfittingMode).toBe(true);
});

it("draws a changed network without the weights of the old one", async () => {
	const colors = new Set<unknown>();
	const pen = new Proxy({} as Record<string, unknown>, {
		get: () => () => undefined,
		set: (_, name, value) =>
			Boolean(String(name).endsWith("Style") ? colors.add(value) : true),
	});
	const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
	canvas.mockReturnValue(pen as unknown as null);
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
		new DOMRect(0, 0, 800, 600),
	);
	const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
	/** The colors of the next few frames. */
	const drawn = async () => {
		await wait();
		colors.clear();
		await wait();
		return new Set(colors);
	};
	render(<NetworkCanvas />);
	const plain = await drawn();
	const weights = new Float32Array(784 * 128).fill(-2);
	const biases = new Float32Array(128).fill(2);
	const layer = { layerIndex: 1, layerName: "d", shape: [784, 128] };
	const { layers, inputShape } = useArchitectureStore.getState();
	const datasetId = "drawn";
	act(() => {
		const network = networkKey({ layers, inputShape, datasetId });
		training().beginRun(1, network, null);
		training().setWeights([{ ...layer, weights, biases }]);
	});
	expect(await drawn()).not.toEqual(plain);
	act(() => training().setDataset("fashion-mnist"));
	expect(await drawn()).toEqual(plain);
});

it("opens when the browser refuses all storage", () => {
	vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
		throw new DOMException("denied", "SecurityError");
	});
	render(<PlaygroundShell />);
	act(() => useUIStore.getState().toggleDarkMode());
	expect(screen.getByRole("button", { name: "Train" })).not.toBeNull();
});

it("tells news from closed panels in one line outside them", async () => {
	const news = () =>
		screen
			.getAllByRole("status")
			.filter((e) => !e.closest("aside"))
			.map((e) => e.textContent)
			.join(" ");
	render(<PlaygroundShell />);
	expect(news()).toContain("Ready");
	act(() => {
		training().beginRun(1, "another network", null);
		training().setStatus("complete");
	});
	expect(news()).toContain("You changed the network");
	act(() => {
		training().beginRun(1, "", "l1");
		training().setStatus("complete");
	});
	expect(news()).toContain("Comparison: training L1, 2 of 3.");
	expect(news()).toContain("Comparing");
	expect(news()).not.toContain("Complete");
});
