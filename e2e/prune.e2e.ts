import { expect, test } from "@playwright/test";

test("pruning at 0 changes nothing, and cutting 99 percent keeps 1,017 connections", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByLabel("Epochs", { exact: true }).fill("2"); // a short run
	await page.getByRole("button", { name: "Train", exact: true }).click();
	await expect(page.getByText("Complete", { exact: true })).toBeVisible({
		timeout: 300_000,
	});
	const real = (await page.getByTestId("real-score").textContent())!.match(
		/[\d.]+(?=%)/,
	)![0];

	await page.getByRole("button", { name: "Prune", exact: true }).click();
	const readout = page.getByTestId("prune-readout");
	// At 0 the pruned copy scores exactly what the trained network scored.
	await page.getByRole("slider", { name: "Connections removed" }).fill("0");
	await expect(readout).toContainText(`Real score ${real}%`);
	await expect(readout).toContainText("Kept 101,632 of 101,632");

	await page.getByRole("slider", { name: "Connections removed" }).fill("0.99");
	await expect(readout).toContainText("Kept 1,017 of 101,632");
});
