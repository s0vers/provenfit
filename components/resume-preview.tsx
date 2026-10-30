import type { Application, KnowledgeBase } from "@/lib/domain"
import { renderResume } from "@/lib/pdf/documents"
import { onePageLadder } from "@/lib/pdf/fit"
import { tailoredResume, type TailoredResume } from "@/lib/resume-content"

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="border-b pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  )
}

function Bullets({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
      {items.map((b, i) => (
        <li key={i} className="text-pretty">
          {b}
        </li>
      ))}
    </ul>
  )
}

function RoleHead({
  title,
  at,
  meta,
}: {
  title: string
  at: string
  meta: string
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <p>
        <span className="font-medium">{title}</span>, {at}
      </p>
      {meta && <p className="text-xs text-muted-foreground">{meta}</p>}
    </div>
  )
}

/** The tailored resume as page text, at the width it is given. */
export function ResumeSheet({ resume }: { resume: TailoredResume }) {
  return (
    <article className="flex flex-col gap-5 text-sm leading-relaxed">
      <header className="flex flex-col gap-1">
        <h2 className="text-xl leading-tight font-semibold">{resume.name}</h2>
        <p className="text-muted-foreground">{resume.headline}</p>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {resume.contact.map((c) => (
            <span key={c}>{c}</span>
          ))}
          {resume.links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              target="_blank"
              rel="noreferrer"
              className="underline-offset-2 hover:underline"
            >
              {l.label}
            </a>
          ))}
        </p>
      </header>
      <Section title="Summary">
        <p className="text-pretty">{resume.summary}</p>
      </Section>
      {resume.skills.length > 0 && (
        <Section title="Skills">
          <p>{resume.skills.join(" · ")}</p>
        </Section>
      )}
      <Section title="Experience">
        <div className="flex flex-col gap-4">
          {resume.experience.map((role) => (
            <div key={role.key} className="flex flex-col gap-1.5">
              <RoleHead title={role.title} at={role.company} meta={role.meta} />
              <Bullets items={role.bullets} />
            </div>
          ))}
        </div>
      </Section>
      {resume.projects.length > 0 && (
        <Section title="Projects">
          <div className="flex flex-col gap-4">
            {resume.projects.map((p) => (
              <div key={p.name} className="flex flex-col gap-1.5">
                <p>
                  <span className="font-medium">{p.name}</span>
                  {p.tech && (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      {p.tech}
                    </span>
                  )}
                </p>
                {p.lead && <p className="text-pretty">{p.lead}</p>}
                <Bullets items={p.bullets} />
              </div>
            ))}
          </div>
        </Section>
      )}
      {(resume.education.length > 0 || resume.certifications.length > 0) && (
        <Section title={resume.educationTitle}>
          {resume.education.map((e, i) => (
            <RoleHead key={i} title={e.degree} at={e.school} meta={e.dates} />
          ))}
          {resume.certifications.length > 0 && (
            <p>{resume.certifications.join(" · ")}</p>
          )}
        </Section>
      )}
    </article>
  )
}

/** What the PDF prints, at the rung of the fit ladder the PDF settled on. */
export async function ResumePreview({
  kb,
  application,
}: {
  kb: KnowledgeBase
  application: Application
}) {
  const { level } = await renderResume(kb, application)
  return (
    <ResumeSheet
      resume={tailoredResume(kb, application, onePageLadder[level])}
    />
  )
}
