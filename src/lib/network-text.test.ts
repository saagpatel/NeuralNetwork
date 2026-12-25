import { describe, expect, it } from "vitest";
import { PRESETS } from "@/constants/presets";
import { describeNetwork } from "./network-text";

describe("describeNetwork", () => {
	it("names every layer of the Simple Dense preset", () => {
		expect(describeNetwork(PRESETS[0].layers, [28, 28, 1])).toBe(
			"1. Input, 28 by 28 by 1. 2. Flatten. 3. Dense, 128 units, relu. 4. Dense, 10 units, softmax.",
		);
	});

	it("describes convolution, pooling and dropout", () => {
		const text = describeNetwork(
			[
				{
					type: "conv2d",
					filters: 6,
					kernelSize: 5,
					strides: 1,
					padding: "valid",
					activation: "tanh",
				},
				{ type: "maxPooling2d", poolSize: 2, strides: 2 },
				{ type: "dropout", rate: 0.5 },
			],
			[28, 28, 1],
		);
		expect(text).toContain(
			"Convolution, 6 filters, 5 by 5, valid padding, tanh",
		);
		expect(text).toContain("Max pooling, 2 by 2");
		expect(text).toContain("Dropout, rate 0.5");
	});
});
