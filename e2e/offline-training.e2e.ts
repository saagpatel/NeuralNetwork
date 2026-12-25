import { expect, test } from "@playwright/test";

const number = (text: string | null) =>
	Number((text ?? "").replace(/[^0-9.]/g, ""));

test("trains, resets and trains again with the network gone and nothing cached", async ({
	page,
	context,
}) => {
	test.setTimeout(600_000); // two whole runs on a software GPU
	let workers = 0;
	page.on("worker", () => workers++);
	await page.goto("/");
	const press = (name: string) =>
		page.getByRole("button", { name, exact: true }).click();
	const complete = page.getByText("Complete", { exact: true });
	await expect(
		page.getByRole("button", { name: "Train", exact: true }),
	).toBeEnabled();
	// Let the training worker finish loading, then fail every request. A route
	// also turns the browser's own cache off, so nothing can come from there.
	await page.waitForLoadState("networkidle");
	const requests: string[] = [];
	await context.route("**", (route) => {
		requests.push(route.request().url());
		return route.abort();
	});
	await context.setOffline(true);

	await press("Train");
	await expect(complete).toBeVisible({ timeout: 280_000 });
	const drawn = number(await page.getByTestId("drawn-score").textContent());
	const real = number(await page.getByTestId("real-score").textContent());
	expect(drawn).toBeGreaterThan(90);
	expect(real).toBeGreaterThan(50);
	await expect(page.locator("aside g.main path").first()).toBeVisible();
	await press("Final score");
	const sealed = page.getByTestId("sealed-score");
	await expect(sealed).toContainText(/\d+\.\d%/);
	console.log(`drawn ${drawn}, real ${real}, ${await sealed.textContent()}`);

	// The other result tabs were loaded in time too.
	await page.getByRole("tab", { name: "Confusion" }).click();
	await expect(page.getByText(/confusion matrix/i).first()).toBeVisible();
	await page.getByRole("tab", { name: "Activations" }).click();
	await expect(page.getByText(/test samples/i)).toBeVisible();

	// A new run takes the old network's scores down at once.
	await press("Train");
	await expect(sealed).toContainText("not scored");
	await expect(page.getByTestId("real-score")).toContainText("–");

	// Reset in the middle of it, then train to the end on the same worker.
	await expect(page.getByText("Training", { exact: true })).toBeVisible();
	await press("Reset");
	await expect(page.getByText("Ready", { exact: true })).toBeVisible();
	await press("Train");
	await expect(complete).toBeVisible({ timeout: 280_000 });
	expect(number(await page.getByTestId("real-score").textContent())).toBe(real);
	expect(workers).toBe(1);
	expect(requests).toEqual([]);
});
