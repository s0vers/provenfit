import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { gapOf, whoAsks } from "@/lib/learning/gaps"
import { ingest } from "@/lib/knowledge/ingest"
import { refreshMap } from "@/lib/knowledge/map"
import {
  answerQuestion,
  askFromChat,
  gapNodeJobs,
  gapNodes,
  openQuestions,
  refreshQuestions,
  undoAnswer,
} from "@/lib/learning/questions"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => new Array<number>(768).fill(0.03)),
}))

const chat = async () =>
  (
    await query<{ id: string }>(
      "insert into threads (kind, title) values ('general', '') returning id",
    )
  )[0].id

const asked = (...rows: [string, number][]) =>
  query(
    `insert into questions (requirement, asked_by) select * from unnest($1::text[], $2::int[])`,
    [rows.map(([requirement]) => requirement), rows.map(([, count]) => count)],
  )

beforeEach(async () => {
  await query(
    "truncate documents, questions, settings, jobs, searches, threads, map_names, map_nodes, map_build cascade",
  )
})

test("a gap question asks about the user in plain words, not in the posting's", async () => {
  await asked(
    ["Project experience using AWS", 3],
    ["Removing unnecessary coding, creating innovation", 2],
    ["Kubernetes", 1],
  )
  expect((await openQuestions(3)).map((one) => one.kind === "ask" && one.question)).toEqual([
    "Have you used AWS in a project?",
    "Do you have experience removing unnecessary coding, creating innovation?",
    "Have you worked with Kubernetes?",
  ])
})

test.each([
  [
    "Project experience using Firebase",
    "Have you used Firebase in a project?",
    "Has used Firebase in a project",
  ],
  [
    "Production experience with Kafka",
    "Have you used Kafka in production?",
    "Has used Kafka in production",
  ],
  [
    "Proactively growing and expanding role",
    "Do you have experience proactively growing and expanding role?",
    "Has experience proactively growing and expanding role",
  ],
  [
    "5+ years of experience with React.",
    "Do you have 5+ years of experience with React?",
    "Has 5+ years of experience with React",
  ],
  [
    "3 years in fintech",
    "Do you have 3 years of experience in fintech?",
    "Has 3 years of experience in fintech",
  ],
  [
    "Experience with large teams",
    "Have you worked with large teams?",
    "Has worked with large teams",
  ],
  ["Experience using Figma", "Have you used Figma?", "Has used Figma"],
  [
    "Experience building design systems",
    "Do you have experience building design systems?",
    "Has experience building design systems",
  ],
  ["Ability to mentor engineers", "Can you mentor engineers?", "Can mentor engineers"],
  ["Knowledge of Docker", "Do you have knowledge of Docker?", "Has knowledge of Docker"],
  [
    "Bachelor's degree in Computer Science",
    "Do you have a Bachelor's degree in Computer Science?",
    "Has a Bachelor's degree in Computer Science",
  ],
  ["Spring Boot", "Have you worked with Spring Boot?", "Has worked with Spring Boot"],
  ["Testing", "Do you have experience testing?", "Has experience testing"],
])("%s is asked as %s", (requirement, question, fact) => {
  expect(gapOf(requirement)).toEqual({ kind: "ask", question, fact })
})

const applying = [
  ["Provide GitHub profile", 8],
  ["Other git hosting profile if no GitHub", 7],
  ["Submit a cover letter", 6],
  ["Link to your LinkedIn profile", 5],
  ["Kubernetes", 1],
] as [string, number][]

test("an instruction to applicants is never asked, and a link they ask for is asked for once", async () => {
  await asked(...applying)
  expect(await openQuestions(5)).toMatchObject([
    { requirement: "Provide GitHub profile", kind: "link", link: "github", askedBy: 8 },
    { requirement: "Link to your LinkedIn profile", kind: "link", link: "linkedin" },
    { requirement: "Kubernetes", kind: "ask", question: "Have you worked with Kubernetes?" },
  ])
})

test("a link the user already has is not asked for", async () => {
  await asked(...applying)
  await setSetting("contact", {
    links: [{ url: "github.com/jordanrivera", kind: "github", onResume: true }],
  })
  expect((await openQuestions(5)).map((one) => one.requirement)).toEqual([
    "Link to your LinkedIn profile",
    "Kubernetes",
  ])
})

