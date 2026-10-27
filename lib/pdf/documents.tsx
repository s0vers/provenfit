import {
  Document,
  Font,
  Link,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer"

import type { Application, KnowledgeBase, Profile } from "@/lib/domain"
import { projectParts } from "@/lib/format"
import { linkHref } from "@/lib/links"
import { isConfidentialProject, resumeRole } from "@/lib/passages"
import {
  clip,
  fullFit,
  onePageLadder,
  renderFitted,
  type Fit,
} from "@/lib/pdf/fit"

// A resume breaks lines between words; hyphenating "back-end" or "owner-ship" reads as a typo.
Font.registerHyphenationCallback((word) => [word])

const ink = "#18181b"
const muted = "#52525b"
const rule = "#d4d4d8"

const s = StyleSheet.create({
  page: {
    paddingVertical: 36,
    paddingHorizontal: 48,
    fontFamily: "Helvetica",
    fontSize: 10,
    color: ink,
    lineHeight: 1.45,
  },
  name: {
    fontSize: 20,
    fontFamily: "Helvetica-Bold",
    letterSpacing: -0.3,
    lineHeight: 1.15,
  },
  headline: { fontSize: 11, color: muted, marginTop: 3 },
  contact: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 8,
    rowGap: 2,
    marginTop: 6,
    fontSize: 8.5,
    color: muted,
  },
  link: { color: muted, textDecoration: "none" },
  section: { marginTop: 14 },
  sectionTitle: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    // No letter spacing: PDF text extraction then reads "S K I L L S", and an ATS may miss the section.
    textTransform: "uppercase",
    color: muted,
    paddingBottom: 3,
    borderBottomWidth: 0.75,
    borderBottomColor: rule,
    marginBottom: 6,
  },
  roleHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
  },
  roleTitle: { fontFamily: "Helvetica-Bold" },
  roleMeta: { color: muted, fontSize: 9 },
  bullet: { flexDirection: "row", marginTop: 2, paddingRight: 8 },
  dot: { width: 10 },
  bulletText: { flex: 1 },
  skills: { flexDirection: "row", flexWrap: "wrap" },
  letterDate: { marginTop: 22, color: muted },
  letterTo: { marginTop: 14 },
  paragraph: { marginTop: 10, textAlign: "justify" },
})

