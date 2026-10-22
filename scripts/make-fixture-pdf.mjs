// Renders the fictional fixture resume to PDF so verification exercises the real PDF upload path.
import { readFile, writeFile } from "node:fs/promises"
import { createElement as h } from "react"
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer"

const md = await readFile(new URL("./fixtures/sample-resume.md", import.meta.url), "utf8")
const lines = md.split("\n").filter((l) => l.trim())
const style = (line) =>
  line.startsWith("# ")
    ? { fontSize: 18, fontFamily: "Helvetica-Bold", marginBottom: 4 }
    : line.startsWith("## ")
      ? { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 10, marginBottom: 2 }
      : line.startsWith("### ")
        ? { fontSize: 10.5, fontFamily: "Helvetica-Bold", marginTop: 6 }
        : { fontSize: 10, marginTop: 1 }
const doc = h(
  Document,
  null,
  h(
    Page,
    { size: "LETTER", style: { padding: 40, fontFamily: "Helvetica" } },
    lines.map((line, i) => h(Text, { key: i, style: style(line) }, line.replace(/^#+\s/, "").replace(/^- /, "• ")))
  )
)
await writeFile(new URL("./fixtures/sample-resume.pdf", import.meta.url), await renderToBuffer(doc))
console.log("wrote scripts/fixtures/sample-resume.pdf")
