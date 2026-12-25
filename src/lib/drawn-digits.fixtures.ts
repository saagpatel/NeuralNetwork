import type { DrawParams } from "./drawn-digits";

/** Pinned pixels, checked in Node by Vitest and in three browsers by Playwright. */
export const PIXEL_FIXTURES: {
	count: number;
	seed: number;
	params?: DrawParams;
	hash: string;
}[] = [
	{ count: 100, seed: 1, hash: "00810219" },
	{
		count: 2000,
		seed: 99,
		params: { wobble: 1, slant: -0.3, thickness: 1.4 },
		hash: "68628852",
	},
];
