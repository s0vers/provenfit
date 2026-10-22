import type { Chunk, ChunkKind, Preferences, Profile } from "@/lib/domain"

const ABOUT_CHUNK_CHARS = 700

/** Ids come from what a fact is about, not where it sits, so a new resume that reorders roles keeps every id. */
export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "untitled"

export const factId = (kind: ChunkKind, ...parts: string[]) =>
  [kind === "experience" ? "exp" : kind, ...parts.map(slug)].join("-")

const fact = (
  source: string,
  chunk: Omit<Chunk, "status" | "source" | "note" | "updatedAt" | "context">
): Chunk => ({
  ...chunk,
  context: "",
  status: "confirmed",
  source,
  note: "",
  updatedAt: "",
})

/**
 * Structure-aware chunking: one fact per resume unit (role, project, skill group) instead of fixed windows,
 * each with a header that situates it in the whole profile before it is embedded.
 */
export function profileChunks(profile: Profile, source: string): Chunk[] {
  const who = profile.name || "The candidate"
  const chunks: Chunk[] = []
  // Two stints with one title at one company, or two names that slug alike, must not share an id.
  const used = new Map<string, number>()
  const unique = (id: string) => {
    const n = (used.get(id) ?? 0) + 1
    used.set(id, n)
    return n === 1 ? id : `${id}-${n}`
  }

  if (profile.summary) {
    chunks.push(
      fact(source, {
        id: "summary",
        kind: "summary",
        title: "Professional summary",
        header: `${who}, ${profile.headline}. Professional summary from the resume.`,
        text: profile.summary,
      })
    )
  }

  profile.experience.forEach((role, i) => {
    chunks.push(
      fact(source, {
        id: unique(factId("experience", role.company, role.title)),
        kind: "experience",
        title: `${role.title} at ${role.company}`,
        header: `${who}'s work experience: ${role.title} at ${role.company}${role.location ? ` (${role.location})` : ""}, ${role.start} to ${role.end}.`,
        text: role.bullets.map((b) => `- ${b}`).join("\n"),
        experienceIndex: i,
      })
    )
  })

  profile.projects.forEach((project) => {
    chunks.push(
      fact(source, {
        id: unique(factId("project", project.name)),
        kind: "project",
        title: project.name,
        header: `${who}'s project "${project.name}"${project.tech.length ? `, built with ${project.tech.join(", ")}` : ""}.`,
        text: project.description,
      })
    )
  })

  profile.skills.forEach((group) => {
    chunks.push(
      fact(source, {
        id: unique(factId("skills", group.category)),
        kind: "skills",
        title: `${group.category} skills`,
        header: `${who}'s ${group.category} skills.`,
        text: group.items.join(", "),
      })
    )
  })

  if (profile.education.length) {
    chunks.push(
      fact(source, {
        id: "education",
        kind: "education",
        title: "Education",
        header: `${who}'s education.`,
        text: profile.education
          .map(
            (e) =>
              `${e.degree}, ${e.school} (${[e.start, e.end].filter(Boolean).join(" to ")})${e.details ? `. ${e.details}` : ""}`
          )
          .join("\n"),
      })
    )
  }

  if (profile.certifications.length) {
    chunks.push(
      fact(source, {
        id: "certifications",
        kind: "certifications",
        title: "Certifications",
        header: `${who}'s certifications.`,
        text: profile.certifications.join("\n"),
      })
    )
  }

  return chunks
}

/** The facts the preferences form owns: the about-me paragraphs and one preferences fact. */
export function preferenceChunks(
  preferences: Preferences,
  name: string
): Chunk[] {
  const who = name || "The candidate"
  const chunks = splitParagraphs(preferences.about, ABOUT_CHUNK_CHARS).map(
    (text, i) =>
      fact("preferences", {
        id: `about-${i}`,
        kind: "about",
        title: "About me",
        header: `${who} describing themselves in their own words.`,
        text,
      })
  )

  const wants = [
    preferences.desiredRoles.length &&
      `Target roles: ${preferences.desiredRoles.join(", ")}.`,
    preferences.seniority && `Seniority: ${preferences.seniority}.`,
    preferences.locations.length &&
      `Preferred locations: ${preferences.locations.join(", ")}.`,
    `Remote only: ${preferences.remoteOnly ? "yes" : "no"}.`,
    preferences.workAuthorization &&
      `Work authorization: ${preferences.workAuthorization}.`,
    preferences.salaryNote && `Compensation: ${preferences.salaryNote}.`,
  ].filter(Boolean)
  if (wants.length > 1) {
    chunks.push(
      fact("preferences", {
        id: "preferences",
        kind: "preferences",
        title: "Job preferences",
        header: `What ${who} is looking for in a next role.`,
        text: wants.join(" "),
      })
    )
  }
  return chunks
}

/**
 * What gets embedded. The model-written context is left out: on the retrieval eval it made chunk vectors
 * more alike and cost dense hit@1 (0.90 to 0.80), while it helps full-text search, which indexes it.
 */
export const embeddingText = (chunk: Pick<Chunk, "header" | "text">) =>
  [chunk.header, chunk.text].filter(Boolean).join("\n")

function splitParagraphs(text: string, max: number): string[] {
  const out: string[] = []
  let current = ""
  for (const paragraph of text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    if (current && current.length + paragraph.length > max) {
      out.push(current)
      current = ""
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph
  }
  if (current) out.push(current)
  return out
}
