"use client"

import type { ComponentProps, ReactNode } from "react"
import { useFormStatus } from "react-dom"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

/**
 * A form's button that shows a spinner and cannot be pressed again while its form is being saved. Some saves
 * take seconds, and without this the page gives no sign that anything happened. `pending` overrides the form's
 * own state for a form that tracks it another way.
 */
export function Submit({
  children,
  pending,
  ...props
}: ComponentProps<typeof Button> & { pending?: boolean; children: ReactNode }) {
  const status = useFormStatus()
  const busy = pending ?? status.pending
  return (
    <Button type="submit" {...props} disabled={busy || props.disabled}>
      {busy && <Spinner data-icon="inline-start" />}
      {children}
    </Button>
  )
}
