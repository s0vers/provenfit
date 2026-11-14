import { defineConfig } from "@playwright/test"

/**
 * The interface checks: every screen is opened in a real browser, in light and in dark, and held to the WCAG
 * rules axe can test. They run against an app that is already up (`pnpm dev`, or the built app in CI) and that
 * holds the rows in e2e/seed.sql, so there is something on each screen to check.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // At the default count, server actions and redirects on the development server time out under load.
  workers: 4,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_URL ?? "http://localhost:7586",
    viewport: { width: 1512, height: 982 },
  },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
})
