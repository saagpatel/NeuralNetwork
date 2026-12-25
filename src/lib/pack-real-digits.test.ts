import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const COUNTS = { tra: 1934, cv: 946, wdep: 943, windep: 1797 };
type Part = keyof typeof COUNTS;
const parts = Object.keys(COUNTS) as Part[];

/** Run the packer on made-up files with these counts, over two old packs. */
function pack(counts: Record<Part, number>) {
	const home = mkdtempSync(join(tmpdir(), "pack-digits-"));
	try {
		mkdirSync(join(home, "src/lib"), { recursive: true });
		const packs = ["visible", "sealed"].map((n) =>
			join(home, `src/lib/real-digits-${n}.ts`),
		);
		for (const file of packs) writeFileSync(file, "old");
		const rows = `${"01".repeat(16)}\n`.repeat(32);
		for (const part of parts) {
			const digits = Array.from(
				{ length: counts[part] },
				(_, n) => `${rows} ${n % 10}\n`,
			);
			writeFileSync(join(home, `optdigits-orig.${part}`), digits.join(""));
		}
		const run = spawnSync(
			"node",
			[resolve("scripts/pack-real-digits.mjs"), home],
			{ cwd: home, encoding: "utf8" },
		);
		return { ...run, packs: packs.map((file) => readFileSync(file, "utf8")) };
	} finally {
		rmSync(home, { recursive: true });
	}
}

describe("pack-real-digits", () => {
	it("writes both packs when every file is complete", () => {
		const run = pack(COUNTS);
		expect(run.stderr).toBe("");
		expect(run.status).toBe(0);
		for (const text of run.packs) expect(text).toContain("_PACK =");
	});

	it.each(parts)(
		"stops when %s is cut off between two digits, and leaves both packs alone",
		(part) => {
			// The other files still hold more than 100 of every class.
			for (const count of [0, COUNTS[part] - 1]) {
				const run = pack({ ...COUNTS, [part]: count });
				expect(run.status).not.toBe(0);
				expect(run.stderr).toContain(
					`Expected ${COUNTS[part]} digits in optdigits-orig.${part}, got ${count}`,
				);
				expect(run.packs).toEqual(["old", "old"]);
			}
		},
	);
});
