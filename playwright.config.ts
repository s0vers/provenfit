import { availableParallelism } from "node:os"

import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2))),
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_URL ?? "http://localhost:7586",
    viewport: { width: 1512, height: 982 },
  },
  projects: [
    { name: "first-visit", testMatch: "new-jobs.spec.ts" },
    {
      name: "light",
      use: { colorScheme: "light" },
      testIgnore: "new-jobs.spec.ts",
      dependencies: ["first-visit"],
    },
    {
      name: "dark",
      use: { colorScheme: "dark" },
      testIgnore: "new-jobs.spec.ts",
      dependencies: ["first-visit"],
    },
  ],
})
