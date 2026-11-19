import { expect, test } from "vitest"

import { skills } from "@/lib/skills"
import { chatCall, chatTools } from "@/lib/threads/reply"
import { tools } from "@/lib/tools"

test("what every chat round sends before the conversation itself stays small", () => {
  const instructions = chatCall("", "").system.length
  const described = [
    ...chatTools.map((name) => tools[name].description),
    ...Object.values(skills).map((skill) => skill.description),
  ]
  const longest = Math.max(...described.map((description) => description.length))
  const list = described.reduce((sum, description) => sum + description.length, 0)
  expect(chatTools.length + Object.keys(skills).length).toBeLessThanOrEqual(23)
  expect(longest).toBeLessThanOrEqual(260)
  expect(instructions + list).toBeLessThan(6_750)
})
