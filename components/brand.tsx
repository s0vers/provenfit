import { cn } from "@/lib/utils"

export const productName = "Provenfit"

/**
 * A check built from two pieces: the short arm ends in a tenon seated in the long arm. The same paths
 * draw the favicons in scripts/make-icons.mjs, so change them there too.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cn("size-5", className)}
    >
      <path
        d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
        fill="var(--signal-ink)"
      />
      <path
        d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
        fill="currentColor"
      />
    </svg>
  )
}
