import { connection } from "next/server"

import { moveApplication } from "@/app/actions"
import { ProofCount, ProofStrip } from "@/components/proof"
import { Rail } from "@/components/shell/rail"
import { listApplications, type Application } from "@/lib/applications"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import { stageNames, stages } from "@/lib/applications/stages"

export const metadata = { title: "Applications · Provenfit" }

const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}
const pill =
  "flex h-7 items-center rounded-full bg-sunk px-3 text-xs font-medium outline-none focus-visible:shadow-focus"

function ApplicationCard({ application }: { application: Application }) {
  const { jobId, search, title, company, url, stage, written, proof, hasPrep, stale } = application
  const Title = url ? "a" : "div"
  return (
    <li className="rounded-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <Title
          {...(url && { href: url, target: "_blank", rel: "noreferrer" })}
          className="min-w-0 flex-1 rounded outline-none focus-visible:shadow-focus"
        >
          <h3 className="truncate text-sm font-medium">{title}</h3>
          <p className="truncate text-[13px] text-muted">{company}</p>
        </Title>
        {proof?.length ? (
          <>
            <ProofStrip proof={proof} />
            <ProofCount proof={proof} />
          </>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {written.map((kind) => (
          <a
            key={kind}
            href={pdfPath(search, jobId, kind)}
            target="_blank"
            rel="noreferrer"
            className={pill}
          >
            {documentNames[kind]}
          </a>
        ))}
        {stale && <span className="text-xs text-muted">Facts changed since it was written</span>}
        {hasPrep && <span className="text-xs text-muted">Interview prep ready</span>}
        <form action={moveApplication.bind(null, search, jobId)} className="ml-auto flex gap-2">
          <select
            name="stage"
            defaultValue={stage}
            aria-label="Stage"
            className="h-7 rounded-full bg-pane px-2.5 text-xs font-medium shadow-field outline-none focus-visible:shadow-focus"
          >
            {stages.map((one) => (
              <option key={one} value={one}>
                {stageNames[one]}
              </option>
            ))}
          </select>
          <button className={pill}>Move</button>
        </form>
      </div>
    </li>
  )
}

/** Every job the user has written for or is tracking, grouped by where it stands. */
export default async function Applications() {
  await connection()
  const applications = await listApplications()
  // The stages furthest along come first: an interview needs attention before a draft does.
  const order = [...stages].reverse().filter((stage) => stage !== "rejected")

  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="applications" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center border-b border-line px-7">
          <h1 className="text-lg font-semibold tracking-tight">Applications</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto flex max-w-160 flex-col gap-6">
            {applications.length === 0 && <p className="text-muted">No applications yet</p>}
            {[...order, "rejected" as const].map((stage) => {
              const here = applications.filter((application) => application.stage === stage)
              if (!here.length) return null
              return (
                <section key={stage}>
                  <h2 className="mb-2.5 px-0.5 text-[13px] font-medium text-muted">
                    {stageNames[stage]}
                  </h2>
                  <ul className="flex flex-col gap-2">
                    {here.map((application) => (
                      <ApplicationCard
                        key={`${application.search}:${application.jobId}`}
                        application={application}
                      />
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        </div>
      </main>
    </div>
  )
}
