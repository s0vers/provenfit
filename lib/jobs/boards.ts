import {
  isoDate,
  mentionsRemote,
  type PostingFields,
} from "@/lib/jobs/posting-fields"
import { regionalBoards } from "@/lib/jobs/regional-boards"
import { decodeEntities, htmlToText } from "@/lib/text"

/**
 * What a board adapter may ask for: a board API's JSON (which throws on a non-2xx answer), and the pasted page's
 * HTML, read once and shared with the next rung of the ladder. page() is null when the page did not load.
 */
export type BoardFetch = {
  json: <T>(url: string) => Promise<T>
  page: () => Promise<string | null>
}

/** A board answered, but not with this posting. Its message is shown to the candidate as the reason. */
export class BoardMiss extends Error {}

type Board = {
  name: string
  pattern: RegExp
  read: (m: RegExpMatchArray, get: BoardFetch) => Promise<PostingFields>
}

const fields = (p: Partial<PostingFields>): PostingFields => ({
  title: p.title?.trim() ?? "",
  company: p.company?.trim() ?? "",
  location: p.location?.trim() ?? "",
  remote: p.remote ?? mentionsRemote(p.location ?? ""),
  salary: p.salary ?? "",
  postedAt: isoDate(p.postedAt),
  description: p.description?.trim() ?? "",
})

const sections = (parts: (string | undefined)[]) =>
  parts.filter((part): part is string => Boolean(part?.trim())).join("\n\n")

type GreenhouseJob = {
  title?: string
  company_name?: string
  location?: { name?: string }
  content?: string
  first_published?: string
}

const greenhouseJob = async (get: BoardFetch, token: string, id: string) => {
  const job = await get.json<GreenhouseJob>(
    `https://boards-api.greenhouse.io/v1/boards/${token}/jobs/${id}`
  )
  return fields({
    title: job.title,
    company: job.company_name,
    location: job.location?.name,
    postedAt: job.first_published,
    description: htmlToText(decodeEntities(job.content ?? "")),
  })
}

/**
 * A career page that embeds a Greenhouse board names the board in its embed script, and a link to it carries only
 * the job id. The board is read from the link, then the page, then guessed from the domain (careers.airbnb.com).
 * Each guess costs a request, so a page that names many boards is held to its first few.
 */
const PAGE_TOKENS = 3

