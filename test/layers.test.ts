import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

const aboveDomain = ["app", "components", "hooks", "lib/skills", "lib/tools"]

test("nothing above the domain modules runs a query of its own", () => {
  const files = execFileSync("git", ["ls-files", ...aboveDomain], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.tsx?$/.test(file))
  const querying = files.filter((file) =>
    /import\s*\{[^}]*\bquery\b[^}]*\}\s*from\s*"@\/lib\/db\/client"/.test(
      readFileSync(file, "utf8"),
    ),
  )
  expect(querying).toEqual([])
})
