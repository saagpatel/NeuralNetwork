import { expect, test, type Page } from "@playwright/test";

/** Press Tab until the focused control has this name. No mouse, no focus() shortcut. */
async function tabTo(page: Page, name: string) {
	for (let i = 0; i < 150; i++) {
		await page.keyboard.press("Tab");
		const here = await page.evaluate(() => {
			const el = document.activeElement as HTMLElement | null;
			return (el?.getAttribute("aria-label") || el?.innerText || "").trim();
		});
		if (here === name) return;
	}
	throw new Error(`Tab never reached "${name}"`);
}

test("build, train, score, prune and read results with the keyboard only", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/");
	await page.getByRole("button", { name: "Train", exact: true }).waitFor();

	// Build: load a preset, then make the first hidden layer a little smaller.
	await tabTo(page, "Preset");
	await page.keyboard.press("ArrowDown");
	await tabTo(page, "Layer 2 units");
	for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
	await expect(page.getByRole("slider", { name: "Layer 2 units" })).toHaveValue(
		"120",
	);

	// A short run, started from the Train button.
	await tabTo(page, "Epochs");
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type("1");
	await tabTo(page, "Train");
	const outline = await page.evaluate(
		() => getComputedStyle(document.activeElement!).outlineStyle,
	);
	expect(outline).not.toBe("none");
	await page.keyboard.press("Enter");
	// The button changes to Pause and back, and keeps the focus.
	const run = page.getByRole("button", { name: /^(Train|Pause)$/ });
	await expect(run).toBeFocused();
	await expect(page.getByText("Complete", { exact: true })).toBeVisible({
		timeout: 300_000,
	});
	await expect(run).toBeFocused();

	// Read the scores, then ask for the sealed one.
	await expect(page.getByTestId("drawn-score")).toContainText("%");
	await expect(page.getByTestId("real-score")).toContainText("%");
	await tabTo(page, "Final score");
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("sealed-score")).toContainText(/\d+\.\d%/);

	// Move along the result tabs with arrow keys, then prune with the slider.
	await tabTo(page, "Loss");
	for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
	await expect(page.getByRole("tab", { name: "Prune" })).toHaveAttribute(
		"aria-selected",
		"true",
	);
	await tabTo(page, "Connections removed");
	await page.keyboard.press("End");
	await expect(page.getByTestId("prune-readout")).toContainText(
		/Kept 4\d\d of 95,280/,
	);
	// Reduced motion: panels do not slide.
	const slide = await page
		.locator("aside")
		.first()
		.evaluate((el) => getComputedStyle(el).transitionDuration);
	expect(parseFloat(slide)).toBeLessThan(0.001);
});
