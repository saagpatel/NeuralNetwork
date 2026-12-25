import { expect, test } from "@playwright/test";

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
	await expect(page.locator("aside g.main path").first()).toBeVisible();

	// The other result tabs were loaded in time too.
	await press("Confusion");
	await expect(page.getByText(/confusion matrix/i).first()).toBeVisible();
	await press("Activations");
	await expect(page.getByText(/test samples/i)).toBeVisible();

	// A new run takes the old results down at once.
	await press("Train");
	await expect(page.getByText(/test samples/i)).toHaveCount(0);

	// Reset in the middle of it, then train to the end on the same worker.
	await expect(page.getByText("Training", { exact: true })).toBeVisible();
	await press("Reset");
	await expect(page.getByText("Ready", { exact: true })).toBeVisible();
	await press("Train");
	await expect(complete).toBeVisible({ timeout: 280_000 });
	expect(workers).toBe(1);
	expect(requests).toEqual([]);
});
