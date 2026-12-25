import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const audit = (page: Page) =>
	new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
		.analyze();

const summary = (results: Awaited<ReturnType<typeof audit>>) =>
	results.violations.map(
		(v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
	);

async function train(page: Page) {
	await page.goto("/");
	await page.getByLabel("Epochs", { exact: true }).fill("1");
	await page.getByRole("button", { name: "Train", exact: true }).click();
	await expect(page.getByText("Complete", { exact: true })).toBeVisible({
		timeout: 300_000,
	});
}

test("axe finds nothing on the first screen, on a laptop or a phone", async ({
	page,
}) => {
	for (const size of [
		{ width: 1280, height: 800 },
		{ width: 390, height: 844 },
	]) {
		await page.setViewportSize(size);
		await page.goto("/");
		await page.getByRole("button", { name: "Train", exact: true }).waitFor();
		expect(summary(await audit(page))).toEqual([]);
	}
});

test("axe finds nothing after a run, on every tab, and every chart and canvas has text", async ({
	page,
}) => {
	await train(page);
	for (const tab of ["Loss", "Confusion", "Activations", "Prune"]) {
		await page.getByRole("tab", { name: tab, exact: true }).click();
		expect(summary(await audit(page)), tab).toEqual([]);
	}
	// Each canvas or chart is an image with a name, or sits inside something that has one.
	const found = await page.evaluate(() => {
		const all = [...document.querySelectorAll("canvas, svg")];
		const unnamed = all.filter(
			(el) =>
				!el.closest("[aria-label], [aria-labelledby], button") &&
				el.getAttribute("aria-hidden") !== "true",
		);
		return {
			total: all.length,
			unnamed: unnamed.map((el) => `${el.tagName}.${el.className}`),
		};
	});
	expect(found.total).toBeGreaterThan(2);
	expect(found.unnamed).toEqual([]);
});

test("axe notices when a label is taken away", async ({ page }) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Train", exact: true }).waitFor();
	expect(summary(await audit(page))).toEqual([]);
	await page.getByRole("button", { name: "Copy share link" }).evaluate((el) => {
		el.removeAttribute("aria-label");
		el.removeAttribute("title");
	});
	expect(summary(await audit(page)).join()).toContain("button-name");
});
