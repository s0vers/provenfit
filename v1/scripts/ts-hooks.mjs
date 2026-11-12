// Lets plain Node run the app's TypeScript modules: resolves the "@/" alias and extensionless imports to .ts
// files, replaces "server-only" (which throws outside a React server) with an empty module, and compiles .tsx,
// since Node can strip types but cannot turn JSX into calls.
// Load with: node --import ./scripts/ts-register.mjs <script>
import { readFile } from "node:fs/promises"
import { statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const isFile = (p) => statSync(p, { throwIfNoEntry: false })?.isFile() ?? false

function asFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (isFile(candidate)) return pathToFileURL(candidate).href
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

let typescript
export async function load(url, context, next) {
  if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, context)
  typescript ??= (await import("typescript")).default
  const file = fileURLToPath(url)
  const { outputText } = typescript.transpileModule(await readFile(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      jsx: typescript.JsxEmit.ReactJSX,
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2022,
      verbatimModuleSyntax: false,
    },
  })
  return { format: "module", source: outputText, shortCircuit: true }
}
