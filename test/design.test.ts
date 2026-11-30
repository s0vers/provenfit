import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name).replaceAll("\\", "/")
    if (entry.isDirectory()) return files(path)
    return path.endsWith(".tsx") ? [path] : []
  })

const all = [...files("app"), ...files("components")]
const vendored = ["components/ui/", "components/assistant-ui/"]
const ours = all.filter((path) => !vendored.some((folder) => path.startsWith(folder)))

const offences = (paths: string[], pattern: RegExp) =>
  paths.flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        pattern.test(line) ? [`${path}:${index + 1}: ${line.trim().slice(0, 100)}`] : [],
      ),
  )

const palette =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose"

test("colours come from the tokens, never from a hex value or a palette class", () => {
  expect(
    offences(ours, /(?:bg|text|border|ring|fill|stroke|from|to|via)-\[#[0-9a-fA-F]{3,8}\]/),
  ).toEqual([])
  expect(
    offences(
      ours,
      new RegExp(
        `\\b(?:bg|text|border|ring|fill|stroke|outline|decoration|accent)-(?:${palette})-\\d{2,3}\\b`,
      ),
    ),
  ).toEqual([])
  expect(offences(ours, /\b(?:bg|text|border|ring)-(?:white|black)\b/)).toEqual([])
})

test("dark mode flips the tokens, so no component of ours carries a dark: class", () => {
  expect(offences(ours, /\bdark:[a-z[]/)).toEqual([])
})

test("a transition names what moves", () => {
  expect(offences(all, /\btransition-all\b/)).toEqual([])
})

test("gaps come from flex and gap, not from margins between siblings", () => {
  expect(offences(ours, /\bspace-[xy]-/)).toEqual([])
})

test("the rail's icons and the logo are drawn in components/icons.tsx, not taken from lucide", () => {
  expect(readFileSync("components/shell/rail.tsx", "utf8")).not.toMatch(/from "lucide-react"/)
})

test("every card is shown in the reply on its own, never folded into the tool calls", async () => {
  const { skillResult } = await import("@/lib/skills/results")
  const { skillSteps } = await import("@/components/conversation/steps")
  const kinds = skillResult.options.flatMap(({ shape: { kind } }): string[] =>
    "options" in kind ? kind.options : [...kind.values],
  )
  expect(kinds.filter((kind) => !(kind in skillSteps))).toEqual([])
})
