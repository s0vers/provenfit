"use client"

import { useState } from "react"

const labels = { copied: "Copied", failed: "Copy blocked" }

export function CopyButton({
  text,
  href,
  label = "Copy",
  className = "text-code-ink/70 hover:text-code-ink font-mono text-xs",
}: {
  label?: string
  className?: string
} & ({ text: string; href?: never } | { href: string; text?: never })) {
  const [state, setState] = useState<keyof typeof labels | "idle">("idle")

  function write() {
    if (text !== undefined) return navigator.clipboard.writeText(text)
    const blob = fetch(href!)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
      .then((body) => new Blob([body], { type: "text/plain" }))
    return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
  }

  async function copy() {
    const next = await write().then(
      () => "copied" as const,
      () => "failed" as const,
    )
    setState(next)
    setTimeout(() => setState("idle"), 1500)
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`min-h-11 min-w-16 cursor-pointer rounded-full px-3 transition-colors duration-150 active:scale-[0.97] ${className}`}
    >
      <span aria-live="polite">{state === "idle" ? label : labels[state]}</span>
    </button>
  )
}
