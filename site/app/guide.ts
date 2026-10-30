// The how-to-use guide, shared by the page and /guide.md. Text marks UI labels with **bold** and commands with `code`.

export type GuideShot = {
  name: string
  alt: string
  width: number
  height: number
  /** A tall crop of one card, shown narrow beside its step. */
  portrait?: boolean
}

export type GuideStep = {
  /** The step's anchor on /guide. */
  id: string
  title: string
  /** One line for the homepage's list of steps. */
  summary: string
  body: string[]
  shot?: GuideShot
}

export const guide: GuideStep[] = [
  {
    id: "open",
    title: "Open Provenfit",
    summary: "Open `localhost:7586`. If a key is missing, it says what to add.",
    body: [
      "Go to `localhost:7586`. If something is missing, such as a model key, the first page says what it is and the line to add to `.env`. Add it, run `docker compose up -d` again, and reload.",
    ],
    shot: {
      name: "setup",
      alt: "Provenfit's first page when no key is set: “Finish setting up Provenfit”, with the AI provider marked missing, the line to add to .env, and the database marked reachable.",
      width: 1504,
      height: 746,
    },
  },
  {
    id: "resume",
    title: "Add your resume",
    summary: "Upload your resume and any notes on **User information**.",
    body: [
      "Open **User information** and choose **Add a resume or notes**. Upload your resume as a PDF, Markdown or plain text file, and any notes about yourself. Provenfit reads them into facts, the short statements every review and draft has to cite.",
    ],
  },
  {
    id: "facts",
    title: "Check your facts",
    summary:
      "Read what Provenfit took from them, and fix anything through the chat.",
    body: [
      "The same page shows what Provenfit took from your files: your summary, every role, project and skill. Use **Edit** under **Looking for** to set the roles, level and places you can work.",
      "If something is wrong or out of date, tell the chat, like “I left Acme in March”. It changes just that fact and shows you the before and after.",
    ],
    shot: {
      name: "profile",
      alt: "The User information page: a count of facts, the summary, the roles and places the candidate is looking for, and the start of their experience.",
      width: 1688,
      height: 1392,
    },
  },
  {
    id: "find",
    title: "Find jobs",
    summary: "Run a search. It keeps going if you leave the page.",
    body: [
      "Open **Find jobs** and press **Find jobs**. The search box starts with roles from your profile; type your own to replace them for one search.",
      "The page shows each stage as it works. You can leave: the search keeps running, the sidebar shows it, and **Cancel** stops it.",
    ],
    shot: {
      name: "progress",
      alt: "A search in progress: the stages done so far, the posting being reviewed, and a Cancel button.",
      width: 2560,
      height: 1240,
    },
  },
  {
    id: "list",
    title: "Read the list",
    summary:
      "Every posting you could take, ranked, the best ones with a fit score.",
    body: [
      "You get every posting you could take, ranked. The best ones come with a fit score; open one to see each requirement marked met, partly met or missing, with the line from your resume behind it. Any posting without a score has a **Review** button.",
    ],
  },
  {
    id: "write",
    title: "Write an application",
    summary: "Press **Write application** on a match you like.",
    body: [
      "On a match you like, choose **Write application**. Provenfit drafts a cover letter and a one-page resume for that job, and lists it on the **Applications** page.",
    ],
  },
  {
    id: "checks",
    title: "Read the checks",
    summary:
      "Read the claim check and the ATS score, and add missing keywords if offered.",
    body: [
      "The **Claim check** lists anything in the letter or resume your facts don't support, with the reason. Edit the letter and press **Recheck**.",
      "The **Tailored resume** tab has the **ATS match**: a score out of 100, read from the PDF, with the posting's keywords found and missing. When your facts could reach at least 10 points more, a button like **Reach 88: add 2 keywords** makes small edits toward it, each one checked too.",
    ],
    shot: {
      name: "ats",
      alt: "The ATS match card: a score of 78 out of 100, a button to reach 88 by adding 2 keywords, the keywords found and missing, and the parse checks.",
      width: 688,
      height: 1244,
      portrait: true,
    },
  },
  {
    id: "track",
    title: "Download and track",
    summary:
      "Download the PDFs, send them yourself, and set each one's status.",
    body: [
      "Download the **Resume PDF** and the letter, or **Copy** the letter into an email or a form. You send it yourself. Then set its status as you go: draft, applied, interviewing, offer or closed.",
    ],
    shot: {
      name: "applications",
      alt: "The Applications page: three written applications, each with Letter and Resume downloads and a status of Draft, Applied or Interviewing.",
      width: 1688,
      height: 1004,
    },
  },
  {
    id: "daily",
    title: "Turn on the daily search",
    summary: "Optional: one search a day that shows only new postings.",
    body: [
      "Optional. Open the search settings next to the search box and turn on **Repeat daily**. Provenfit runs that search once a day and shows only postings you haven't seen, marked **New** on **Find jobs**. It can also send a phone notification through ntfy, or a Windows one.",
    ],
    shot: {
      name: "settings",
      alt: "Search settings: Repeat daily switched on, filters for remote and seen jobs, the match threshold, and the job boards to search, with a regional board off.",
      width: 772,
      height: 950,
      portrait: true,
    },
  },
]

/** The guide as Markdown, for /guide.md and the page's copy button. */
export function guideMarkdown(siteUrl: string) {
  const steps = guide.map(
    (step, i) => `## ${i + 1}. ${step.title}\n\n${step.body.join("\n\n")}`
  )
  return [
    "# How to use Provenfit",
    `After installing Provenfit (${siteUrl}/#install), this is what you do, in order. The version with screenshots is at ${siteUrl}/guide.`,
    ...steps,
    "",
  ].join("\n\n")
}
