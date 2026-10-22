// Lets plain Node run the app's TypeScript modules: resolves the "@/" alias and extensionless imports to .ts
// files, and replaces "server-only" (which throws outside a React server) with an empty module.
// Load with: node --import ./scripts/ts-register.mjs <script>
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function asFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (existsSync(candidate) && !candidate.endsWith(path.sep)) return pathToFileURL(candidate).href
  }
  return null
}

export async function resolve(specifier, context, next) {
  if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true }
  if (specifier.startsWith("@/")) {
    const url = asFile(path.join(root, specifier.slice(2)))
    if (url) return { url, shortCircuit: true }
  }
  if (specifier.startsWith(".") && context.parentURL?.startsWith("file:") && !path.extname(specifier)) {
    const url = asFile(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier))
    if (url) return { url, shortCircuit: true }
  }
  return next(specifier, context)
}
