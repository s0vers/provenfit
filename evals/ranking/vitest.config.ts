import { defineConfig } from "vitest/config"

const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

export default defineConfig(() => {
  const copy = new URL(server)
  copy.pathname = "/provenfit_profiles"
  process.env.DATABASE_URL = copy.href
  return {
    resolve: { alias: { "@": `${import.meta.dirname}/../..` } },
    test: {
      root: `${import.meta.dirname}/../..`,
      include: ["evals/ranking/profiles-check.ts"],
      globalSetup: "evals/ranking/create-database.ts",
      setupFiles: ["test/migrate-database.ts", "test/end-pool.ts"],
      testTimeout: 1_800_000,
      hookTimeout: 600_000,
    },
  }
})
