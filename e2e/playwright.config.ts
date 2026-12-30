import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// The backoffice sign-in is in the same file that configures the stack.
const ENV_FILE = "../.env";
if (existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const isCi = Boolean(process.env.CI);

/** Runs against the full stack, so start it first with "docker compose up -d". */
export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  workers: 4,
  forbidOnly: isCi,
  retries: 0,
  reporter: "list",
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:8088",
    // The temporary Kubernetes cluster has no real certificate.
    ignoreHTTPSErrors: process.env.BASE_URL?.startsWith("https://eticket.localhost") ?? false,
    trace: "retain-on-failure",
    // On a developer's computer the installed Chrome is used, so no browser needs to be downloaded.
    ...(isCi ? {} : { channel: "chrome" }),
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
  ],
});
