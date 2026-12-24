import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  projects: [
    { name: "campaign", testMatch: "campaign*.spec.ts" },
    // Prior UI journeys remain available for reference, outside the current default suite.
    { name: "legacy", testMatch: "activate*.spec.ts" },
  ],
  timeout: 90_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5175",
    channel: "chrome",
    headless: true,
    viewport: { width: 1440, height: 1100 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port 5175 --strictPort",
    url: "http://127.0.0.1:5175",
    reuseExistingServer: false,
    env: { EVENT_PORTAL_DB_PATH: "/tmp/event-portal-playwright.sqlite", EVENT_PORTAL_TEST_MODE: "1", ADMIN_USERNAME: "manulife", ADMIN_PASSWORD: "Manulife1", ADMIN_DELETE_PASSWORD: "test-level-2", BFL_API_KEY: "mock-key-never-sent", NODE_OPTIONS: "--import ./tests/helpers/mock-bfl.mjs", MOCK_BFL_LOG: "/tmp/event-portal-bfl.log", MOCK_BFL_MODE: "/tmp/event-portal-bfl.mode" },
    timeout: 30_000,
  },
});
