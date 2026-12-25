import { expect, test, type Page } from "@playwright/test";

const press = (page: Page, name: string) =>
	page.getByRole("button", { name, exact: true }).click();
const alert = (page: Page) =>
	page.getByText(/training code could not be loaded, or it stopped/);

/** One short run, to the end, with a score. */
async function trainToTheEnd(page: Page) {
	await press(page, "Train");
	await expect(page.getByText("Complete", { exact: true })).toBeVisible({
		timeout: 150_000,
	});
	await expect(alert(page)).toHaveCount(0);
	await expect(page.getByTestId("real-score")).toContainText("%");
}

test("says so when the training code cannot load, and trains once it can", async ({
	page,
	context,
}) => {
	await context.route(/worker/i, (route) => route.abort());
	await page.goto("/");
	await page.getByLabel("Epochs", { exact: true }).fill("1");
	await press(page, "Train");
	await expect(alert(page)).toBeVisible();
	await context.unroute(/worker/i);
	await trainToTheEnd(page);
});

test("survives a lost graphics device in the middle of a run", async ({
	page,
}) => {
	const loaded = page.waitForEvent("worker");
	await page.goto("/");
	const worker = await loaded;
	// Keep hold of the WebGL contexts, to take them away later.
	await worker.evaluate(() => {
		const contexts: WebGLRenderingContext[] = [];
		const real = OffscreenCanvas.prototype.getContext;
		OffscreenCanvas.prototype.getContext = function (
			this: OffscreenCanvas,
			...args: never[]
		) {
			const context = Reflect.apply(real, this, args);
			if (context && !contexts.includes(context)) contexts.push(context);
			return context;
		} as typeof real;
		Object.assign(self, {
			loseGraphics: () =>
				contexts.map((c) => c.getExtension("WEBGL_lose_context")?.loseContext())
					.length,
		});
	});
	await page.getByLabel("Epochs", { exact: true }).fill("3");
	await press(page, "Train");
	await expect(page.getByText("Training", { exact: true })).toBeVisible();
	const lost = await worker.evaluate(() =>
		(self as unknown as { loseGraphics(): number }).loseGraphics(),
	);
	test.skip(lost === 0, "this browser does not train on WebGL");
	await expect(alert(page)).toBeVisible();
	await page.getByLabel("Epochs", { exact: true }).fill("1");
	await trainToTheEnd(page);
});
