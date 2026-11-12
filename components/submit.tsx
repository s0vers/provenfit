"use client"

import type { ComponentProps } from "react"
import { useFormStatus } from "react-dom"

/**
 * A form's button that dims and cannot be pressed again while its form is being saved. Saving a fact takes a
 * few seconds the first time, and without this the page gives no sign that anything happened.
 */
export function Submit({ className = "", ...props }: ComponentProps<"button">) {
  const { pending } = useFormStatus()
  return <button {...props} disabled={pending} className={`${className} disabled:opacity-50`} />
}
