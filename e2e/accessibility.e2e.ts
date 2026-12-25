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

const TABS = ["Loss", "Confusion", "Activations", "Prune"];

/** Open each result tab in turn and audit the page. */
async function auditTabs(page: Page, tabs = TABS) {
	for (const tab of tabs) {
		await page.getByRole("tab", { name: tab, exact: true }).click();
		expect(summary(await audit(page)), tab).toEqual([]);
	}
}

/** Drawings with no name of their own and no image around them that has one. */
const unnamed = (page: Page) =>
	page.evaluate(() => {
		const named = (el: Element) =>
			Boolean(
				el.getAttribute("aria-label") ||
					document.getElementById(el.getAttribute("aria-labelledby") ?? ""),
			);
		return [...document.querySelectorAll("canvas, svg, [role=img]")]
			.filter((el) => {
				const image = el.parentElement?.closest("[role=img]");
				return (
					!el.closest("button, [aria-hidden=true]") &&
					!named(el) &&
					!(image && named(image))
				);
			})
			.map((el) => el.outerHTML.slice(0, 120));
	});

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
	await auditTabs(page);

	// Nothing drawn is left without words, on any tab.
	for (const [tab, drawn] of [
		["Loss", "#results-panel svg"],
		["Confusion", "#results-panel canvas[role=img]"],
		["Activations", "#results-panel div[role=img]"],
		["Prune", "#results-panel figure svg"],
	]) {
		await page.getByRole("tab", { name: tab, exact: true }).click();
		await expect(page.locator(drawn).first()).toBeVisible();
		expect(await unnamed(page), tab).toEqual([]);
		// And this check does notice when the words are gone.
		await page
			.locator(drawn)
			.first()
			.evaluate((el) => {
				el.removeAttribute("aria-label");
				el.removeAttribute("aria-labelledby");
			});
		expect(await unnamed(page), `${tab}, name removed`).toHaveLength(1);
		// Leaving the tab and coming back draws it anew, with its name.
	}

	// Another network: a notice takes the place of the results, on every tab.
	const notice = page
		.getByRole("status")
		.filter({ hasText: "You changed the network" });
	await expect(notice).toHaveCount(0);
	await page.getByLabel("Preset").selectOption({ label: "Deep Dense" });
	await expect(notice).toBeVisible();
	await auditTabs(page);

	// The comparison: every setting is locked, and progress is announced.
	await page.getByRole("button", { name: "Train plain, L1 and L2" }).click();
	await expect(
		page.getByRole("status").filter({ hasText: "training plain, 1 of 3" }),
	).toHaveCount(1);
	await expect(page.getByLabel("Preset")).toBeDisabled();
	await auditTabs(page);
	await page.getByRole("button", { name: "Reset", exact: true }).click();
	await expect(page.getByLabel("Preset")).toBeEnabled();
});

test("axe finds nothing in an open drawer or beside a failure message", async ({
	page,
	context,
}) => {
	await context.route(/worker/i, (route) => route.abort());
	await page.goto("/");
	await page.getByRole("button", { name: "Train", exact: true }).click();
	await expect(
		page.getByRole("alert").filter({ hasText: "Training failed" }),
	).toBeVisible();
	expect(summary(await audit(page))).toEqual([]);
	await page.setViewportSize({ width: 390, height: 844 });
	for (const name of ["scores and results", "dataset and network"]) {
		await page.getByRole("button", { name: `Show ${name}` }).click();
		await expect(
			page.getByRole("button", { name: `Close ${name}` }),
		).toBeFocused();
		expect(summary(await audit(page)), name).toEqual([]);
	}
});

test("every control the Tab key reaches has a name and shows its focus", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("tab", { name: "Prune" }).click();
	await page.locator("body").evaluate((body) => {
		(document.activeElement as HTMLElement).blur();
		body.focus();
	});
	const seen = new Set<string>();
	for (let i = 0; i < 80; i++) {
		await page.keyboard.press("Tab");
		const here = await page.evaluate(() => {
			const el = document.activeElement as HTMLElement;
			if (el === document.body) return null;
			const label = el.getAttribute("aria-labelledby");
			const style = getComputedStyle(el);
			return {
				name:
					el.getAttribute("aria-label") ||
					(label && document.getElementById(label)?.innerText) ||
					el.innerText?.trim() ||
					"",
				html: el.outerHTML.slice(0, 120),
				focus: `${style.outlineStyle} ${style.outlineWidth}`,
			};
		});
		if (!here) continue;
		expect(here.name, here.html).not.toBe("");
		expect(here.focus, here.html).toBe("solid 2px");
		seen.add(here.name);
	}
	for (const name of ["Train", "Overfit demo", "Train plain, L1 and L2"])
		expect([...seen]).toContain(name);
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
