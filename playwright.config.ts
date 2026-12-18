import { defineConfig } from "@playwright/test";

/**
 * Browser end-to-end tests (tests/e2e). By default Playwright starts a disposable stack
 * (tests/e2e/stack.mjs: *_e2e database, Redis DB 1, api :4100, web :3100) that is reset and
 * seeded on every run. Set E2E_BASE_URL to run against a stack you started yourself.
 */
const external = process.env.E2E_BASE_URL;
const baseURL = external ?? `http://localhost:${process.env.E2E_WEB_PORT ?? "3100"}`;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts$/,
  // One shared company and database: run serially.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    // Local runs use the installed Chrome; CI installs Playwright's Chromium.
    channel: process.env.CI ? undefined : "chrome",
    launchOptions: { args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: external ? undefined : {
    command: "node tests/e2e/stack.mjs",
    url: `${baseURL}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
  },
});
