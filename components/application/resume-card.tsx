import { ExternalLinkIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { Application } from "@/lib/domain"

/** The tailored resume as the page shows it, with a link to the PDF of the saved version. */
export function ResumeCard({
  application,
  children,
}: {
  application: Application
  /** The tailored resume as page text, rendered on the server. */
  children: React.ReactNode
}) {
  // Built from saved state, so a reload never lands on the link a pre-edit draft was served under.
  const version = `${application.resumeVersions?.length ?? 0}-${application.resumeVersions?.at(-1)?.editedAt ?? ""}`

  return (
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader>
        <CardTitle>Tailored resume</CardTitle>
        <CardAction>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={
              <a
                href={`/api/applications/${application.id}/resume.pdf?v=${version}`}
                target="_blank"
                rel="noreferrer"
              />
            }
          >
            <ExternalLinkIcon data-icon="inline-start" />
            Open PDF
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
