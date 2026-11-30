"use client"

import { useState, useTransition } from "react"

import { notProof } from "@/app/actions"
import { Button } from "@/components/ui/button"

export function NotProof({
  jobId,
  requirement,
  factId,
}: {
  jobId: string
  requirement: string
  factId: string
}) {
  const [marked, setMarked] = useState(false)
  const [saving, save] = useTransition()
  if (marked)
    return <span className="text-xs whitespace-nowrap text-muted-foreground">Not proof</span>
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={saving}
      aria-label={`This does not prove ${requirement}`}
      onClick={() => save(async () => setMarked(await notProof(jobId, requirement, factId)))}
    >
      Not proof
    </Button>
  )
}
