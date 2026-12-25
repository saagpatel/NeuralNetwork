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

/** Open the page with a way to take the WebGL contexts away from its worker. */
async function openWithSwitch(page: Page) {
	const loaded = page.waitForEvent("worker");
	await page.goto("/");
	const worker = await loaded;
	await worker.evaluate(() => {
		const contexts: WebGL2RenderingContext[] = [];
		const lose = () =>
			contexts.map((c) => c.getExtension("WEBGL_lose_context")?.loseContext())
				.length;
		const real = OffscreenCanvas.prototype.getContext;
		OffscreenCanvas.prototype.getContext = function (
			this: OffscreenCanvas,
			...args: never[]
		) {
			const context = Reflect.apply(real, this, args);
			if (!context || contexts.includes(context)) return context;
			contexts.push(context);
			const read = context.readPixels;
			context.readPixels = (...values: never[]) => {
				Reflect.apply(read, context, values);
				if (Reflect.get(self, "loseAfterRead")) lose();
			};
			return context;
		} as typeof real;
		Object.assign(self, { loseGraphics: lose, loseAfterRead: false });
	});
	return worker;
}

test("survives a lost graphics device in the middle of a run", async ({
	page,
}) => {
	const worker = await openWithSwitch(page);
	await page.getByLabel("Epochs", { exact: true }).fill("3");
	await press(page, "Train");
	await expect(page.getByText("Training", { exact: true })).toBeVisible();
	const lost = await worker.evaluate(() =>
		(self as unknown as { loseGraphics(): number }).loseGraphics(),
	);
	test.skip(lost === 0, "this browser does not train on WebGL");
	await expect(page.getByText(/Training failed/)).toBeVisible();
	await page.getByLabel("Epochs", { exact: true }).fill("1");
	await trainToTheEnd(page);
});

test("shows no sealed score when the graphics device goes during the scoring", async ({
	page,
}) => {
	const worker = await openWithSwitch(page);
	await page.getByLabel("Epochs", { exact: true }).fill("1");
	await trainToTheEnd(page);
	await worker.evaluate(() => Object.assign(self, { loseAfterRead: true }));
	await press(page, "Final score");
	await expect(page.getByText(/sealed set could not be scored/)).toBeVisible();
	await expect(page.getByTestId("sealed-score")).toContainText("not scored");
});
