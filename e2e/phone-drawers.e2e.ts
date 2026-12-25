import { expect, test } from "@playwright/test";

test("on a 320 pixel phone each panel opens, fills no more than the screen and closes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto("/");
	const canvas = page.locator("main canvas").first();
	// The panels start closed, so the network is what you see and can touch.
	const atMiddle = () =>
		page.evaluate(() =>
			Boolean(document.elementFromPoint(160, 250)?.closest("main")),
		);
	await expect(canvas).toBeVisible();
	await expect.poll(atMiddle).toBe(true);
	await expect(page.locator("body")).toBeFocused();

	for (const [show, name] of [
		["Show scores and results", "Scores and results"],
		["Show dataset and network", "Dataset and network"],
	]) {
		const opener = page.getByTitle(show);
		const panel = page.getByRole("complementary", { name });
		const close = panel.getByRole("button", {
			name: `Close ${name.toLowerCase()}`,
		});
		await opener.click();
		await expect(close).toBeFocused();
		await expect.poll(atMiddle).toBe(false);
		// Settled inside the screen, with the button where a finger can reach it.
		await expect(close).toBeInViewport({ ratio: 1 });
		await close.click();
		await expect(opener).toBeFocused();
		await expect.poll(atMiddle).toBe(true);
	}

	// The header stays in reach, and opening one drawer closes the other.
	await page.getByTitle("Show scores and results").click();
	await page.getByTitle("Show dataset and network").click();
	await expect(
		page.getByRole("button", { name: "Close dataset and network" }),
	).toBeFocused();
	await expect(page.locator("aside:not([inert])")).toHaveCount(1);
});

test("on a laptop both panels start open and have no close button", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/");
	for (const name of ["Scores and results", "Dataset and network"])
		await expect(page.getByRole("complementary", { name })).toBeInViewport();
	await expect(page.getByRole("button", { name: /^Close / })).toHaveCount(0);
});

test("on a short phone a drawer scrolls to all of its content", async ({
	page,
}) => {
	await page.setViewportSize({ width: 568, height: 320 });
	await page.goto("/");
	await page.getByTitle("Show scores and results").click();
	const results = page.getByRole("tabpanel");
	await page.getByRole("tab", { name: "Prune" }).click();
	const button = results.getByRole("button", { name: /Train plain/ });
	const box = await results.boundingBox();
	expect(box?.height).toBeGreaterThan(250);
	await button.scrollIntoViewIfNeeded();
	await expect(button).toBeInViewport({ ratio: 1 });
	// Escape works after a tap on plain text, with the focus nowhere.
	await page.getByText("Real handwriting", { exact: true }).click();
	await page.keyboard.press("Escape");
	await expect(page.getByTitle("Show scores and results")).toBeFocused();
});

test("a drawer left open does not come back after a turn of the screen", async ({
	page,
}) => {
	await page.setViewportSize({ width: 800, height: 600 });
	await page.goto("/");
	await page.getByTitle("Show scores and results").click();
	await expect(
		page.getByRole("button", { name: "Close scores and results" }),
	).toBeFocused();
	await page.setViewportSize({ width: 1100, height: 600 });
	const open = page.locator("aside:not([inert])");
	await expect(open).toHaveCount(2); // both are columns now
	await page.setViewportSize({ width: 800, height: 600 });
	await expect(open).toHaveCount(0);
});
