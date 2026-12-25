import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { PlaygroundShell } from "./PlaygroundShell";

const image = Array.from({ length: 28 }, () => Array(28).fill([0]));
const api = {
	start: () => new Promise(() => undefined),
	reset: async () => undefined,
	getTestSamples: async () => ({ xs: [image], ys: [3] }),
	getActivationsBatch: async () => [[]],
};
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	terminateTrainingWorker: () => undefined,
}));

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
	await act(async () => useTrainingStore.getState().setStatus("complete"));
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
	expect(screen.getByText(/You changed the network/)).not.toBeNull();
});
