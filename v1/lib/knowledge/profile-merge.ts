import type { Profile } from "@/lib/domain"

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, "")
const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
]

/** Sort key for a resume date such as "Oct 2024", "2024-10", or "Present"; null when it cannot be read. */
function dateValue(text: string): number | null {
  if (/present|current|now/i.test(text)) return Number.MAX_SAFE_INTEGER
  const year = text.match(/(19|20)\d{2}/)
  if (!year) return null
  const named = MONTHS.findIndex((m) => text.toLowerCase().includes(m))
  const numeric = text.match(/\d{4}[-/](\d{1,2})/)
  const month = named >= 0 ? named : numeric ? Number(numeric[1]) - 1 : 0
  return Number(year[0]) * 12 + month
}

function unionBy<T>(first: T[], second: T[], key: (t: T) => string) {
  const seen = new Set(first.map(key))
  return [...first, ...second.filter((t) => !seen.has(key(t)))]
}

/** Above this word overlap, two bullets are one bullet reworded, not two achievements. */
const REWORDED = 0.6
const words = (text: string) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [])

function wordOverlap(a: string, b: string) {
  const x = words(a)
  const y = words(b)
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared / Math.max(1, x.size + y.size - shared)
}

/** The newer bullets, then older ones the newer resume neither repeats nor rewords. */
const mergeBullets = (newer: string[], older: string[]) => [
  ...newer,
  ...older.filter((o) => !newer.some((n) => wordOverlap(n, o) >= REWORDED)),
]

/**
 * A newer resume refines the profile; it never shrinks it. Roles, projects, and skill groups match by what
 * they are (company and title, name, category). Where both versions have one, the newer wording wins and
 * bullets or skills only the older one had are kept. Anything the newer resume leaves out stays, because a
 * resume tailored for one job omits things that are still true.
 */
export function mergeProfiles(older: Profile, newer: Profile): Profile {
  const pick = (a: string, b: string) => b.trim() || a
  const roleKey = (r: Profile["experience"][number]) =>
    `${norm(r.company)}|${norm(r.title)}`
  const olderRoles = new Map(older.experience.map((r) => [roleKey(r), r]))
  const merged = newer.experience.map((r) => {
    const old = olderRoles.get(roleKey(r))
    return old
      ? {
          ...r,
          location: pick(old.location, r.location),
          bullets: mergeBullets(r.bullets, old.bullets),
        }
      : r
  })
  let experience = unionBy(merged, older.experience, roleKey)
  if (experience.every((r) => dateValue(r.start) !== null)) {
    experience = [...experience].sort(
      (a, b) =>
        (dateValue(b.end) ?? 0) - (dateValue(a.end) ?? 0) ||
        dateValue(b.start)! - dateValue(a.start)!
    )
  }

  const olderProjects = new Map(older.projects.map((p) => [norm(p.name), p]))
  const projects = unionBy(
    newer.projects.map((p) => {
      const old = olderProjects.get(norm(p.name))
      return old
        ? {
            ...p,
            url: pick(old.url, p.url),
            tech: unionBy(p.tech, old.tech, norm),
          }
        : p
    }),
    older.projects,
    (p) => norm(p.name)
  )

  const olderSkills = new Map(older.skills.map((g) => [norm(g.category), g]))
  const skills = unionBy(
    newer.skills.map((g) => ({
      ...g,
      items: unionBy(
        g.items,
        olderSkills.get(norm(g.category))?.items ?? [],
        norm
      ),
    })),
    older.skills,
    (g) => norm(g.category)
  )

  return {
    name: pick(older.name, newer.name),
    headline: pick(older.headline, newer.headline),
    email: pick(older.email, newer.email),
    phone: pick(older.phone, newer.phone),
    location: pick(older.location, newer.location),
    links: unionBy(newer.links, older.links, (l) => norm(l.url)),
    summary: pick(older.summary, newer.summary),
    experience,
    education: unionBy(
      newer.education,
      older.education,
      (e) => `${norm(e.school)}|${norm(e.degree)}`
    ),
    skills,
    projects,
    certifications: unionBy(newer.certifications, older.certifications, norm),
  }
}