test("No to a link answers every requirement that asks for that kind, and saves nothing", async () => {
  await asked(...applying)
  const [github] = await openQuestions(1)
  await answerQuestion(github.id, false)
  expect((await openQuestions(5)).map((one) => one.requirement)).toEqual([
    "Link to your LinkedIn profile",
    "Kubernetes",
  ])
  const answered = await query("select requirement from questions where answer = 'no' order by 1")
  expect(answered).toEqual([
    { requirement: "Other git hosting profile if no GitHub" },
    { requirement: "Provide GitHub profile" },
  ])
  const [{ count }] = await query<{ count: string }>("select count(*) from documents")
  expect(count).toBe("0")
})

test.each([
  ["Provide GitHub profile", { kind: "link", link: "github" }],
  ["Other git hosting profile if no GitHub", { kind: "link", link: "github" }],
  ["GitLab or Bitbucket profile", { kind: "link", link: "github" }],
  ["Share your LinkedIn URL", { kind: "link", link: "linkedin" }],
  ["Portfolio of shipped work", { kind: "link", link: "site" }],
  ["Link to a personal website", { kind: "link", link: "site" }],
  ["Submit a cover letter", { kind: "instruction" }],
  ["Please include your CV", { kind: "instruction" }],
  ["Provide two references", { kind: "instruction" }],
  ["Resume", { kind: "instruction" }],
  ["Experience with GitHub Actions", { kind: "ask" }],
  ["Provide technical leadership", { kind: "ask" }],
])("%s is %o", (requirement, gap) => {
  expect(gapOf(requirement)).toMatchObject(gap)
})

test("a yes saves a plain statement about the user, and a no saves nothing", async () => {
  await asked(["Project experience using AWS", 2], ["Project experience using Firebase", 1])
  const [aws, firebase] = await openQuestions(2)
  await answerQuestion(aws.id, true)
  await answerQuestion(firebase.id, false)
  const facts = await query(
    `select c.text, c.collection from chunks c join documents d on d.id = c.document_id
     where d.origin = 'question'`,
  )
  expect(facts).toEqual([{ text: "Has used AWS in a project", collection: "other" }])
})

const saved = () =>
  query<{ text: string; retired: boolean }>(
    `select c.text, c.retired_at is not null as retired from chunks c
     join documents d on d.id = c.document_id where d.origin = 'question'`,
  )

test("a yes says what it saved, and Undo removes it and asks the question again", async () => {
  await asked(["Project experience using AWS", 2])
  const [aws] = await openQuestions(1)
  expect(await answerQuestion(aws.id, true)).toBe("Has used AWS in a project")
  expect(await saved()).toEqual([{ text: "Has used AWS in a project", retired: false }])

  await undoAnswer(aws.id)
  expect(await saved()).toEqual([])
  expect(await openQuestions(1)).toMatchObject([{ id: aws.id }])

  expect(await answerQuestion(aws.id, true)).toBe("Has used AWS in a project")
  expect(await saved()).toEqual([{ text: "Has used AWS in a project", retired: false }])
})

test("a no says nothing was saved", async () => {
  await asked(["Kubernetes", 1])
  const [kubernetes] = await openQuestions(1)
  expect(await answerQuestion(kubernetes.id, false)).toBeNull()
})

const vector = `[${new Array(768).fill(0.03).join(",")}]`
const reviewed = async (company: string, open: string[], searches: string[]) => {
  const [job] = await query<{ id: string }>(
    `insert into jobs (source, external_id, url, title, company, location, posting, embedding, review)
     values ('remotive', $1, $2, 'Engineer', $1, 'Remote', '{"description":"Build things."}', $3, $4)
     returning id`,
    [
      company,
      `https://example.com/${company}`,
      vector,
      { requirements: open.map((text) => ({ text, status: "open", evidence: [] })) },
    ],
  )
  for (const name of searches)
    await query(
      `with search as (
         insert into searches (name, criteria) values ($1, '{"titles":["Engineer"]}')
         on conflict (name) do update set name = excluded.name returning id)
       insert into matches (search_id, job_id) select id, $2 from search`,
      [name, job.id],
    )
}

