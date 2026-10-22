"use client"

import { useState } from "react"

const labels = { idle: "Copy", copied: "Copied", failed: "Copy blocked" }

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof labels>("idle")

  async function copy() {
    // The browser can refuse clipboard access, for example in an embedded frame or over plain http.
    const next = await navigator.clipboard.writeText(text).then(
      () => "copied" as const,
      () => "failed" as const
    )
    setState(next)
    setTimeout(() => setState("idle"), 1500)
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="text-code-ink/70 hover:text-code-ink min-h-11 min-w-16 cursor-pointer rounded px-3 font-mono text-xs transition-colors duration-150 active:translate-y-px"
    >
      <span aria-live="polite">{labels[state]}</span>
    </button>
  )
}
