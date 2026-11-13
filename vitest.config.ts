import { defineConfig } from "vitest/config"

const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

export default defineConfig(({ mode }) => {
  const resolve = { alias: { "@": import.meta.dirname } }

  // `pnpm eval` measures a skill against the real provider saved in settings, so it uses the real database and
  // costs money. An eval only calls a skill's model step; it stores no facts.
  if (mode === "eval")
    return {
      resolve,
      test: { include: ["evals/**/*.eval.ts"], testTimeout: 180_000, fileParallelism: false },
    }

  // Tests use their own database on the same server, so they never touch the user's data.
  const testDatabase = new URL(server)
  testDatabase.pathname = "/provenfit_test"
  // The setup that creates the database runs in this process, and the test workers inherit it.
  process.env.DATABASE_URL = testDatabase.href
  return {
    resolve,
    test: {
      include: ["test/**/*.test.ts"],
      globalSetup: "test/create-database.ts",
      setupFiles: ["test/whole-answers.ts", "test/migrate-database.ts"],
      fileParallelism: false,
    },
  }
})
