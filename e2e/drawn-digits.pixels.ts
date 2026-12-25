import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "@playwright/test";
import { PIXEL_FIXTURES } from "../src/lib/drawn-digits.fixtures";

const home = "http://digits.test/";
const source = stripTypeScriptTypes(
	readFileSync("src/lib/drawn-digits.ts", "utf8"),
);

test("a seed draws the pinned pixels in this browser", async ({ page }) => {
	await page.route(`${home}**`, (route) =>
		route.request().url().endsWith(".js")
			? route.fulfill({ contentType: "text/javascript", body: source })
			: route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
	);
	await page.goto(home);
	const hashes = await page.evaluate(
		async ({ url, fixtures }) => {
			const digits = await import(/* @vite-ignore */ url);
			return fixtures.map((f) =>
				digits.hashBytes(
					digits.generateDrawnSet(f.count, f.seed, f.params).images,
				),
			);
		},
		{ url: `${home}drawn-digits.js`, fixtures: PIXEL_FIXTURES },
	);
	expect(hashes).toEqual(PIXEL_FIXTURES.map((f) => f.hash));
});
