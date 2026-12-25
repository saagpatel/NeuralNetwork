import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTrainingStore } from "@/stores/training-store";
import { getTrainingWorker } from "@/workers/training.api";
import { ActivationViewer, DenseActivationBar } from "./ActivationViewer";

vi.mock("@/workers/training.api", () => ({ getTrainingWorker: vi.fn() }));

const LAYER = [
	{ layerName: "out", shape: [1, 2], data: new Float32Array([0, 1]) },
];
const never = () => new Promise<never>(() => undefined);

/** A worker that answers with `api` until `lose` is called. */
function worker(api: object): () => void {
	let lose = () => {};
	const failure = new Promise<never>((_, reject) => {
		lose = () => reject(new Error("gone"));
	});
	failure.catch(() => undefined);
	vi.mocked(getTrainingWorker).mockReturnValue({
		api,
		failure,
	} as unknown as ReturnType<typeof getTrainingWorker>);
	return () => lose();
}

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	useTrainingStore.setState({ status: "complete" });
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	useTrainingStore.setState({ status: "idle" });
});

const samples = async () => ({ xs: [[0], [1]], ys: [1, 1] });

it.each([
	["the samples", { getTestSamples: never }],
	[
		"their activations",
		{ getTestSamples: samples, getActivationsBatch: never },
	],
])(
	"stops loading and says so when the worker is lost before %s",
	async (_, api) => {
		const lose = worker(api);
		render(<ActivationViewer />);
		expect(screen.getByText("Loading samples…")).toBeTruthy();
		await act(async () => lose());
		await waitFor(() =>
			expect(screen.queryByText("Loading samples…")).toBeNull(),
		);
		expect(screen.getByRole("status").textContent).toContain("unavailable");
	},
);

it("says so when a fresh worker has no network, also on the next click", async () => {
	const getActivations = vi.fn(async (): Promise<typeof LAYER> => []);
	worker({
		getTestSamples: samples,
		getActivationsBatch: async () => [LAYER, LAYER],
		getActivations,
	});
	render(<ActivationViewer />);
	await screen.findByText("Layer Activations");
	const digits = screen.getAllByRole("button");
	for (const digit of [1, 0]) {
		await act(async () => digits[digit]!.click());
		expect(screen.getByRole("status").textContent).toContain("unavailable");
		expect(screen.queryByText("Layer Activations")).toBeNull();
	}
	// A real answer takes the message away.
	getActivations.mockResolvedValue(LAYER);
	await act(async () => digits[1]!.click());
	expect(screen.queryByRole("status")).toBeNull();
	expect(screen.getByText("Layer Activations")).toBeTruthy();
});

it("clears the old digit's activations when the new digit's never come", async () => {
	const lose = worker({
		getTestSamples: samples,
		getActivationsBatch: async () => [LAYER, LAYER],
		getActivations: never,
	});
	render(<ActivationViewer />);
	await screen.findByText("Layer Activations");
	const digits = screen.getAllByRole("button");
	act(() => digits[1]!.click());
	await act(async () => lose());
	await waitFor(() =>
		expect(screen.queryByText("Layer Activations")).toBeNull(),
	);
	expect(screen.getByRole("status").textContent).toContain("unavailable");
});

it("names the strongest of all outputs, not only of those it draws", () => {
	const outputs = new Float32Array(128);
	const { rerender } = render(<DenseActivationBar activations={outputs} />);
	const name = () => screen.getByRole("img").getAttribute("aria-label");
	expect(name()).toBe("128 neuron outputs, strongest 0.00");
	const strong = outputs.slice();
	strong[100] = 2.5;
	rerender(<DenseActivationBar activations={strong} />);
	expect(name()).toBe("128 neuron outputs, strongest 2.50");
});
