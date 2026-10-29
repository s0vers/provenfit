import { TriangleAlertIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { WarningCode } from "@/lib/domain"

const LABELS: Record<WarningCode, string> = {
  "claims-unchecked": "Not claim-checked",
  "ats-missing": "No ATS score",
  "requirements-missing": "Reviewed without the requirement list",
  "score-missing": "Not scored",
}

/** One chip per warning, each code once, the error message on hover. A code with a retry gets its button. */
export function WarningChips({
  warnings,
  retry = {},
  busy = false,
}: {
  warnings: { code: string; message: string }[]
  retry?: Partial<Record<WarningCode, () => void>>
  busy?: boolean
}) {
  const shown = new Map(
    warnings
      .filter((w): w is { code: WarningCode; message: string } =>
        Object.hasOwn(LABELS, w.code)
      )
      .map((w) => [w.code, w.message])
  )
  if (!shown.size) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {[...shown].map(([code, message]) => (
        <li key={code} className="flex items-center gap-1">
          <Badge variant="outline" title={message}>
            <TriangleAlertIcon data-icon="inline-start" />
            {LABELS[code]}
          </Badge>
          {retry[code] && (
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={retry[code]}
            >
              Retry
            </Button>
          )}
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
