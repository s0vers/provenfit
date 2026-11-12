import { has, normalize } from "@/lib/ats-keywords"
import type { JobPosting, KnowledgeBase } from "@/lib/domain"

/** Fewer non-space characters than this means the PDF's text layer is effectively empty. */
const MIN_READABLE_CHARS = 200
const HEADINGS = ["summary", "experience", "skills", "education"]
const TITLE_NOISE = new Set([
  "senior",
  "sr",
  "junior",
  "jr",
  "mid",
  "level",
  "i",
  "ii",
  "iii",
  "iv",
  "remote",
  "and",
  "or",
  "of",
  "the",
  "for",
  "with",
  "a",
  "an",
  "in",
  "at",
  "to",
])

type Facts = {
  raw: string
  text: string
  pages: number
  kb: KnowledgeBase
  job: JobPosting
}
type Check = {
  id: string
  label: string
  test: (f: Facts) => { ok: boolean; detail: string }
}

export const CHECKS: Check[] = [
  {
    id: "readable",
    label: "Readable text",
    test: ({ raw }) =>
      raw.replace(/\s/g, "").length >= MIN_READABLE_CHARS
        ? { ok: true, detail: "The PDF has a text layer an ATS can parse." }
        : { ok: false, detail: "An ATS could not read the text." },
  },
  {
    id: "contact",
    label: "Email and phone",
    test: ({ raw, kb: { profile } }) => {
      const digits = profile.phone.replace(/\D/g, "")
      // Compared with the text as written: normalizing turns the hyphen in "jane-doe@x.com" into a space.
      const problems = [
        !profile.email
          ? "Your profile has no email."
          : !raw.toLowerCase().includes(profile.email.toLowerCase()) &&
            "The email is not in the PDF text.",
        !digits
          ? "Your profile has no phone number."
          : !raw.replace(/\D/g, "").includes(digits) &&
            "The phone number is not in the PDF text.",
      ].filter((p) => typeof p === "string")
      return problems.length
        ? { ok: false, detail: problems.join(" ") }
        : { ok: true, detail: "Both appear in the text." }
    },
  },
  {
    id: "title",
    label: "Posting title",
    test: ({ raw, text, job }) => {
      // A parenthetical such as "(100% Remote)" describes the arrangement, not the role.
      const words = normalize(job.title.replace(/\([^)]*\)/g, " "))
        .split(/[\s,/|]+/)
        .filter(
          (w) =>
            /[a-z]/.test(w) &&
            w.length > 1 &&
            !TITLE_NOISE.has(w) &&
            !normalize(job.company).includes(w)
        )
      const absent = words.filter(
        (w) => !has({ raw: raw.toLowerCase(), norm: text }, w)
      )
      return absent.length
        ? { ok: false, detail: `Missing from the text: ${absent.join(", ")}.` }
        : { ok: true, detail: `"${job.title}" is covered by the text.` }
    },
  },
  {
    id: "headings",
    label: "Standard section headings",
    test: ({ raw }) => {
      const lines = raw.split("\n").map((l) => l.trim().toLowerCase())
      const absent = HEADINGS.filter(
        (h) => !lines.some((l) => l === h || l.startsWith(`${h} `))
      )
      if (!absent.length)
        return {
          ok: true,
          detail: "Summary, Experience, Skills, and Education are each found.",
        }
      const spaced = lines.find(
        (l) =>
          /^(\S ){3,}/.test(l) &&
          absent.some((h) => l.replace(/ /g, "").startsWith(h))
      )
      return {
        ok: false,
        detail: spaced
          ? `Headings read as spaced letters, like "${spaced.toUpperCase()}", so an ATS may not find the sections.`
          : `Not found: ${absent.join(", ")}.`,
      }
    },
  },
  {
    id: "one-page",
    label: "One page",
    test: ({ pages }) => ({
      ok: pages <= 1,
      detail: pages <= 1 ? "Fits on one page." : `Runs to ${pages} pages.`,
    }),
  },
]
