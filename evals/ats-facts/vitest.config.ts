import { defineConfig } from "vitest/config"

const server = process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit"

export default defineConfig(() => {
  const copy = new URL(server)
  copy.pathname = "/provenfit_101"
  process.env.DATABASE_URL = copy.href
  return {
    resolve: { alias: { "@": `${import.meta.dirname}/../..` } },
    test: {
      root: `${import.meta.dirname}/../..`,
      include: ["evals/ats-facts/labels-check.ts"],
      testTimeout: 600_000,
      hookTimeout: 600_000,
    },
  }
})
