"use client"

import { useState } from "react"
import { TriangleAlertIcon } from "lucide-react"

import { badgeVariants } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import type { WarningCode } from "@/lib/domain"
import { cn } from "@/lib/utils"

const LABELS: Record<WarningCode, string> = {
  "claims-unchecked": "Not claim-checked",
  "ats-missing": "No ATS score",
  "requirements-missing": "Reviewed without the requirement list",
  "score-missing": "Not scored",
}

/** One failure: any code unique in its list, the chip's text when the code has no label of its own, and its Retry. */
export type WarningItem = {
  code: string
  label?: string
  message: string
  onRetry?: () => void
}

export type WarningRetry = Partial<Record<WarningCode, () => void>>

/**
 * The chips a list shows: one per code, the last message for a repeated code. The text is the item's label, else
 * the known code's, else the code. The item's own Retry wins over the list's Retry for its code.
 */
export function warningChipItems(
  warnings: WarningItem[],
  retry: WarningRetry = {}
) {
  const byCode = new Map<string, WarningItem & { label: string }>()
  for (const w of warnings) {
    byCode.set(w.code, {
      code: w.code,
      label:
        w.label ??
        (Object.hasOwn(LABELS, w.code)
          ? LABELS[w.code as WarningCode]
          : w.code),
      message: w.message,
      onRetry: w.onRetry ?? retry[w.code as WarningCode],
    })
  }
  return [...byCode.values()]
}

/** A failure as a chip; tap, click or Enter opens its message, with Retry when there is one. */
export function WarningChip({
  label,
  message,
  onRetry,
  busy = false,
}: {
  label: string
  message: string
  onRetry?: () => void
  busy?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          badgeVariants({ variant: "outline" }),
          // The chip stays small; on touch its hit area grows to 44px tall.
          "relative cursor-pointer overflow-visible outline-none hover:bg-muted aria-expanded:bg-muted pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3"
        )}
      >
        <TriangleAlertIcon
          data-icon="inline-start"
          className="text-destructive"
        />
        {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-80">
        <p className="text-sm break-words">{message || label}</p>
        {onRetry && (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            disabled={busy}
            onClick={() => {
              setOpen(false)
              onRetry()
            }}
          >
            Retry
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** One chip per warning, each code once. A code with a retry gets Retry in its popover. */
export function WarningChips({
  warnings,
  retry,
  busy = false,
}: {
  warnings: WarningItem[]
  retry?: WarningRetry
  busy?: boolean
}) {
  const items = warningChipItems(warnings, retry)
  if (!items.length) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item.code} className="flex">
          <WarningChip
            label={item.label}
            message={item.message}
            onRetry={item.onRetry}
            busy={busy}
          />
        </li>
      ))}
    </ul>
  )
}

/** A stored warnings record as the chips take it. */
export const warningList = (warnings: Partial<Record<string, string>> = {}) =>
  Object.entries(warnings).map(([code, message]) => ({
    code,
    message: message ?? "",
  }))