function Header({ profile, headline }: { profile: Profile; headline: string }) {
  const contact = [profile.email, profile.phone, profile.location].filter(
    Boolean
  )
  return (
    <View>
      <Text style={s.name}>{profile.name}</Text>
      <Text style={s.headline}>{headline}</Text>
      <View style={s.contact}>
        {contact.map((c) => (
          <Text key={c}>{c}</Text>
        ))}
        {profile.links.flatMap((l) => {
          const href = linkHref(l.url)
          return href
            ? [
                <Link key={l.url} src={href} style={s.link}>
                  {l.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </Link>,
              ]
            : []
        })}
      </View>
    </View>
  )
}

function Section({
  title,
  children,
  keep = false,
  gap,
}: {
  title: string
  children: React.ReactNode
  keep?: boolean
  gap?: number
}) {
  return (
    <View
      style={gap === undefined ? s.section : { marginTop: gap }}
      wrap={!keep}
    >
      <Text style={s.sectionTitle} minPresenceAhead={24}>
        {title}
      </Text>
      {children}
    </View>
  )
}

function ProjectBody({
  project,
  fit,
}: {
  project: Profile["projects"][number]
  fit: Fit
}) {
  const { lead, bullets } = projectParts(project)
  return (
    <>
      {lead && <Text>{clip(lead, fit.projectChars)}</Text>}
      {bullets.slice(0, fit.projectBullets).map((b, i) => (
        <Bullet key={i}>{b}</Bullet>
      ))}
    </>
  )
}

function Bullet({ children }: { children: string }) {
  return (
    <View style={s.bullet} wrap={false}>
      <Text style={s.dot}>•</Text>
      <Text style={s.bulletText}>{children}</Text>
    </View>
  )
}

export function ResumeDocument({
  kb,
  application,
  fit = onePageLadder[0],
}: {
  kb: KnowledgeBase
  application: Application
  fit?: Fit
}) {
  const { profile } = kb
  const { resume } = application.docs
  // Also applied here, so a resume written before confidential projects were left out never prints one.
  const confidential = isConfidentialProject(kb)
  const projects = resume.projectNames
    .filter((name) => !confidential(name))
    .map((name) => profile.projects.find((p) => p.name === name))
    .filter((p) => p !== undefined)
    .slice(0, fit.projects)
  return (
    <Document
      title={`${profile.name} resume for ${application.job.company}`}
      author={profile.name}
    >
      <Page size="LETTER" style={[s.page, { fontSize: fit.fontSize }]}>
        <Header profile={profile} headline={resume.headline} />
        <Section title="Summary">
          <Text>{resume.summary}</Text>
        </Section>
        {resume.skills.length > 0 && (
          <Section title="Skills">
            <Text style={s.skills}>
              {resume.skills.slice(0, fit.skills).join("  ·  ")}
            </Text>
          </Section>
        )}
        <Section title="Experience">
          {resume.experience.map((entry) => {
            const role = resumeRole(kb, entry)
            if (!role) return null
            return (
              <View key={entry.roleId ?? entry.experienceIndex}>
                <View style={s.roleHead} wrap={false}>
                  <Text>
                    <Text style={s.roleTitle}>{role.title}</Text>
                    <Text>{`, ${role.company}`}</Text>
                  </Text>
                  <Text style={s.roleMeta}>
                    {[role.location, `${role.start} to ${role.end}`]
                      .filter(Boolean)
                      .join("  ·  ")}
                  </Text>
                </View>
                {entry.bullets.slice(0, fit.bullets).map((b, i) => (
                  <Bullet key={i}>{b.text}</Bullet>
                ))}
              </View>
            )
          })}
        </Section>
        {projects.length > 0 && (
          <Section title="Projects">
            {projects.map((p) => (
              <View key={p.name} style={{ marginTop: 4 }} wrap={false}>
                <Text>
                  <Text style={s.roleTitle}>{p.name}</Text>
                  {p.tech.length > 0 && (
                    <Text style={s.roleMeta}>{`  ${p.tech.join(", ")}`}</Text>
                  )}
                </Text>
                <ProjectBody project={p} fit={fit} />
              </View>
            ))}
          </Section>
        )}
        {(profile.education.length > 0 ||
          profile.certifications.length > 0) && (
          <Section
            title={
              profile.certifications.length
                ? "Education and certifications"
                : "Education"
            }
          >
            {profile.education.map((e, i) => (
              <View key={i} style={s.roleHead} wrap={false}>
                <Text>
                  <Text style={s.roleTitle}>{e.degree}</Text>
                  <Text>{`, ${e.school}`}</Text>
                </Text>
                <Text style={s.roleMeta}>
                  {[e.start, e.end].filter(Boolean).join(" to ")}
                </Text>
              </View>
            ))}
            {profile.certifications.length > 0 && (
              <Text style={{ marginTop: 3 }}>
                {profile.certifications.join("  ·  ")}
              </Text>
            )}
          </Section>
        )}
      </Page>
    </Document>
  )
}

/** The tailored resume exactly as it downloads; the ATS score reads this same PDF. */
export const renderResume = (kb: KnowledgeBase, application: Application) =>
  renderFitted(onePageLadder, 1, (fit) => (
    <ResumeDocument kb={kb} application={application} fit={fit} />
  ))

type SkillGroup = Profile["skills"][number]
const spoken = (g: SkillGroup) => /spoken|^languages$/i.test(g.category)
const degree = (e: Profile["education"][number]) =>
  /bachelor|master|doctor|\b(bsc|msc|ba|ma|bs|ms|phd|mba)\b/i.test(e.degree)

/**
 * The two documents you can download any time, built only from the profile, no model involved. A resume is
 * the short version a recruiter skims; a CV leaves nothing out.
 */
export const generalDocuments = {
  resume: {
    title: "Resume",
    maxPages: 1,
    ladder: onePageLadder,
    skills: (g: SkillGroup) => !spoken(g) && !/leadership/i.test(g.category),
    // School certificates drop off once there is a degree.
    education: (all: Profile["education"]) =>
      all.some(degree) ? all.filter(degree) : all,
    educationDetails: false,
    languages: false,
    page: { paddingVertical: 24, lineHeight: 1.3 },
    sectionGap: 10,
  },
  cv: {
    title: "Curriculum Vitae",
    maxPages: Number.POSITIVE_INFINITY,
    ladder: [fullFit],
    skills: (g: SkillGroup) => !spoken(g),
    education: (all: Profile["education"]) => all,
    educationDetails: true,
    languages: true,
    page: {},
    sectionGap: 14,
  },
} as const

export type GeneralDocumentKind = keyof typeof generalDocuments

export function GeneralDocument({
  kb,
  kind,
  fit,
}: {
  kb: KnowledgeBase
  kind: GeneralDocumentKind
  fit: Fit
}) {
  const { profile } = kb
  const variant = generalDocuments[kind]
  const confidential = isConfidentialProject(kb)
  const projects = profile.projects.filter((p) => !confidential(p.name))
  const languages = profile.skills.filter(spoken).flatMap((g) => g.items)
  const education = variant.education(profile.education)
  return (
    <Document title={`${profile.name} ${variant.title}`} author={profile.name}>
      <Page
        size="A4"
        style={[s.page, variant.page, { fontSize: fit.fontSize }]}
      >
        <Header profile={profile} headline={profile.headline} />
        {profile.summary && (
          <Section
            gap={variant.sectionGap}
            title={kind === "cv" ? "Profile" : "Summary"}
          >
            <Text>{profile.summary}</Text>
          </Section>
        )}
        <Section gap={variant.sectionGap} title="Experience">
          {profile.experience.map((role, i) => (
            <View key={i}>
              <View style={s.roleHead} wrap={false}>
                <Text>
                  <Text style={s.roleTitle}>{role.title}</Text>
                  <Text>{`, ${role.company}`}</Text>
                </Text>
                <Text style={s.roleMeta}>
                  {[role.location, `${role.start} to ${role.end}`]
                    .filter(Boolean)
                    .join("  ·  ")}
                </Text>
              </View>
              {role.bullets.slice(0, fit.bullets).map((b, j) => (
                <Bullet key={j}>{b}</Bullet>
              ))}
            </View>
          ))}
        </Section>
        {projects.length > 0 && (
          <Section gap={variant.sectionGap} title="Projects">
            {projects.slice(0, fit.projects).map((p) => (
              <View key={p.name} style={{ marginTop: 5 }} wrap={false}>
                <Text>
                  <Text style={s.roleTitle}>{p.name}</Text>
                  {p.tech.length > 0 && (
                    <Text style={s.roleMeta}>{`  ${p.tech.join(", ")}`}</Text>
                  )}
                </Text>
                <ProjectBody project={p} fit={fit} />
              </View>
            ))}
          </Section>
        )}
        <Section gap={variant.sectionGap} title="Skills">
          {profile.skills
            .filter(variant.skills)
            .slice(0, fit.skillGroups)
            .map((g) => (
              <Text key={g.category} style={{ marginTop: 2 }}>
                <Text style={s.roleTitle}>{`${g.category}: `}</Text>
                {g.items.slice(0, fit.skillsPerGroup).join(", ")}
              </Text>
            ))}
        </Section>
        {education.length > 0 && (
          <Section gap={variant.sectionGap} title="Education" keep>
            {education.map((e, i) => (
              <View key={i} wrap={false}>
                <View style={s.roleHead}>
                  <Text>
                    <Text style={s.roleTitle}>{e.degree}</Text>
                    <Text>{`, ${e.school}`}</Text>
                  </Text>
                  <Text style={s.roleMeta}>
                    {[e.start, e.end].filter(Boolean).join(" to ")}
                  </Text>
                </View>
                {variant.educationDetails && e.details && (
                  <Text style={s.roleMeta}>{e.details}</Text>
                )}
              </View>
            ))}
          </Section>
        )}
        {profile.certifications.length > 0 && (
          <Section gap={variant.sectionGap} title="Certifications" keep>
            <Text>{profile.certifications.join("  ·  ")}</Text>
          </Section>
        )}
        {variant.languages && languages.length > 0 && (
          <Section gap={variant.sectionGap} title="Languages" keep>
            <Text>{languages.join("  ·  ")}</Text>
          </Section>
        )}
      </Page>
    </Document>
  )
}

export function CoverLetterDocument({
  profile,
  application,
}: {
  profile: Profile
  application: Application
}) {
  const { coverLetter, resume } = application.docs
  const date = new Date(application.createdAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })
  return (
    <Document
      title={`${profile.name} cover letter for ${application.job.company}`}
      author={profile.name}
    >
      <Page size="LETTER" style={s.page}>
        <Header profile={profile} headline={resume.headline} />
        <Text style={s.letterDate}>{date}</Text>
        <Text
          style={s.letterTo}
        >{`${application.job.company}\nRe: ${application.job.title}`}</Text>
        <Text style={s.paragraph}>{coverLetter.greeting}</Text>
        {coverLetter.paragraphs.map((p, i) => (
          <Text key={i} style={s.paragraph}>
            {p.text}
          </Text>
        ))}
        <Text style={s.paragraph}>{coverLetter.closing}</Text>
        <Text style={{ marginTop: 4 }}>{profile.name}</Text>
      </Page>
    </Document>
  )
}
