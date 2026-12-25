import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_TRAINING_CONFIG } from "@/constants/defaults";
import { useTrainingStore } from "@/stores/training-store";
import { DatasetSelector } from "./DatasetSelector";
import { DrawnSettings } from "./DrawnSettings";

const store = () => useTrainingStore.getState();

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	useTrainingStore.setState(useTrainingStore.getInitialState());
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("sets the seed it shows when the settings came without one", () => {
	const old = { ...DEFAULT_TRAINING_CONFIG, epochs: 7, seed: undefined };
	store().setDatasetId("mnist");
	store().setTrainingConfig(old);
	render(<DatasetSelector />);
	fireEvent.click(screen.getByRole("button", { name: /Fashion-MNIST/ }));
	expect(store().trainingConfig.seed).toBeUndefined();
	fireEvent.click(screen.getByRole("button", { name: /Drawn here/ }));
	expect(store().trainingConfig).toEqual({ ...old, seed: 1 });
	act(() => store().updateTrainingConfig({ seed: 7 }));
	fireEvent.click(screen.getByRole("button", { name: /Drawn here/ }));
	expect(store().trainingConfig.seed).toBe(7);
});

it("locks the pen from the start of a run to its end, pauses included", () => {
	render(<DrawnSettings />);
	const sliders = screen.getAllByRole<HTMLInputElement>("slider");
	const locked = () => sliders.map((slider) => slider.disabled);
	for (const status of ["loading", "training", "paused"] as const) {
		act(() => store().setStatus(status));
		expect(locked()).toEqual([true, true, true]);
	}
	act(() => store().setStatus("complete"));
	expect(locked()).toEqual([false, false, false]);
});