test("a requirement counts the jobs that leave it open, once each, however many searches found them", async () => {
  await reviewed("Quillstack", ["Kubernetes"], ["Frontend", "Platform", "Remote"])
  await reviewed("Lumen", ["Kubernetes"], ["Frontend"])
  await refreshQuestions()
  expect(await openQuestions(3)).toMatchObject([{ requirement: "Kubernetes", askedBy: 2 }])
})

const known = async (...facts: string[]) => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: facts.join("\n"),
    facts,
  })
  await refreshMap()
}

test("an open question that two jobs ask, naming a term no node has, is an amber node in that term's cluster", async () => {
  await known("Deployed Node.js services with Docker")
  await asked(
    ["Production experience with Kubernetes", 3],
    ["Kubernetes", 2],
    ["Terraform", 1],
    ["Experience with Docker", 4],
    ["Ability to work across time zones", 5],
  )
  const nodes = await gapNodes()
  expect(nodes).toMatchObject([
    {
      key: "gap:kubernetes",
      name: "Kubernetes",
      cluster: "Infrastructure",
      questions: [
        {
          requirement: "Production experience with Kubernetes",
          askedBy: 3,
          question: "Have you used Kubernetes in production?",
        },
        { requirement: "Kubernetes", askedBy: 2, question: "Have you worked with Kubernetes?" },
      ],
    },
  ])
  expect(nodes).toHaveLength(1)
  expect(gapNodeJobs).toBe(2)

  const besideTheMap = await openQuestions(
    5,
    nodes.flatMap((node) => node.questions.map((one) => one.id)),
  )
  expect(besideTheMap.map((one) => one.requirement)).toEqual([
    "Ability to work across time zones",
    "Experience with Docker",
    "Terraform",
  ])
})

test("a term inside a longer one, a hidden node and a question that is not asked draw no amber node", async () => {
  await known("Built screens in Figma")
  await query("insert into map_names (key, hidden) values ('tool:figma', true)")
  await refreshMap()
  await asked(
    ["Experience with React Native", 2],
    ["Figma", 2],
    ["Provide GitHub profile", 4],
    ["Submit a cover letter", 4],
  )
  expect(await gapNodes()).toMatchObject([
    { key: "gap:react native", name: "React Native", cluster: "Mobile" },
  ])
})

test("one question naming two missing terms is drawn under each", async () => {
  await asked(["Experience with Kafka and Terraform", 2])
  expect((await gapNodes()).map((node) => node.key)).toEqual(["gap:kafka", "gap:terraform"])
})

test("a yes turns the amber node into an ordinary node on the next read, and a no removes it for good", async () => {
  await known("Deployed Node.js services with Docker")
  await asked(["Production experience with Kubernetes", 2], ["Terraform", 2])
  const [kubernetes, terraform] = await gapNodes()

  await answerQuestion(kubernetes.questions[0].id, true)
  await refreshMap()
  const [node] = await query<{ key: string; cluster: string }>(
    "select key, cluster from map_nodes where key = 'tool:kubernetes'",
  )
  expect(node).toEqual({ key: "tool:kubernetes", cluster: "Infrastructure" })
  expect((await gapNodes()).map((one) => one.key)).toEqual(["gap:terraform"])

  await answerQuestion(terraform.questions[0].id, false)
  await refreshQuestions()
  expect(await gapNodes()).toEqual([])
  expect(await query("select 1 from map_nodes where key = 'tool:terraform'")).toEqual([])
})

test("a chat message about the user naming a term nothing mentions becomes a question", async () => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Ran Docker images in production"],
  })
  await refreshMap()

  const one = await chat()
  expect(await askFromChat("I've used Terraform for years, and Docker too", one)).toEqual([
    "Terraform",
  ])
  expect(await askFromChat("My experience with Terraform is mostly modules", await chat())).toEqual(
    ["Terraform"],
  )
  await refreshQuestions()

  const [question] = await openQuestions(5)
  expect(question).toMatchObject({
    requirement: "Terraform",
    kind: "ask",
    question: "Have you worked with Terraform?",
    askedBy: 0,
    askedInChat: 2,
  })
  expect(whoAsks(question)).toBe("You mentioned it in a chat")
  expect(await gapNodes()).toEqual([])
  expect(await runSkill("ask_gaps", {}, { unattended: false })).toMatchObject({
    questions: [{ requirement: "Terraform", askedBy: 0, askedInChat: 2 }],
  })
})

