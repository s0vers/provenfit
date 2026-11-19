import { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import { editEntry, entryNamed, moveFact, setEntryHidden } from "@/lib/knowledge/entries"
import { afterFactRetired } from "@/lib/learning/questions"

import { defineTool } from "./define"

export class NoSuchEntry extends PlainError {}

export const editEntryTool = defineTool({
  name: "edit_entry",
  description:
    "Change a role, project, skill group or qualification of the user's resume, named as they name it: its title, organisation, place, dates or link, hide or show it, or move one of its facts, given in its words, to another or to none.",
  input: z.object({
    entry: z.string().min(1),
    title: z.string().optional(),
    organisation: z.string().optional(),
    place: z.string().optional(),
    starts: z.string().optional(),
    ends: z.string().optional(),
    link: z.string().optional(),
    hidden: z.boolean().optional(),
    move: z.object({ fact: z.string().min(1), to: z.string().nullable() }).optional(),
  }),
  output: z.object({ entry: z.string(), changed: z.array(z.string()) }),
  run: async ({ entry: name, hidden, move, ...header }) => {
    const entry = await entryNamed(name)
    if (!entry) throw new NoSuchEntry(`Your resume has nothing called ${name}.`)
    const changed = Object.keys(header).filter(
      (field) => header[field as keyof typeof header] !== undefined,
    )
    if (changed.length) await editEntry(entry.id, header)
    if (hidden !== undefined) {
      await setEntryHidden(entry.id, hidden)
      changed.push(hidden ? "hidden" : "shown")
    }
    if (move) {
      const fact = entry.facts.find((one) => one.text.trim() === move.fact.trim())
      if (!fact) throw new NoSuchEntry(`${name} has no fact that says that.`)
      const to = move.to === null ? null : await entryNamed(move.to)
      if (move.to !== null && !to)
        throw new NoSuchEntry(`Your resume has nothing called ${move.to}.`)
      await moveFact(fact.id, to?.id ?? null)
      // What cited the fact rested on where it was filed, so it is written again.
      await afterFactRetired(fact.id)
      changed.push("moved")
    }
    return { entry: name, changed }
  },
})
