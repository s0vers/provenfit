"use client"

import { useContext } from "react"

import { connectOffered, declineOffered } from "@/app/actions"
import { SendContext } from "@/components/conversation/send"
import { Button } from "@/components/ui/button"
import type { ConnectModelResult } from "@/lib/skills/results"

export function ConnectModelCard({ result }: { result: ConnectModelResult }) {
  const chat = useContext(SendContext)
  const { host, offer, state } = result
  if (state === "tried")
    return <p className="my-1.5 text-[13px] text-muted-foreground">Tried {host} with this key.</p>
  if (state === "declined")
    return (
      <p className="my-1.5 text-[13px] text-muted-foreground">
        Not connected. Nothing was sent to {host}.
      </p>
    )
  return (
    <section className="my-2.5 rounded-card px-4 py-3.5 shadow-card" aria-label="Connect a model">
      <h4 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <span className="size-1.5 rounded-full bg-open" aria-hidden="true" />
        Needs you
      </h4>
      <p className="text-sm font-medium">Connect to {host} with this key?</p>
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        Nothing is sent to {host} until you press Connect.
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          disabled={!chat}
          onClick={() => chat?.act((id) => connectOffered(id!, offer))}
        >
          Connect
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!chat}
          onClick={() => chat?.act((id) => declineOffered(id!, offer))}
        >
          No
        </Button>
      </div>
    </section>
  )
}
