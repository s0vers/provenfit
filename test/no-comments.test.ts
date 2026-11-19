import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { basename, extname } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { isDirective } from "../lint/no-comments.mjs"

type Found = { line: number; text: string }

const scriptKinds: Record<string, ts.ScriptKind> = {
  ".ts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
}

const vendored = ["components/ui/", "components/assistant-ui/"]
const notOurs = new Set(["next-env.d.ts", ".capture.mjs", ".measure.mjs"])

const lineAt = (source: string, offset: number) => source.slice(0, offset).split("\n").length

function triviaComments(
  source: string,
  from: number,
  to: number,
): { start: number; text: string }[] {
  const found: { start: number; text: string }[] = []
  let at = from
  while (at < to) {
    if (source.startsWith("//", at)) {
      const end = source.indexOf("\n", at)
      const stop = end === -1 || end > to ? to : end
      found.push({ start: at, text: source.slice(at + 2, stop) })
      at = stop
    } else if (source.startsWith("/*", at)) {
      const stop = source.indexOf("*/", at + 2) + 2
      found.push({ start: at, text: source.slice(at + 2, stop - 2) })
      at = stop
    } else at++
  }
  return found
}

function scriptComments(source: string, kind: ts.ScriptKind): Found[] {
  const file = ts.createSourceFile("file", source, ts.ScriptTarget.Latest, false, kind)
  const shebang = source.startsWith("#!") ? source.indexOf("\n") : 0
  const found = new Map<number, Found>()
  const visit = (node: ts.Node) => {
    const children = node.getChildren(file)
    if (children.length > 0) return children.forEach(visit)
    if (node.kind === ts.SyntaxKind.JsxText) return
    const from = Math.max(node.getFullStart(), shebang)
    for (const comment of triviaComments(source, from, node.getStart(file))) {
      if (isDirective(comment.text)) continue
      found.set(comment.start, { line: lineAt(source, comment.start), text: comment.text.trim() })
    }
  }
  visit(file)
  return [...found.values()].sort((a, b) => a.line - b.line)
}

function cssComments(source: string): Found[] {
  const found: Found[] = []
  let at = 0
  while (at < source.length) {
    const char = source[at]
    if (char === '"' || char === "'") {
      at++
      while (at < source.length && source[at] !== char && source[at] !== "\n")
        at += source[at] === "\\" ? 2 : 1
      at++
    } else if (source.startsWith("/*", at)) {
      const stop = source.indexOf("*/", at + 2)
      found.push({ line: lineAt(source, at), text: source.slice(at + 2, stop).trim() })
      at = stop + 2
    } else at++
  }
  return found
}

function sqlComments(source: string): Found[] {
  const found: Found[] = []
  let at = 0
  while (at < source.length) {
    const char = source[at]
    const dollarTag = char === "$" ? /^\$[A-Za-z_]*\$/.exec(source.slice(at))?.[0] : undefined
    if (dollarTag) {
      at = source.indexOf(dollarTag, at + dollarTag.length) + dollarTag.length
    } else if (char === "'" || char === '"') {
      at = source.indexOf(char, at + 1) + 1
      while (source[at] === char) at = source.indexOf(char, at + 1) + 1
    } else if (source.startsWith("--", at)) {
      const end = source.indexOf("\n", at)
      const stop = end === -1 ? source.length : end
      found.push({ line: lineAt(source, at), text: source.slice(at + 2, stop).trim() })
      at = stop
    } else if (source.startsWith("/*", at)) {
      const stop = source.indexOf("*/", at + 2)
      found.push({ line: lineAt(source, at), text: source.slice(at + 2, stop).trim() })
      at = stop + 2
    } else at++
  }
  return found
}

const dockerParserDirective = /^#\s*(syntax|escape|check)=/

function hashComments(source: string, dockerfile = false): Found[] {
  const found: Found[] = []
  source.split("\n").forEach((line, index) => {
    let quote: string | undefined
    for (let at = 0; at < line.length; at++) {
      const char = line[at]
      if (quote) {
        if (char === "\\" && quote === '"') at++
        else if (char === quote) quote = undefined
      } else if (char === '"' || char === "'") quote = char
      else if (char === "#" && (at === 0 || /\s/.test(line[at - 1]))) {
        const comment = line.slice(at)
        if (!(dockerfile && dockerParserDirective.test(comment))) {
          found.push({ line: index + 1, text: comment.slice(1).trim() })
        }
        break
      }
    }
  })
  return found
}

function commentsIn(path: string, source: string): Found[] | undefined {
  const kind = scriptKinds[extname(path)]
  if (kind !== undefined) return scriptComments(source, kind)
  if (path.endsWith(".css")) return cssComments(source)
  if (path.endsWith(".sql")) return sqlComments(source)
  if (basename(path) === "Dockerfile") return hashComments(source, true)
  if (/(^|\/)(docker-)?compose\.ya?ml$/.test(path) || /^\.github\/workflows\/.+\.ya?ml$/.test(path))
    return hashComments(source)
  return undefined
}

const tracked = execFileSync("git", ["ls-files"], {
  cwd: import.meta.dirname + "/..",
  encoding: "utf8",
})
  .split("\n")
  .filter((path) => path && !vendored.some((folder) => path.startsWith(folder)))
  .filter((path) => !notOurs.has(basename(path)))

describe("no comments in code", () => {
  it("finds comments outside strings and keeps directives", () => {
    const script = [
      "#!/usr/bin/env node",
      '"use client"',
      'const url = "http://example.com/*x*/" // trailing',
      "const pattern = /\\/\\/ not one/",
      "const text = `// ${url /* inside */} //`",
      "// @ts-expect-error a directive",
      "/** jsdoc */",
      "export const a = <p>// jsx text{/* jsx */}</p>",
    ].join("\n")
    expect(scriptComments(script, ts.ScriptKind.TSX).map((c) => c.line)).toEqual([3, 5, 7, 8])
    expect(cssComments('a { content: "/* no */"; } /* yes */').map((c) => c.text)).toEqual(["yes"])
    expect(sqlComments("select '--no', $$ -- no $$; -- yes").map((c) => c.text)).toEqual(["yes"])
    expect(hashComments('run: echo "# no" a#b # yes').map((c) => c.text)).toEqual(["yes"])
    expect(hashComments("# syntax=docker/dockerfile:1\n# no", true).map((c) => c.line)).toEqual([2])
  })

  it("has none in any tracked source file", () => {
    const flagged: string[] = []
    for (const path of tracked) {
      if (!existsSync(path)) continue
      const comments = commentsIn(path, readFileSync(path, "utf8"))
      for (const comment of comments ?? []) flagged.push(`${path}:${comment.line} ${comment.text}`)
    }
    expect(flagged, `\n${flagged.join("\n")}\n`).toHaveLength(0)
  })
})
