"use client"

import { useRouter } from "next/navigation"
import { useTransition, type ReactNode } from "react"

import { discuss } from "@/app/actions"
import { Spinner } from "@/components/ui/spinner"

export function OpenJobChat({ jobId, children }: { jobId: string; children: ReactNode }) {
  const router = useRouter()
  const [opening, open] = useTransition()
  return (
    <button
      type="button"
      disabled={opening}
      aria-busy={opening || undefined}
      onClick={() =>
        open(async () => {
          const sent = await discuss(jobId)
          if (sent.chat) router.push(`/chat/${sent.chat}`)
        })
      }
      className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0 flex-1">{children}</span>
      {opening && <Spinner className="size-4 flex-none text-muted-foreground" />}
    </button>
  )
}
