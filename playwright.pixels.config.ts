import { defineConfig, devices } from "@playwright/test";

// One seed must give the same pixels in every engine. No server and no build:
// the test hands the source file to a blank page.
export default defineConfig({
	testDir: "e2e",
	testMatch: "**/*.pixels.ts",
	projects: [
		{ name: "chromium", use: { ...devices["Desktop Chrome"] } },
		{ name: "firefox", use: { ...devices["Desktop Firefox"] } },
		{ name: "webkit", use: { ...devices["Desktop Safari"] } },
	],
});
