import { defineConfig } from "vitest/config"

// Tests use their own database on the same server, so they never touch the user's data.
const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"
const testDatabase = new URL(server)
testDatabase.pathname = "/provenfit_test"
// The setup that creates the database runs in this process, and the test workers inherit it.
process.env.DATABASE_URL = testDatabase.href

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: "test/create-database.ts",
    setupFiles: "test/migrate-database.ts",
    fileParallelism: false,
  },
})