async function greenhouseTokens(url: URL, get: BoardFetch) {
  const html = url.searchParams.has("for") ? "" : ((await get.page()) ?? "")
  const fromPage = [
    ...new Set(
      [
        ...html.matchAll(
          /greenhouse\.io\/embed\/job_(?:board(?:\/js)?|app)\?(?:[^"'\s]*&(?:amp;)?)?for=([\w-]+)/g
        ),
        ...html.matchAll(
          /(?:job-)?boards\.greenhouse\.io\/(?!embed\b)([\w-]+)/g
        ),
      ].map((m) => m[1])
    ),
  ].slice(0, PAGE_TOKENS)
  const labels = url.hostname.split(".")
  return [
    ...new Set(
      [url.searchParams.get("for"), ...fromPage, labels.at(-2)].filter(
        (t): t is string => Boolean(t)
      )
    ),
  ]
}

type SmartRecruitersPosting = {
  name?: string
  company?: { name?: string }
  location?: { fullLocation?: string; remote?: boolean }
  releasedDate?: string
  jobAd?: { sections?: Record<string, { title?: string; text?: string }> }
}

type WorkdayJob = {
  jobPostingInfo?: {
    title?: string
    jobDescription?: string
    location?: string
    additionalLocations?: string[]
    startDate?: string
  }
}

type WorkableJob = {
  title?: string
  remote?: boolean
  location?: { city?: string; region?: string | null; country?: string }
  published?: string
  description?: string
  requirements?: string
  benefits?: string
}

/**
 * Hosted boards that render postings in the browser serve a script page with no posting text, so their public
 * posting APIs are read instead. Each entry maps a posting link to that board's API.
 */
export const BOARDS: Board[] = [
  {
    name: "Ashby",
    pattern: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)\/([0-9a-f-]{36})/i,
    read: async ([, org, id], get) => {
      const board = await get.json<{
        jobs?: {
          id: string
          title?: string
          location?: string
          isRemote?: boolean
          publishedAt?: string
          descriptionPlain?: string
          descriptionHtml?: string
        }[]
      }>(`https://api.ashbyhq.com/posting-api/job-board/${org}`)
      const job = board.jobs?.find((j) => j.id === id)
      if (!job)
        throw new BoardMiss("the board has no open posting with that id")
      return fields({
        title: job.title,
        location: job.location,
        remote: job.isRemote,
        postedAt: job.publishedAt,
        description:
          job.descriptionPlain ?? htmlToText(job.descriptionHtml ?? ""),
      })
    },
  },
  {
    name: "Lever",
    pattern:
      /^https?:\/\/jobs\.(?:eu\.)?lever\.co\/([^/?#]+)\/([0-9a-f-]{36})/i,
    read: async ([url, org, id], get) => {
      const job = await get.json<{
        text?: string
        categories?: { location?: string }
        workplaceType?: string
        descriptionPlain?: string
        lists?: { text: string; content: string }[]
        additionalPlain?: string
      }>(
        `https://api.${url.includes(".eu.") ? "eu." : ""}lever.co/v0/postings/${org}/${id}`
      )
      const location = job.categories?.location ?? ""
      return fields({
        title: job.text,
        location,
        remote: job.workplaceType === "remote" || mentionsRemote(location),
        description: sections([
          job.descriptionPlain,
          ...(job.lists ?? []).map(
            (l) => `${l.text}\n${htmlToText(l.content)}`
          ),
          job.additionalPlain,
        ]),
      })
    },
  },
  {
    name: "Greenhouse",
    pattern:
      /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/(?!embed\/)([^/?#]+)\/jobs\/(\d+)/i,
    read: ([, token, id], get) => greenhouseJob(get, token, id),
  },
  {
    name: "Greenhouse",
    pattern:
      /^https?:\/\/(?:[^?#]+\?(?:[^#]*&)?gh_jid=(\d+)|(?:job-)?boards\.greenhouse\.io\/embed\/job_app\?(?:[^#]*&)?token=(\d+))/i,
    read: async (m, get) => {
      const url = new URL(m.input ?? m[0])
      let last: unknown = new BoardMiss("the page names no Greenhouse board")
      for (const token of await greenhouseTokens(url, get)) {
        try {
          return await greenhouseJob(get, token, m[1] ?? m[2])
        } catch (error) {
          last = error
        }
      }
      throw last
    },
  },
  {
    name: "SmartRecruiters",
    pattern:
      /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([^/?#]+)\/(\d+)/i,
    read: async ([, company, id], get) => {
      const job = await get.json<SmartRecruitersPosting>(
        `https://api.smartrecruiters.com/v1/companies/${company}/postings/${id}`
      )
      const ad = job.jobAd?.sections ?? {}
      return fields({
        title: job.name,
        company: job.company?.name,
        location: job.location?.fullLocation,
        remote: job.location?.remote,
        postedAt: job.releasedDate,
        description: sections(
          [
            ad.jobDescription,
            ad.qualifications,
            ad.additionalInformation,
            ad.companyDescription,
          ].map(
            (s) =>
              s?.text &&
              [s.title, htmlToText(s.text)].filter(Boolean).join("\n")
          )
        ),
      })
    },
  },
  {
    // Workday's hiring organization is a legal entity ("2100 NVIDIA USA"), so the company is left to the model.
    name: "Workday",
    pattern:
      /^https?:\/\/((?:([\w-]+)\.)?wd\d+\.myworkday(?:jobs|site)\.com)\/(?:[a-z]{2}-[a-z]{2}\/)?(?:recruiting\/([\w-]+)\/)?([\w-]+)\/((?:job|details)\/[^?#]+)/i,
    read: async ([, host, subdomain, recruiting, site, path], get) => {
      const tenant = recruiting ?? subdomain
      if (!tenant) throw new BoardMiss("the link names no Workday tenant")
      const { jobPostingInfo: job } = await get.json<WorkdayJob>(
        `https://${host}/wday/cxs/${tenant}/${site}/${path.replace(/^details\//, "job/")}`
      )
      return fields({
        title: job?.title,
        location: [job?.location, ...(job?.additionalLocations ?? [])]
          .filter(Boolean)
          .join("; "),
        postedAt: job?.startDate,
        description: htmlToText(job?.jobDescription ?? ""),
      })
    },
  },
  {
    name: "Workable",
    pattern:
      /^https?:\/\/(?:apply\.workable\.com\/([\w-]+)|(?!apply\.)([\w-]+)\.workable\.com)\/j(?:obs)?\/([0-9a-f]{6,})/i,
    read: async ([, account = "", subdomain = "", code], get) => {
      const name = account || subdomain
      const [job, company] = await Promise.all([
        get.json<WorkableJob>(
          `https://apply.workable.com/api/v2/accounts/${name}/jobs/${code}`
        ),
        get
          .json<{ name?: string }>(
            `https://apply.workable.com/api/v1/accounts/${name}`
          )
          .catch(() => ({ name: "" })),
      ])
      const where = job.location
      return fields({
        title: job.title,
        company: company.name,
        location: [where?.city, where?.region, where?.country]
          .filter(Boolean)
          .join(", "),
        remote: job.remote,
        postedAt: job.published,
        description: sections(
          [job.description, job.requirements, job.benefits].map((html) =>
            htmlToText(html ?? "")
          )
        ),
      })
    },
  },
  ...regionalBoards.flatMap(({ name, link, read }): Board[] =>
    read
      ? [
          {
            name,
            pattern: link,
            read: async ([, id], get) => {
              const posting = await read(id, get)
              if (!posting)
                throw new BoardMiss(`${name} no longer lists this job`)
              return fields(posting)
            },
          },
        ]
      : []
  ),
]

export function boardFor(url: string) {
  for (const board of BOARDS) {
    const match = url.match(board.pattern)
    if (match) return { board, match }
  }
  return null
}
