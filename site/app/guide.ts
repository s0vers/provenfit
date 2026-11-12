// The how-to-use guide, shared by the page and /guide.md. Text marks UI labels with **bold** and commands with `code`.

export type GuideStep = {
  /** The step's anchor on /guide. */
  id: string
  title: string
  /** One line for the homepage's list of steps. */
  summary: string
  body: string[]
}

export const guide: GuideStep[] = [
  {
    id: "open",
    title: "Set it up in the app",
    summary: "Open `localhost:7586`, choose a provider and paste your key.",
    body: [
      "Go to `localhost:7586`. The first visit opens **Settings**. Choose your AI provider, paste your key and press **Check and save**. Provenfit sends one small request to check the key, and saves it only if the provider accepts it.",
      "Then set a **Daily budget** and your time zone. The budget caps what Provenfit spends while you are away. Anything you ask for yourself is never stopped by it.",
    ],
  },
  {
    id: "resume",
    title: "Add your resume",
    summary: "Attach it in the chat. It becomes facts you can read.",
    body: [
      "Open **Chat** and attach your resume with the paperclip in the message box: a PDF, Markdown or plain text file. Provenfit reads it into facts, the short statements every review and document has to cite, and shows them on a card.",
      "Your email, phone and links are found on your own computer first, so the model provider never sees them. The first upload takes longer, because a 130 MB model that reads text on your machine is downloaded once.",
    ],
  },
  {
    id: "facts",
    title: "Tell it what's missing",
    summary: "Say what your resume leaves out, or give your GitHub username.",
    body: [
      "A resume never has everything. Tell the chat in your own words, like “I used GraphQL at Acme for two years”. It is saved as a fact and shown back to you.",
      "Give your GitHub username and Provenfit reads your own public repositories and saves what they show you have built.",
    ],
  },
  {
    id: "find",
    title: "Find jobs",
    summary: "Ask for the jobs you want. The best matches appear under **Today**.",
    body: [
      "Ask for what you want, like “find frontend engineer jobs”. Provenfit saves that as a named search, asks the boards, and ranks what it finds by how close each posting is to your facts. Ranking runs on your computer and costs nothing.",
      "The best matches of each search are listed under **Today**, beside the chat. You can have several searches at once.",
    ],
  },
  {
    id: "review",
    title: "Review a job",
    summary: "Each requirement comes back proven, open or missing, with the fact behind it.",
    body: [
      "Ask Provenfit to review a job from the list. It reads what the posting requires, up to eight things, and checks each one against your facts.",
      "Each requirement comes back **proven**, **open** or **missing**, with the fact and the document that prove it. The strip of segments beside a job shows the same thing at a glance: green is proven, amber is open.",
      "Found a job somewhere else? Paste its link or its text and it is reviewed the same way.",
    ],
  },
  {
    id: "write",
    title: "Write an application",
    summary: "Ask for a resume, CV or cover letter. Every line is checked.",
    body: [
      "On a job you like, ask for a resume, a CV or a cover letter. The writer has to name the facts behind every line, and a second check then reads each line against those facts.",
      "A line that says more than your facts do is taken out and listed on the card with the reason. Press **PDF** to download the document, with your contact details added at the top.",
      "Ask for an ATS check to see which of the posting's terms your resume contains, and which missing ones your facts could honestly support.",
    ],
  },
  {
    id: "teach",
    title: "Teach it what you want",
    summary: "Say what doesn't fit, and answer its questions under **Needs you**.",
    body: [
      "When a job isn't a fit, say so and say why. It leaves your lists, and postings much like it rank lower. If your reason is a general preference, Provenfit proposes a rule such as “Avoid on-call roles”.",
      "Proposed rules wait under **Needs you** until you accept or decline them. Nothing is used before you accept it. The **Memory** page lists every rule with what you said that led to it, and lets you switch it off, edit it or delete it.",
      "**Needs you** also asks about requirements your reviews keep leaving open, like “Kubernetes?”. A yes becomes a fact.",
    ],
  },
  {
    id: "track",
    title: "Track and prepare",
    summary: "Say when you apply or hear back, and ask for interview prep.",
    body: [
      "You send every application yourself. Tell Provenfit when you have applied or heard back, or set the stage on the **Applications** page: applied, interview, offer or rejected.",
      "Before an interview, ask for interview prep. You get the questions the job is likely to bring, and what to say to each from your own facts. A question your facts can't answer is marked open, so you know where to prepare an answer of your own.",
    ],
  },
  {
    id: "daily",
    title: "Let it run each morning",
    summary: "Once a day it searches again and reviews the best new postings.",
    body: [
      "Once a day, after seven in the morning where you are, Provenfit runs every saved search, reviews the best three new postings of each within your budget, and leaves a report in the chat.",
      "To hear about it on your phone, open **Settings**, paste an ntfy topic address under **Notifications** and press **Save and send a test**.",
    ],
  },
]

/** The guide as Markdown, for /guide.md and the page's copy button. */
export function guideMarkdown(siteUrl: string) {
  const steps = guide.map(
    (step, i) => `## ${i + 1}. ${step.title}\n\n${step.body.join("\n\n")}`
  )
  return [
    "# How to use Provenfit",
    `After installing Provenfit (${siteUrl}/#install), this is what you do, in order. The same guide as a page is at ${siteUrl}/guide.`,
    ...steps,
    "",
  ].join("\n\n")
}
