import type { Judgement } from "@/lib/domain"
import { cn } from "@/lib/utils"

/**
 * The fit score as a thin vertical bar that fills from the bottom to the score, with a tick at the match
 * threshold. Scores at or above the threshold fill in the signal color.
 */
export function FitGauge({
  judgement,
  threshold = 70,
  size = "default",
  className,
}: {
  judgement: Pick<Judgement, "score" | "verdict">
  threshold?: number
  size?: "default" | "lg"
  className?: string
}) {
  const passes = judgement.score >= threshold
  return (
    <div
      className={cn("flex items-center gap-2", className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={judgement.score}
      aria-label={`Fit ${judgement.score} of 100, ${judgement.verdict}`}
    >
      <div
        className={cn(
          "relative w-1 overflow-hidden rounded-full bg-muted",
          size === "lg" ? "h-12" : "h-7"
        )}
      >
        <div
          className={cn(
            "absolute inset-0 origin-bottom rounded-full transition-transform duration-700 ease-(--ease-out) starting:scale-y-[0.04]",
            passes ? "bg-signal-ink" : "bg-foreground/45"
          )}
          style={{ transform: `scaleY(${Math.max(judgement.score, 4) / 100})` }}
        />
        <div
          className="absolute inset-x-0 h-px bg-signal-ink"
          style={{ bottom: `${threshold}%` }}
        />
      </div>
      <div className="flex flex-col leading-none">
        <span
          className={cn(
            "font-mono font-semibold tabular-nums",
            size === "lg" ? "text-2xl" : "text-lg"
          )}
        >
          {judgement.score}
        </span>
        <span className="text-[0.7rem] text-muted-foreground">
          {judgement.verdict}
        </span>
      </div>
    </div>
  )
}
