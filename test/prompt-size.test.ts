import { expect, test } from "vitest"

import { skills } from "@/lib/skills"
import { chatCall, chatTools } from "@/lib/threads/reply"
import { tools } from "@/lib/tools"

// A provider that does not cache prompts reads all of this again on every round of every turn: the user's
// gateway reported no cached tokens on any call. So what is sent before the conversation itself has a ceiling,
// and adding a tool or lengthening a description has to fit under it or take something else out.
test("what every chat round sends before the conversation itself stays small", () => {
  const instructions = chatCall("", "").system.length
  const described = [
    ...chatTools.map((name) => tools[name].description),
    ...Object.values(skills).map((skill) => skill.description),
  ]
  const longest = Math.max(...described.map((description) => description.length))
  const list = described.reduce((sum, description) => sum + description.length, 0)
  // It was 2,673 characters of instructions and 24 callables with 6,300 characters of description. Raised by
  // one callable for edit_entry, so a misfiled resume line can be moved from a chat as on Profile.
  expect(chatTools.length + Object.keys(skills).length).toBeLessThanOrEqual(23)
  expect(longest).toBeLessThanOrEqual(260)
  expect(instructions + list).toBeLessThan(6_750)
})
