"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { keepListed, moveBack } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

export function MoveBack({
  jobId,
  changed,
  elsewhere,
}: {
  jobId: string
  changed?: () => void
  elsewhere?: boolean
}) {
  const router = useRouter()
  const [moving, move] = useTransition()
  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={moving}
      onClick={() =>
        move(async () => {
          await (elsewhere ? keepListed(jobId) : moveBack(jobId))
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
