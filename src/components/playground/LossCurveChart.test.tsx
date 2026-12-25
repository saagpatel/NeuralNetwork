import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startTraining } from "@/lib/run-training";
import { useTrainingStore } from "@/stores/training-store";
import type { TrainingUpdate } from "@/types";
import { LossCurveChart } from "./LossCurveChart";

const api = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("comlink", () => ({ proxy: (value: unknown) => value }));
vi.mock("@/workers/training.api", () => ({
	getTrainingWorker: () => ({ api, failure: new Promise(() => undefined) }),
	renewTrainingWorker: () => undefined,
}));

beforeEach(() => {
	api.start.mockReset().mockReturnValue(new Promise(() => undefined));
	useTrainingStore.setState(useTrainingStore.getInitialState());
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
		new DOMRect(0, 0, 320, 400),
	);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/** Send two epochs with this penalty through the page, as the worker would. */
async function epochs(penalty: number) {
	await act(async () => void startTraining());
	const send = api.start.mock.lastCall?.[4] as (u: unknown) => Promise<void>;
	const values = {
		trainLoss: 0.5,
		trainAccuracy: 1,
		valLoss: 1,
		valAccuracy: 1,
	};
	const rest = { batch: 1, totalBatches: 1, weightSnapshots: [] };
	for (const epoch of [0, 1])
		await act(async () =>
			send({ epoch, penalty, ...values, ...rest } as Partial<TrainingUpdate>),
		);
}

it("draws the penalty the worker reports as a line of its own", async () => {
	const { container } = render(<LossCurveChart />);
	await epochs(0);
	expect(container.querySelector("path.penalty")).toBeNull();
	expect(container.textContent).toContain("Train loss");
	expect(container.textContent).not.toContain("Penalty");

	await epochs(0.25);
	const [penalty, error] = ["path.penalty", "path.train-loss"].map(
		(line) => container.querySelector(line)?.getAttribute("d") ?? "",
	);
	expect(penalty).toMatch(/^M0,/);
	expect(penalty).not.toBe(error);
	expect(container.textContent).toContain("Train error");
	expect(container.textContent).toContain("Penalty");
});

it("counts epochs from 1 on the axis, in the table and in the tooltip", async () => {
	const { container } = render(<LossCurveChart />);
	await epochs(0);
	const text = (query: string) =>
		[...container.querySelectorAll(query)].map((el) => el.textContent);
	expect(text(".x-axis .tick text")[0]).toBe("1");
	expect(
		screen.getAllByRole("rowheader").map((cell) => cell.textContent),
	).toEqual(["1", "2"]);

	const box = { getBBox: () => new DOMRect(0, 0, 80, 60) }; // jsdom has none
	Object.assign(container.querySelector(".tooltip text")!, box);
	fireEvent.mouseMove(container.querySelector(".overlay")!, { clientX: 0 });
	expect(text(".tooltip tspan")[0]).toBe("Epoch 1");
});
