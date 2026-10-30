"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import type { Application } from "@/lib/domain"

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * Plain text for forms and plain-text email, and HTML with real paragraphs, so a paste into Gmail or Docs keeps
 * the spacing. The sign-off and the name sit on separate lines with no gap, as on the PDF.
 */
async function copyLetter(
  letter: Application["docs"]["coverLetter"],
  name: string
) {
  const blocks = [
    letter.greeting,
    ...letter.paragraphs.map((p) => p.text),
    `${letter.closing}\n${name}`,
  ]
  const text = blocks.join("\n\n")
  const html = blocks
    .map((b) => `<p>${escapeHtml(b).replace(/\n/g, "<br>")}</p>`)
    .join("")
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ])
  } catch {
    await navigator.clipboard.writeText(text)
  }
}

/** Copies the letter with its sign-off and your name, ready to paste. */
export function CopyLetterButton({
  letter,
  name,
}: {
  letter: Application["docs"]["coverLetter"]
  name: string
}) {
  const [copied, setCopied] = useState(false)

  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          await copyLetter(letter, name)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch (error) {
          toast.add({
            title: "Could not copy the letter",
            description: (error as Error).message,
            type: "error",
          })
        }
      }}
    >
      {copied ? (
        <CheckIcon data-icon="inline-start" />
      ) : (
        <CopyIcon data-icon="inline-start" />
      )}
      {copied ? "Copied" : "Copy"}
    </Button>
  )
}
