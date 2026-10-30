// Runs `next dev` or `next start` on 127.0.0.1 at PROVENFIT_PORT, 7586 by default, the port Docker publishes the
// app on. npm runs it with --env-file-if-exists=.env, so the port can be set in .env like every other setting.
// Usage: node scripts/next.mjs dev|start [more next arguments]
import { spawn } from "node:child_process"
import { createRequire } from "node:module"

const [command, ...rest] = process.argv.slice(2)
if (command !== "dev" && command !== "start") throw new Error("Usage: node scripts/next.mjs dev|start [next arguments]")
const port = process.env.PROVENFIT_PORT?.trim() || "7586"
const next = createRequire(import.meta.url).resolve("next/dist/bin/next")
const child = spawn(process.execPath, [next, command, "-H", "127.0.0.1", "-p", port, ...rest], { stdio: "inherit" })
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal))
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
