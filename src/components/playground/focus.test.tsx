import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { PlaygroundShell } from "./PlaygroundShell";

const api = {
	start: () => new Promise(() => undefined),
	reset: async () => undefined,
	scoreSealed: () => new Promise(() => undefined),
};
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	terminateTrainingWorker: () => undefined,
	renewTrainingWorker: () => undefined,
}));

beforeEach(() => {
	for (const each of [
		useTrainingStore,
		useArchitectureStore,
		useUIStore,
	] as unknown as (typeof useUIStore)[])
		each.setState(each.getInitialState());
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: true, // a phone
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	render(<PlaygroundShell />);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const button = (name: string | RegExp) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
/** Focus a button and press it, as the keyboard does. */
const press = (name: string | RegExp) =>
	act(async () => {
		button(name).focus();
		button(name).click();
	});
const escape = () =>
	act(async () => {
		fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	});
const focus = () => document.activeElement;
const closeDrawer = () =>
	screen.queryByRole("button", { name: /^Close dataset/ });
const drawerOpen = () =>
	!closeDrawer()?.closest("aside")?.hasAttribute("inert");

it("keeps the focus on a button that switches itself off", async () => {
	await press("Train");
	expect(focus()).toBe(button("Train"));
	expect(button("Train").getAttribute("aria-disabled")).toBe("true");
	const { runId } = useTrainingStore.getState();
	await press("Train"); // off means off, focus or not
	expect(useTrainingStore.getState().runId).toBe(runId);
	act(() => button("Train").blur());
	expect(button("Train").disabled).toBe(true);

	act(() => useTrainingStore.getState().setStatus("complete"));
	await press("Show scores and results");
	await press("Final score");
	expect(focus()).toBe(button("Final score"));
	act(() => useUIStore.getState().setRightPanelTab("prune"));
	await press("Train plain, L1 and L2");
	expect(focus()).toBe(button("Training plain…"));
});

it("one Escape closes one thing: the menu or the tour, then the drawer", async () => {
	await press("Show dataset and network");
	await press("+ Add Layer");
	expect(focus()?.getAttribute("aria-expanded")).toBe("true");
	expect(focus()?.getAttribute("aria-haspopup")).toBe("true");
	act(() => button("Dropout").focus());
	await escape();
	expect(screen.queryByRole("button", { name: "Dropout" })).toBeNull();
	expect(focus()).toBe(button("+ Add Layer"));
	expect(drawerOpen()).toBe(true);

	await press("Guided tutorials");
	await escape();
	expect(focus()).toBe(button("Guided tutorials"));
	expect(focus()?.getAttribute("aria-expanded")).toBe("false");
	expect(drawerOpen()).toBe(true);

	await press("Guided tutorials");
	await press(/^What is a Neuron/);
	expect(focus()).toBe(screen.getByRole("dialog"));
	await escape();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(focus()).toBe(button("Guided tutorials"));
	expect(drawerOpen()).toBe(true);

	await escape();
	expect(drawerOpen()).toBe(false);
});

it("keeps a place in the layer list when a layer comes or goes", async () => {
	await press("Show dataset and network");
	await press("+ Add Layer");
	await press("Dropout");
	expect(focus()).toBe(button("+ Add Layer"));
	await press("Remove layer 2, Dense");
	expect(focus()).toBe(button("Remove layer 2, Dense")); // the next one moved up
	await press("Remove layer 3, Dropout");
	expect(focus()).toBe(button("Remove layer 2, Dense"));
});