test("a chat message not about the user, or naming what a fact or node already has, asks nothing", async () => {
  await ingest({
    collection: "other",
    origin: "you",
    name: "Added by you",
    content: "tf",
    facts: ["Wrote the Terraform modules for the staging estate"],
  })
  const one = await chat()
  expect(await askFromChat("What is Kubernetes?", one)).toEqual([])
  expect(await askFromChat("I know Terraform", one)).toEqual([])
  await refreshMap()
  await query("update chunks set retired_at = now()")
  expect(await askFromChat("I know Terraform", one)).toEqual([])
  expect(await openQuestions(5)).toEqual([])
})

test("a question jobs and a chat both ask counts both", async () => {
  await asked(["Terraform", 2])
  await askFromChat("I have used Terraform", await chat())
  const [question] = await openQuestions(5)
  expect(whoAsks(question)).toBe("2 jobs ask for it, and you mentioned it in a chat")
})

test("only the user's own sentences that name a term ask, never a posting they pasted", async () => {
  const one = await chat()
  expect(await askFromChat("What is Terraform? I am curious about it.", one)).toEqual([])
  const posting = [
    "Senior Platform Engineer at Northwind.",
    "You will own our Terraform modules and run Kafka in production.",
    ...Array.from(
      { length: 12 },
      (_, at) => `We ship platform work item ${at} with care every week.`,
    ),
    "My team will support you with Kubernetes.",
  ].join("\n")
  expect(await askFromChat(`I found this, is it a fit?\n\n${posting}`, one)).toEqual([])
  expect(await openQuestions(5)).toEqual([])
})

test("one chat counts once however often its turns are taken again, and a deleted chat stops counting", async () => {
  const one = await chat()
  const two = await chat()
  await askFromChat("I have used Terraform", one)
  await askFromChat("I have used Terraform", one)
  expect((await openQuestions(5))[0]).toMatchObject({ requirement: "Terraform", askedInChat: 1 })
  await askFromChat("I have used Terraform at work", two)
  expect((await openQuestions(5))[0]).toMatchObject({ askedInChat: 2 })
  await query("delete from threads where id = $1", [two])
  await query("delete from threads where id = $1", [one])
  expect(await openQuestions(5)).toEqual([])
})

test("a request, a short pasted posting in the employer's voice, or a message with a link asks nothing", async () => {
  const one = await chat()
  expect(await askFromChat("Write my cover letter around my Terraform work", one)).toEqual([])
  expect(
    await askFromChat(
      "Is this a fit? My team will run Kafka and Kubernetes with you on day one.",
      one,
    ),
  ).toEqual([])
  expect(
    await askFromChat("I've used Terraform, see https://jobs.example.com/platform-engineer", one),
  ).toEqual([])
  expect(await openQuestions(5)).toEqual([])
})

test("a posting pasted as one long line asks nothing, and nothing after a posting's heading or bullet is read", async () => {
  const one = await chat()
  const line = [
    "I found this, is it a fit?",
    "Join me and my team running Kafka and Kubernetes for a payments platform.",
    ...Array.from(
      { length: 12 },
      (_, at) => `We ship platform work item ${at} with care every week.`,
    ),
  ].join(" ")
  expect(line.length).toBeGreaterThan(600)
  expect(await askFromChat(line, one)).toEqual([])
  expect(
    await askFromChat("I've used Terraform.\nRequirements\n- I have used Kafka daily", one),
  ).toEqual(["Terraform"])
  expect(
    await askFromChat(
      "I've worked with Rust.\nWe are hiring.\nI have run Kubernetes clusters",
      one,
    ),
  ).toEqual(["Rust"])
})

