import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DenseActivationBar } from "./ActivationViewer";

afterEach(cleanup);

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
