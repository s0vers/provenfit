// Prints a recorded prompt as the model sees it: each message, then the schema the answer must match.
import { readFileSync } from "node:fs"

const recorded = JSON.parse(readFileSync(process.argv[2], "utf8"))
for (const message of recorded.prompt) {
  console.log(`=== ${message.role}`)
  console.log(
    typeof message.content === "string"
      ? message.content
      : message.content.map((part) => part.text).join("\n"),
  )
}
console.log("=== SCHEMA the answer must match")
console.log(JSON.stringify(recorded.schema))
