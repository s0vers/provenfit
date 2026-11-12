import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "vitest"

// The rules in DESIGN.md that can be checked by reading the code. A screen that breaks one still works, which
// is why they are checked here: nothing else would notice.

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name).replaceAll("\\", "/")
    if (entry.isDirectory()) return files(path)
    return path.endsWith(".tsx") ? [path] : []
  })

const all = [...files("app"), ...files("components")]
// components/ui is shadcn's code and components/assistant-ui is assistant-ui's, both kept close to how they
// ship so they can be updated; their own dark: classes and colours are left alone.
const vendored = ["components/ui/", "components/assistant-ui/"]
const ours = all.filter((path) => !vendored.some((folder) => path.startsWith(folder)))

/** Every line in the given files that matches, as "path:line: text". */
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
