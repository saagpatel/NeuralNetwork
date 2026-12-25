import { defineConfig, devices } from "@playwright/test";

// Run `pnpm build` first. These tests use the static export in `out/`.
export default defineConfig({
	testDir: "e2e",
	testMatch: "**/*.e2e.ts",
	workers: 1,
	timeout: 180_000,
	expect: { timeout: 30_000 },
	use: { baseURL: "http://localhost:4173" },
	webServer: {
		command: "pnpm exec serve out -l 4173",
		url: "http://localhost:4173",
		reuseExistingServer: true,
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
