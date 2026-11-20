export type GuideStep = {
  id: string
  title: string
  summary: string
  body: string[]
}

export const guide: GuideStep[] = [
  {
    id: "open",
    title: "Connect a model",
    summary: "Open `localhost:7586` and paste your key into the chat.",
    body: [
      "Go to `localhost:7586`. The chat opens with Provenfit asking for a model. Paste an API key from Anthropic, OpenAI or Google into the message box and send it. Provenfit sends one small request to try it, and saves it only if the provider answers.",
      "For a model on your own computer, send its address and the model's name instead, like `http://host.docker.internal:11434/v1 llama3.3`. For a gateway, send its address and your key. The key stays on your computer and is shortened in the conversation, so no model ever sees it.",
      "From there Provenfit asks for the rest one step at a time, in the same chat: your background, a first search, a daily budget and notifications. Say no or later to any of them and it isn't raised again.",
    ],
  },
  {
    id: "resume",
    title: "Add your resume",
    summary: "Attach it in the chat. It becomes facts you can read.",
    body: [
      "Attach your resume with the **+** button in the message box: a PDF, Markdown or plain text file. Provenfit reads it into facts, the short statements every review and document has to cite, and shows them on a card. The **Profile** page lists them under the part of your resume they came from.",
      "Your email, phone and links are found on your own computer first, so the model provider never sees them. The first upload takes longer, because a 130 MB model that reads text on your machine is downloaded once.",
    ],
  },
  {
    id: "facts",
    title: "Tell it what's missing",
    summary: "Say what your resume leaves out, or give your GitHub username.",
    body: [
      "A resume never has everything. Tell the chat in your own words, like “I used GraphQL at Acme for two years”. It is saved as a fact and shown back to you.",
      "Give your GitHub username and Provenfit reads your public repositories and saves what they show you have built. For private ones, say “connect GitHub”: Provenfit shows a code, and you enter it on GitHub's own site.",
    ],
  },
  {
    id: "find",
    title: "Find jobs",
    summary: "Ask for jobs. The best matches appear under **Jobs** in the **Today** panel.",
    body: [
      "Ask for jobs, like “find jobs for me”. Provenfit suggests positions your facts support, as a list on a card. Take some off, add your own, set a country if you want one, and press the button under it to search.",
      "That becomes a named search. Provenfit asks the boards and ranks what it finds by how close each posting is to your facts. Ranking runs on your computer and costs nothing.",
      "The best five of each search are listed under **Jobs** in the **Today** panel, beside the chat, and every job is on the **Jobs** page. You can have several searches at once, and change or pause them on the **Searches** page.",
    ],
  },
  {
    id: "review",
    title: "Review a job",
    summary: "Each requirement comes back proven, open or missing, with the fact behind it.",
    body: [
      "Open a job in any list and press **Review**, or ask in the chat. Provenfit reads what the posting requires, up to eight things, and checks each one against your facts.",
      "Each requirement comes back **proven**, **open** or **missing**, with the fact and the document that prove it. The strip of segments beside a job shows the same thing at a glance: green is proven, amber is open, grey is missing.",
      "Found a job somewhere else? Paste its link or its text into the chat, or into the box at the top of the **Jobs** page and press **Add**. It is reviewed the same way.",
    ],
  },
  {
    id: "write",
    title: "Write an application",
    summary: "Press **Resume**, **CV** or **Cover letter**. Every line is checked.",
    body: [
      "On a job you like, press **Resume**, **CV** or **Cover letter**. Ask for one in the chat instead and Provenfit first shows what it will cost, and waits for **Go**.",
      "The writer has to name the facts behind every line, and a second check then reads each line against those facts. A line that says more than your facts do is taken out and listed on the card with the reason. Press **PDF** to download the document, with your contact details added at the top.",
      "Press **ATS check** to see which of the posting's terms your resume contains, and which missing ones your facts could honestly support.",
    ],
  },
  {
    id: "teach",
    title: "Teach it what you want",
    summary: "Say what doesn't fit, and answer its questions under **Needs you**.",
    body: [
      "When a job isn't a fit, press **Not a fit** and say why. It leaves your lists, and postings much like it rank lower. If your reason is a general preference, Provenfit proposes a rule such as “Avoid on-call roles”.",
      "Proposed rules wait under **Needs you**, in the **Today** panel, until you press **Accept** or **Decline**. Nothing is used before you accept it. The **Memory** page lists every rule with what you said that led to it, and lets you switch it off, edit it or delete it.",
      "**Needs you** also asks about requirements your reviews keep leaving open, such as whether you have worked with Kubernetes. A yes becomes a fact, and **Undo** takes it back.",
    ],
  },
  {
    id: "track",
    title: "Track and prepare",
    summary: "Press **I applied** when you apply, and ask for interview prep.",
    body: [
      "You send every application yourself. Press **I applied** on the job, or tell the chat. When you hear back, say so, or set the stage on the **Applications** page: applied, interview, offer or rejected.",
      "Before an interview, press **Interview prep**. You get the questions the job is likely to bring, and what to say to each from your own facts. A question your facts can't answer is marked open, so you know where to prepare an answer of your own.",
    ],
  },
  {
    id: "daily",
    title: "Let it run each morning",
    summary: "Once a day it searches again and reviews the best new postings.",
    body: [
      "Give Provenfit a daily budget when it asks, or under **Needs you**. It caps what Provenfit spends while you are away. Anything you ask for yourself is never stopped by it.",
      "Once a day, after seven in the morning where you are, Provenfit runs every search you haven't paused, reviews the best three new postings of each within your budget, and leaves a report in a chat of its own, named for the day, like “Morning report, 14 Nov”.",
      "To hear about it on your phone, give the chat an ntfy topic address when it asks, or open **Settings**, paste it under **Notifications** and press **Save and send a test**.",
    ],
  },
]

export function guideMarkdown(siteUrl: string) {
  const steps = guide.map((step, i) => `## ${i + 1}. ${step.title}\n\n${step.body.join("\n\n")}`)
  return [
    "# How to use Provenfit",
    `After installing Provenfit (${siteUrl}/#install), this is what you do, in order. The same guide as a page is at ${siteUrl}/guide.`,
    ...steps,
    "",
  ].join("\n\n")
}
