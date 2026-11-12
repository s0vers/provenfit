import { type JobPosting, sourceInfo, sourceLink } from "@/lib/domain"

/**
 * A posting's source, linked to its site, for a board that asks for that on every posting shown. Adzuna's terms set
 * the label at 116 by 23 pixels or more. It sits above a row's stretched link, so it stays clickable.
 */
export function SourceCredit({
  job,
}: {
  job: Pick<JobPosting, "source" | "url">
}) {
  const { label, creditEach } = sourceInfo[job.source]
  if (!creditEach) return null
  return (
    <a
      href={sourceLink(job)}
      target="_blank"
      rel="noreferrer"
      className="relative z-1 inline-flex h-[23px] min-w-[116px] shrink-0 items-center justify-center rounded-md border px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
    >
      {label}
    </a>
  )
}
