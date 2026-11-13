"use client"

import { useState, useTransition } from "react"

import { startGithub } from "@/app/actions"
import { ResultCard } from "@/components/results"
import { Button } from "@/components/ui/button"
import type { SkillResult } from "@/lib/skills/results"

/** Starts a sign-in to GitHub from the Settings page and shows it through the card the conversation uses. */
export function GithubConnect() {
  const [started, setStarted] = useState<SkillResult | { error: string }>()
  const [starting, start] = useTransition()
  if (started && "kind" in started) return <ResultCard result={started} />
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="sm"
        disabled={starting}
        onClick={() => start(async () => setStarted(await startGithub()))}
      >
        Connect GitHub
      </Button>
      {started && (
        <p role="alert" className="text-sm text-destructive">
          {started.error}
        </p>
      )}
    </div>
  )
}
