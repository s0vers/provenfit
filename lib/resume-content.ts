import type { Application, KnowledgeBase, Profile } from "@/lib/domain"
import { projectParts } from "@/lib/format"
import { linkHref } from "@/lib/links"
import { isConfidentialProject, resumeRole } from "@/lib/passages"
import { clip, type Fit } from "@/lib/pdf/fit"

/** A link's address as the resume prints it, without the scheme, www, or a trailing slash. */
export const linkLabel = (url: string) =>
  url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")

export const contactLines = (profile: Profile) =>
  [profile.email, profile.phone, profile.location].filter(Boolean)

export const contactLinks = (profile: Profile) =>
  profile.links.flatMap((l) => {
    const href = linkHref(l.url)
    return href ? [{ href, label: linkLabel(l.url) }] : []
  })

/**
 * What a tailored resume prints at one rung of the fit ladder. The PDF and the page's preview both read it, so the
 * preview never shows a bullet the file drops.
 */
export function tailoredResume(
  kb: KnowledgeBase,
  application: Application,
  fit: Fit
) {
  const { profile } = kb
  const { resume } = application.docs
  // Also applied here, so a resume written before confidential projects were left out never prints one.
  const confidential = isConfidentialProject(kb)
  return {
    name: profile.name,
    headline: resume.headline,
    contact: contactLines(profile),
    links: contactLinks(profile),
    summary: resume.summary,
    skills: resume.skills.slice(0, fit.skills),
    experience: resume.experience.flatMap((entry) => {
      const role = resumeRole(kb, entry)
      if (!role) return []
      return [
        {
          key: entry.roleId ?? String(entry.experienceIndex),
          title: role.title,
          company: role.company,
          meta: [role.location, `${role.start} to ${role.end}`]
            .filter(Boolean)
            .join("  ·  "),
          bullets: entry.bullets.slice(0, fit.bullets).map((b) => b.text),
        },
      ]
    }),
    projects: resume.projectNames
      .filter((name) => !confidential(name))
      .map((name) => profile.projects.find((p) => p.name === name))
      .filter((p) => p !== undefined)
      .slice(0, fit.projects)
      .map((p) => {
        const { lead, bullets } = projectParts(p)
        return {
          name: p.name,
          tech: p.tech.join(", "),
          lead: lead && clip(lead, fit.projectChars),
          bullets: bullets.slice(0, fit.projectBullets),
        }
      }),
    educationTitle: profile.certifications.length
      ? "Education and certifications"
      : "Education",
    education: profile.education.map((e) => ({
      degree: e.degree,
      school: e.school,
      dates: [e.start, e.end].filter(Boolean).join(" to "),
    })),
    certifications: profile.certifications,
  }
}

export type TailoredResume = ReturnType<typeof tailoredResume>
