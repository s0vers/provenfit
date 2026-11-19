import { defineConfig } from "vitest/config"

const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

const testDatabaseOf = (address: string) => {
  const url = new URL(address)
  url.pathname = "/provenfit_test"
  return url.href
}

export default defineConfig(({ mode }) => {
  const resolve = { alias: { "@": import.meta.dirname } }

  // `pnpm eval` measures a skill against the real provider saved in settings, so it uses the real database and
  // costs money. An eval only calls a skill's model step; it stores no facts.
  if (mode === "eval")
    return {
      resolve,
      test: { include: ["evals/**/*.eval.ts"], testTimeout: 180_000, fileParallelism: false },
    }

  // `pnpm eval:replay` runs the evals with no provider: each model call is answered from evals/replay/runs, and
  // one with no answer there saves its prompt for someone to answer. Free, and run on the test database.
  if (mode === "replay") {
    process.env.DATABASE_URL = testDatabaseOf(server)
    return {
      resolve,
      test: {
        include: ["evals/**/*.eval.ts"],
        globalSetup: "test/create-database.ts",
        setupFiles: ["test/migrate-database.ts", "evals/replay/setup.ts"],
        testTimeout: 180_000,
        fileParallelism: false,
      },
    }
  }

  // Tests use their own database on the same server, so they never touch the user's data.
  // The setup that creates the database runs in this process, and the test workers inherit it.
  process.env.DATABASE_URL = testDatabaseOf(server)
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
