"use client"

import { useRef, useState } from "react"
import { FileCheck2Icon, FileUpIcon } from "lucide-react"

import { cn } from "@/lib/utils"

const sizeLabel = (bytes: number) =>
  bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`

export type FileDropKind = {
  accept: string
  extensions: RegExp
  maxBytes: number
  prompt: string
  hint: string
}

export const resumeFiles: FileDropKind = {
  accept: ".pdf,.md,.txt,application/pdf,text/markdown,text/plain",
  extensions: /\.(pdf|md|txt)$/i,
  maxBytes: 8 * 1024 * 1024,
  prompt: "Drop a resume, or click to browse",
  hint: "PDF, Markdown, or plain text, up to 8 MB",
}

export const documentFiles: FileDropKind = {
  accept:
    ".pdf,.md,.txt,.json,application/pdf,text/markdown,text/plain,application/json",
  extensions: /\.(pdf|md|txt|json)$/i,
  maxBytes: 4 * 1024 * 1024,
  prompt: "Drop notes or an export, or click to browse",
  hint: "PDF, Markdown, JSON, or plain text, up to 4 MB",
}

export const postingFiles: FileDropKind = {
  accept: ".pdf,.md,.txt,application/pdf,text/markdown,text/plain",
  extensions: /\.(pdf|md|txt)$/i,
  maxBytes: 4 * 1024 * 1024,
  prompt: "Drop a saved posting, or click to browse",
  hint: "PDF, Markdown, or plain text, up to 4 MB",
}

/** A real drop target: drop a file anywhere on it, or click to browse. */
export function FileDrop({
  id,
  kind,
  file,
  onFile,
  disabled,
}: {
  id: string
  kind: FileDropKind
  file: File | null
  onFile: (file: File | null) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function accept(next: File | undefined) {
    if (!next) return
    if (!kind.extensions.test(next.name) || next.size > kind.maxBytes)
      return setError(`That file will not work. Use ${kind.hint}.`)
    setError(null)
    onFile(next)
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (!disabled) accept(e.dataTransfer.files[0])
        }}
        className={cn(
          "group/drop flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed p-4 transition-[background-color,border-color] duration-150 ease-(--ease-out) has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
          over
            ? "border-signal-ink bg-accent"
            : "border-input [@media(hover:hover)]:hover:border-signal-ink/60 [@media(hover:hover)]:hover:bg-muted/50",
          file && "border-solid border-signal-ink/50 bg-accent/40",
          disabled && "pointer-events-none opacity-60"
        )}
      >
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-lg",
            file
              ? "bg-signal text-signal-foreground"
              : "bg-muted text-muted-foreground"
          )}
        >
          {file ? (
            <FileCheck2Icon className="size-5" />
          ) : (
            <FileUpIcon className="size-5" />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-medium">
            {file ? file.name : kind.prompt}
          </span>
          <span className="text-sm text-muted-foreground">
            {file ? sizeLabel(file.size) : kind.hint}
          </span>
        </span>
        <input
          ref={input}
          id={id}
          type="file"
          accept={kind.accept}
          className="sr-only"
          disabled={disabled}
          onChange={(e) => accept(e.target.files?.[0])}
        />
      </label>
      {file && !disabled && (
        <button
          type="button"
          className="self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() => {
            onFile(null)
            if (input.current) input.current.value = ""
          }}
        >
          Choose a different file
        </button>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
