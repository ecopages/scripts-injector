import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3001);
const baseURL = `http://localhost:${port}`;
const previewPort = port + 1;
const previewURL = `http://localhost:${previewPort}`;

export default defineConfig({
	testDir: './e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : 3,
	reporter: 'list',
	use: {
		baseURL,
		trace: 'on-first-retry',
	},
	projects: [
		{ name: 'site-dev', testMatch: 'root.spec.ts', use: { ...devices['Desktop Chrome'] } },
		{ name: 'site-build', testMatch: 'root.spec.ts', use: { ...devices['Desktop Chrome'], baseURL: previewURL } },
		{ name: 'package-chromium', testMatch: 'package.spec.ts', use: { ...devices['Desktop Chrome'] } },
		{ name: 'package-firefox', testMatch: 'package.spec.ts', use: { ...devices['Desktop Firefox'] } },
		{ name: 'package-webkit', testMatch: 'package.spec.ts', use: { ...devices['Desktop Safari'] } },
	],
	webServer: [
		{
			command: `pnpm --dir apps/www dev --port ${port}`,
			url: baseURL,
			reuseExistingServer: false,
			stdout: 'pipe',
			stderr: 'pipe',
			timeout: 120 * 1000,
		},
		{
			command: `pnpm --dir apps/www preview --port ${previewPort}`,
			url: previewURL,
			reuseExistingServer: false,
			stdout: 'pipe',
			stderr: 'pipe',
			timeout: 120 * 1000,
		},
	],
});
