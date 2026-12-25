import { expect, test } from "@playwright/test";

const number = (text: string | null) =>
	Number((text ?? "").replace(/[^0-9.]/g, ""));

test("trains on drawn digits with the network blocked after load", async ({
	page,
	context,
}) => {
	await page.goto("/");
	await expect(
		page.getByRole("button", { name: "Train", exact: true }),
	).toBeEnabled();
	// Let the training worker finish loading, then cut every request.
	await page.waitForLoadState("networkidle");
	await context.setOffline(true);
	const requests: string[] = [];
	page.on("request", (r) => requests.push(r.url()));

	await page.getByRole("button", { name: "Train", exact: true }).click();
	await expect(page.getByText("Complete", { exact: true })).toBeVisible({
		timeout: 300_000,
	});

	const drawn = number(await page.getByTestId("drawn-score").textContent());
	const real = number(await page.getByTestId("real-score").textContent());
	expect(drawn).toBeGreaterThan(90);
	expect(real).toBeGreaterThan(50);
	expect(requests.filter((u) => /datasets|\.bin|idx|mnist/i.test(u))).toEqual(
		[],
	);

	await page.getByRole("button", { name: "Final score" }).click();
	await expect(page.getByTestId("sealed-score")).toContainText(/\d+\.\d%/);

	// A new run takes the old network's scores down at once.
	await page.getByRole("button", { name: "Train", exact: true }).click();
	await expect(page.getByTestId("sealed-score")).toContainText("not scored");
	await expect(page.getByTestId("real-score")).toContainText("–");
});
