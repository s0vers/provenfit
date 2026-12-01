"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { moveBack } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

export function MoveBack({ jobId, changed }: { jobId: string; changed?: () => void }) {
  const router = useRouter()
  const [moving, move] = useTransition()
  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={moving}
      onClick={() =>
        move(async () => {
          await moveBack(jobId)
          if (changed) changed()
          else router.refresh()
        })
      }
    >
      {moving && <Spinner data-icon="inline-start" />}
      Move back
    </Button>
  )
}
