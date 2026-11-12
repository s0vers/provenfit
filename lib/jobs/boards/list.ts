import { readFile } from "node:fs/promises"
import path from "node:path"

import type { System } from "./systems"

/**
 * The company boards Provenfit knows from the start, one committed file per system: data/boards/<system>.csv, a
 * `slug,name` header, then one board a line. A committed file ships with the app and shows each change as a diff.
 */
export type ListedBoard = { slug: string; name: string }

/** One CSV line's fields. A quoted field may hold commas and doubled quotes. */
function fields(line: string) {
  const out: string[] = []
  let i = 0
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = ""
      i++
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          value += '"'
          i += 2
        } else if (line[i] === '"') {
          i++
          break
        } else value += line[i++]
      }
      out.push(value)
      i = line.indexOf(",", i) + 1 || line.length + 1
    } else {
      const comma = line.indexOf(",", i)
      const end = comma === -1 ? line.length : comma
      out.push(line.slice(i, end))
      i = end + 1
    }
  }
  return out
}

export function parseBoardList(text: string): ListedBoard[] {
  return text
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const [slug = "", name = ""] = fields(line)
      return { slug: slug.trim(), name: name.trim() || slug.trim() }
    })
    .filter((board) => board.slug)
}

export async function readBoardList(system: System) {
  const file = path.join(process.cwd(), "data", "boards", `${system}.csv`)
  return parseBoardList(await readFile(file, "utf8"))
}
