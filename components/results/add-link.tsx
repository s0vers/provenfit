"use client"

import { useState, useTransition } from "react"

import { addLink } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

function AddLinkButton({ url }: { url: string }) {
  const [added, setAdded] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [adding, startAdding] = useTransition()
  if (added) return <span className="text-[13px] text-muted-foreground">Added {url}</span>
  if (refused)
    return (
      <span role="alert" className="text-[13px] text-destructive">
        {url}: {refused}
      </span>
    )
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={adding}
      onClick={() =>
        startAdding(async () => {
          const form = new FormData()
          form.set("url", url)
          const done = await addLink({}, form)
          if (done.saved) setAdded(true)
          else setRefused(done.errors?.url?.[0] ?? done.error ?? "It could not be added.")
        })
      }
    >
      {adding && <Spinner data-icon="inline-start" />}
      Add {url} to links
    </Button>
  )
}

export function AddLinks({ links }: { links: string[] }) {
  if (!links.length) return null
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border py-2.5">
      {links.map((url) => (
        <AddLinkButton key={url} url={url} />
      ))}
    </div>
  )
}
