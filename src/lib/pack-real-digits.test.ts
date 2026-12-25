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

describe("pack-real-digits", () => {
	it("stops on a cut-off download and leaves both packs alone", () => {
		const home = mkdtempSync(join(tmpdir(), "pack-digits-"));
		mkdirSync(join(home, "src/lib"), { recursive: true });
		const packs = ["visible", "sealed"].map((n) =>
			join(home, `src/lib/real-digits-${n}.ts`),
		);
		for (const pack of packs) writeFileSync(pack, "old");
		const one = `${`${"01".repeat(16)}\n`.repeat(32)} 7\n`;
		for (const part of ["tra", "cv", "wdep", "windep"])
			writeFileSync(join(home, `optdigits-orig.${part}`), one);
		const run = spawnSync(
			"node",
			[resolve("scripts/pack-real-digits.mjs"), home],
			{ cwd: home, encoding: "utf8" },
		);
		expect(run.status).not.toBe(0);
		expect(run.stderr).toContain("Expected 1797 sealed digits, got 1");
		for (const pack of packs) expect(readFileSync(pack, "utf8")).toBe("old");
		rmSync(home, { recursive: true });
	});
});
