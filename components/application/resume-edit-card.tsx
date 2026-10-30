"use client"

import { useState, useSyncExternalStore } from "react"
import { SparklesIcon, Undo2Icon } from "lucide-react"

import { ResumeHistory } from "@/components/application/resume-history"
import type { Revise } from "@/components/application/use-application-task"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { Application } from "@/lib/domain"

const RESUME_SUGGESTIONS = [
  "Lead with what this posting asks for most",
  "Tighten the summary to two sentences",
  "Open the summary with my most relevant experience",
  "Make the bullets more concrete with my numbers",
]

const noSubscription = () => () => {}

function readDraft(key: string) {
  try {
    return localStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

function writeDraft(key: string, text: string) {
  try {
    if (text) localStorage.setItem(key, text)
    else localStorage.removeItem(key)
  } catch {}
}

/** Where you ask AI to revise the resume, and undo its last edit. */
export function ResumeEditCard({
  application,
  revise,
  busy,
  revising,
}: {
  application: Application
  revise: Revise
  busy: boolean
  revising: boolean
}) {
  const draftKey = `provenfit:resume-instruction:${application.id}`
  // A reload must not cost an instruction you have typed but not sent. The server renders no draft and the
  // browser then reads it, so the box and its button agree after hydration.
  const saved = useSyncExternalStore(
    noSubscription,
    () => readDraft(draftKey),
    () => ""
  )
  const [typed, setTyped] = useState<string | null>(null)
  const instruction = typed ?? saved
  const versions = application.resumeVersions ?? []
  const last = versions.at(-1)

  function setInstruction(next: string) {
    setTyped(next)
    writeDraft(draftKey, next)
  }

  async function send(method: "POST" | "DELETE") {
    if (method === "DELETE") return void (await revise(null))
    // Cleared before the request, so an edit that finishes after you leave is not offered again on return.
    writeDraft(draftKey, "")
    if (await revise(instruction)) setInstruction("")
    else writeDraft(draftKey, instruction)
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-muted-foreground" />
          Ask AI to change it
        </CardTitle>
        {last && (
          <CardAction>
            <Button
              size="xs"
              variant="outline"
              onClick={() => send("DELETE")}
              disabled={busy}
              title={`Undo “${last.instruction}”`}
            >
              <Undo2Icon data-icon="inline-start" />
              Undo
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ResumeHistory versions={versions} />
        <Textarea
          aria-label="What to change"
          rows={3}
          placeholder="Emphasize accessibility"
          value={instruction}
          disabled={busy}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault()
              if (instruction.trim().length >= 3) void send("POST")
            }
          }}
        />
        <div className="flex flex-wrap gap-1.5">
          {RESUME_SUGGESTIONS.map((s) => (
            <Button
              key={s}
              size="xs"
              variant="secondary"
              className="h-auto max-w-full py-1 text-left whitespace-normal"
              disabled={busy}
              onClick={() => setInstruction(s)}
            >
              {s}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Kbd className="hidden md:inline-flex">Ctrl ↵</Kbd>
          <Button
            size="sm"
            variant="signal"
            onClick={() => send("POST")}
            disabled={busy || instruction.trim().length < 3}
          >
            {revising && <Spinner data-icon="inline-start" />}
            Revise resume
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
