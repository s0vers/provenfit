"use client"

import type { ComponentProps, ReactNode } from "react"
import { useFormStatus } from "react-dom"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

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
