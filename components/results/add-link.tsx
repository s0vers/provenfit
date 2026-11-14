"use client"

import { useState, useTransition } from "react"

import { addLink } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

/**
 * Offers to keep an address a card found as one of the user's links. It saves at once and sends no message,
 * since what was clicked needs no model. A link that is a row already is left as it is, and both say "Added".
 */
function AddLinkButton({ url }: { url: string }) {
  const [added, setAdded] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [adding, startAdding] = useTransition()
  if (added) return <span className="text-[13px] text-muted-foreground">Added {url}</span>
  // An address taken from a page may not be one a link can be, such as one with a port.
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

/** One Add button for each address a card offers. */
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