test("every requirement the user's reviews left open is asked and saved as English", () => {
  const asked = Object.fromEntries(
    [
      "5+ years of experience",
      "Ability to quickly troubleshoot and fix issues",
      "Advanced English and Spanish proficiency (C1 - C2)",
      "Algorithms and data structures",
      "Assume leadership of new projects",
      "Based in Latin America",
      "Build reproducible environments and deterministic verifiers",
      "Codebase refactoring",
      "Debugging application codes",
      "Experience with large codebase refactoring and legacy modernization",
      "HTML, CSS, and JavaScript",
      "Improving front-end performance",
      "Minimum 3 years of Ruby on Rails",
      "At least 2 years of experience in Go",
      "Min. 4 years of React",
      "2-3 years of professional software engineering experience",
      "Project experience using AWS",
      "Proactively growing and expanding role",
      "Removing unnecessary coding, creating innovation",
      "Responsive design and cross-browser compatibility",
      "Ruby on Rails",
      "Time management and meeting project deadlines",
      "Troubleshooting interface software",
      "Write reference solutions",
      "Collaborate with designers",
      "Write clean, testable code",
      "Own features end to end",
    ].map((requirement) => {
      const gap = gapOf(requirement)
      return [requirement, gap.kind === "ask" ? [gap.question, gap.fact] : gap.kind]
    }),
  )
  expect(asked).toEqual({
    "5+ years of experience": ["Do you have 5+ years of experience?", "Has 5+ years of experience"],
    "Ability to quickly troubleshoot and fix issues": [
      "Can you quickly troubleshoot and fix issues?",
      "Can quickly troubleshoot and fix issues",
    ],
    "Advanced English and Spanish proficiency (C1 - C2)": [
      "Do you have advanced English and Spanish proficiency (C1 - C2)?",
      "Has advanced English and Spanish proficiency (C1 - C2)",
    ],
    "Algorithms and data structures": [
      "Do you have experience with algorithms and data structures?",
      "Has experience with algorithms and data structures",
    ],
    "Assume leadership of new projects": [
      "Can you assume leadership of new projects?",
      "Can assume leadership of new projects",
    ],
    "Based in Latin America": ["Are you based in Latin America?", "Is based in Latin America"],
    "Build reproducible environments and deterministic verifiers": [
      "Can you build reproducible environments and deterministic verifiers?",
      "Can build reproducible environments and deterministic verifiers",
    ],
    "Codebase refactoring": [
      "Do you have experience with codebase refactoring?",
      "Has experience with codebase refactoring",
    ],
    "Debugging application codes": [
      "Do you have experience debugging application codes?",
      "Has experience debugging application codes",
    ],
    "Experience with large codebase refactoring and legacy modernization": [
      "Have you worked with large codebase refactoring and legacy modernization?",
      "Has worked with large codebase refactoring and legacy modernization",
    ],
    "HTML, CSS, and JavaScript": [
      "Have you worked with HTML, CSS, and JavaScript?",
      "Has worked with HTML, CSS, and JavaScript",
    ],
    "Improving front-end performance": [
      "Do you have experience improving front-end performance?",
      "Has experience improving front-end performance",
    ],
    "Minimum 3 years of Ruby on Rails": [
      "Do you have 3 years of experience with Ruby on Rails?",
      "Has 3 years of experience with Ruby on Rails",
    ],
    "At least 2 years of experience in Go": [
      "Do you have 2 years of experience in Go?",
      "Has 2 years of experience in Go",
    ],
    "Min. 4 years of React": [
      "Do you have 4 years of experience with React?",
      "Has 4 years of experience with React",
    ],
    "2-3 years of professional software engineering experience": [
      "Do you have 2-3 years of experience with software engineering?",
      "Has 2-3 years of experience with software engineering",
    ],
    "Project experience using AWS": [
      "Have you used AWS in a project?",
      "Has used AWS in a project",
    ],
    "Proactively growing and expanding role": [
      "Do you have experience proactively growing and expanding role?",
      "Has experience proactively growing and expanding role",
    ],
    "Removing unnecessary coding, creating innovation": [
      "Do you have experience removing unnecessary coding, creating innovation?",
      "Has experience removing unnecessary coding, creating innovation",
    ],
    "Responsive design and cross-browser compatibility": [
      "Do you have experience with responsive design and cross-browser compatibility?",
      "Has experience with responsive design and cross-browser compatibility",
    ],
    "Ruby on Rails": ["Have you worked with Ruby on Rails?", "Has worked with Ruby on Rails"],
    "Time management and meeting project deadlines": [
      "Do you have experience with time management and meeting project deadlines?",
      "Has experience with time management and meeting project deadlines",
    ],
    "Troubleshooting interface software": [
      "Do you have experience troubleshooting interface software?",
      "Has experience troubleshooting interface software",
    ],
    "Write reference solutions": [
      "Can you write reference solutions?",
      "Can write reference solutions",
    ],
    "Collaborate with designers": [
      "Can you collaborate with designers?",
      "Can collaborate with designers",
    ],
    "Write clean, testable code": [
      "Can you write clean, testable code?",
      "Can write clean, testable code",
    ],
    "Own features end to end": ["Can you own features end to end?", "Can own features end to end"],
  })
})

