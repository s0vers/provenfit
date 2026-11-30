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

  if (mode === "retrieval") {
    const measured = new URL(server)
    measured.pathname = "/provenfit_100"
    process.env.DATABASE_URL = measured.href
    return {
      resolve,
      test: {
        include: ["evals/retrieval/use.run.ts"],
        globalSetup: "evals/retrieval/database.ts",
        setupFiles: ["test/migrate-database.ts", "test/end-pool.ts"],
        testTimeout: 3_600_000,
        hookTimeout: 600_000,
        fileParallelism: false,
      },
    }
  }

  if (mode === "retrieval-cases") {
    const copy = new URL(server)
    copy.pathname = `/${process.env.RETRIEVAL_CASES_FROM ?? "provenfit_100"}`
    process.env.DATABASE_URL = copy.href
    return {
      resolve,
      test: {
        include: ["evals/retrieval/cases.run.ts"],
        setupFiles: ["test/end-pool.ts"],
        testTimeout: 600_000,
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
