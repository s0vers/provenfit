import { defineConfig } from "vitest/config"

const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

const testDatabaseOf = (address: string) => {
  const url = new URL(address)
  url.pathname = "/provenfit_test"
  return url.href
}

export default defineConfig(({ mode }) => {
  const resolve = { alias: { "@": import.meta.dirname } }

  if (mode === "eval")
    return {
      resolve,
      test: {
        include: ["evals/**/*.eval.ts"],
        setupFiles: ["test/end-pool.ts"],
        testTimeout: 180_000,
        fileParallelism: false,
      },
    }

  if (mode === "replay") {
    process.env.DATABASE_URL = testDatabaseOf(server)
    return {
      resolve,
      test: {
        include: ["evals/**/*.eval.ts"],
        globalSetup: "test/create-database.ts",
        setupFiles: ["test/migrate-database.ts", "test/end-pool.ts", "evals/replay/setup.ts"],
        testTimeout: 180_000,
        fileParallelism: false,
      },
    }
  }

  process.env.DATABASE_URL = testDatabaseOf(server)
  return {
    resolve,
    test: {
      include: ["test/**/*.test.ts"],
      globalSetup: "test/create-database.ts",
      setupFiles: ["test/whole-answers.ts", "test/migrate-database.ts", "test/end-pool.ts"],
      fileParallelism: false,
    },
  }
})