test("a term is asked once: its years only after a yes to the plain question, and never after a no", async () => {
  await asked(["Minimum 3 years of Ruby on Rails", 2], ["Ruby on Rails", 1], ["Kubernetes", 1])
  const shown = async () => (await openQuestions(5)).map((one) => one.requirement).sort()

  expect(await shown()).toEqual(["Kubernetes", "Ruby on Rails"])

  const plain = (await openQuestions(5)).find((one) => one.requirement === "Ruby on Rails")!
  await answerQuestion(plain.id, true)
  expect(await shown()).toEqual(["Kubernetes", "Minimum 3 years of Ruby on Rails"])

  await undoAnswer(plain.id)
  await answerQuestion(plain.id, false)
  expect(await shown()).toEqual(["Kubernetes"])
})

test.each([
  [
    "Test automation",
    "Do you have experience with test automation?",
    "Has experience with test automation",
  ],
  [
    "Design systems experience",
    "Do you have experience with design systems?",
    "Has experience with design systems",
  ],
  ["Use of Kubernetes", "Have you used Kubernetes?", "Has used Kubernetes"],
  [
    "Work authorization in the US",
    "Are you authorized to work in the US?",
    "Is authorized to work in the US",
  ],
  [
    "Lead generation",
    "Do you have experience with lead generation?",
    "Has experience with lead generation",
  ],
  ["Support experience", "Do you have experience with support?", "Has experience with support"],
  ["Own transportation", "Do you have your own transportation?", "Has their own transportation"],
  [
    "Partner management",
    "Do you have experience with partner management?",
    "Has experience with partner management",
  ],
  [
    "Review of code",
    "Do you have experience with review of code?",
    "Has experience with review of code",
  ],
  [
    "Ruby on Rails experience",
    "Have you worked with Ruby on Rails?",
    "Has worked with Ruby on Rails",
  ],
  ["English proficiency", "Do you have English proficiency?", "Has English proficiency"],
  [
    "Lead a team of five engineers",
    "Can you lead a team of five engineers?",
    "Can lead a team of five engineers",
  ],
  ["Design scalable APIs", "Can you design scalable APIs?", "Can design scalable APIs"],
  [
    "Work closely with designers",
    "Can you work closely with designers?",
    "Can work closely with designers",
  ],
  ["Review pull requests", "Can you review pull requests?", "Can review pull requests"],
])("a noun that could be a verb, %s, is asked as %s", (requirement, question, fact) => {
  expect(gapOf(requirement)).toEqual({ kind: "ask", question, fact })
})

test("a term is asked once however its requirements word it", async () => {
  await asked(["Minimum 3 years of Ruby on Rails", 2], ["Ruby on Rails experience", 1])
  expect((await openQuestions(5)).map((one) => one.requirement)).toEqual([
    "Ruby on Rails experience",
  ])
})

test.each([
  [
    "Good spoken and written English communication skills",
    "Do you have good spoken and written English communication skills?",
    "Has good spoken and written English communication skills",
  ],
  [
    "Excellent communication skills",
    "Do you have excellent communication skills?",
    "Has excellent communication skills",
  ],
  [
    "Strong problem-solving skills",
    "Do you have strong problem-solving skills?",
    "Has strong problem-solving skills",
  ],
  [
    "Strong understanding of web performance",
    "Do you have a strong understanding of web performance?",
    "Has a strong understanding of web performance",
  ],
  ["Leadership skills", "Do you have leadership skills?", "Has leadership skills"],
  ["Python skills", "Do you have Python skills?", "Has Python skills"],
  ["Strong experience with React", "Have you worked with React?", "Has worked with React"],
])("a quality, %s, is asked as %s", (requirement, question, fact) => {
  expect(gapOf(requirement)).toEqual({ kind: "ask", question, fact })
})
