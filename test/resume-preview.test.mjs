import assert from "node:assert/strict"
import { test } from "node:test"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { extractText } from "unpdf"

import { ResumeSheet } from "@/components/resume-preview"
import { renderResume } from "@/lib/pdf/documents"
import { onePageLadder } from "@/lib/pdf/fit"
import { tailoredResume } from "@/lib/resume-content"

const kb = {
  profile: {
    name: "Jordan Rivera",
    headline: "Frontend engineer",
    email: "jordan@example.com",
    phone: "",
    location: "Austin, TX",
    links: [{ url: "https://code.jordanrivera.example/jordan/" }, { url: "javascript:alert(1)" }],
    summary: "",
    experience: [
      { title: "Senior Frontend Engineer", company: "Ledgerly", location: "Remote", start: "2022", end: "Present", bullets: [] },
      { title: "Frontend Engineer", company: "Brightpath", location: "", start: "2019", end: "2022", bullets: [] },
    ],
    projects: [
      { name: "Queue Lens", description: "A dashboard for job queues.\n- Streams 10k events a second", tech: ["React", "WebSockets"] },
      { name: "Second Project", description: "Another one.", tech: [] },
      { name: "Third Project", description: "And a third.", tech: [] },
    ],
    education: [{ degree: "BSc Computer Science", school: "UT Austin", start: "2015", end: "2019" }],
    certifications: [],
    skills: [],
  },
  chunks: [
    { id: "exp-ledgerly", kind: "experience", title: "Senior Frontend Engineer at Ledgerly", text: "", experienceIndex: 0 },
    { id: "exp-brightpath", kind: "experience", title: "Frontend Engineer at Brightpath", text: "", experienceIndex: 1 },
  ],
}

const bullets = (role, n) => Array.from({ length: n }, (_, i) => ({ text: `${role} bullet number ${i + 1}`, citation: "" }))

const application = {
  job: { company: "Acme" },
  docs: {
    resume: {
      headline: "Frontend engineer for billing products",
      summary: "Six years building React and TypeScript apps.",
      skills: Array.from({ length: 20 }, (_, i) => `Skill${i + 1}`),
      experience: [
        { roleId: "exp-ledgerly", experienceIndex: 0, bullets: bullets("Ledgerly", 6) },
        { roleId: "exp-brightpath", experienceIndex: 1, bullets: bullets("Brightpath", 2) },
        { roleId: "exp-retired", experienceIndex: 5, bullets: bullets("Retired", 1) },
      ],
      projectNames: ["Queue Lens", "Second Project", "Third Project"],
    },
  },
}

test("the preview holds what one rung of the fit ladder prints, and no more", () => {
  const fit = onePageLadder.at(-1)
  const resume = tailoredResume(kb, application, fit)
  assert.equal(resume.skills.length, fit.skills)
  assert.deepEqual(
    resume.experience.map((r) => r.bullets.length),
    [fit.bullets, 2],
    "a retired role is left out, and each role keeps at most the rung's bullets"
  )
  assert.equal(resume.projects.length, fit.projects)
  assert.equal(resume.experience[0].meta, "Remote  ·  2022 to Present")
  assert.deepEqual(resume.links, [{ href: "https://code.jordanrivera.example/jordan/", label: "code.jordanrivera.example/jordan" }], "an unsafe link is dropped")
})

test("every line the preview shows is in the PDF that gets sent", async () => {
  const { buffer, level } = await renderResume(kb, application)
  const resume = tailoredResume(kb, application, onePageLadder[level])
  const pdf = (await extractText(new Uint8Array(buffer), { mergePages: true })).text.replace(/\s+/g, " ")
  const html = renderToStaticMarkup(createElement(ResumeSheet, { resume }))
  const lines = [
    resume.name,
    resume.summary,
    ...resume.skills,
    ...resume.experience.flatMap((r) => [r.title, ...r.bullets]),
    ...resume.projects.flatMap((p) => [p.name, ...p.bullets]),
    ...resume.education.map((e) => e.degree),
  ]
  for (const line of lines) {
    assert.ok(pdf.includes(line), `the PDF prints "${line}"`)
    assert.ok(html.includes(line), `the preview shows "${line}"`)
  }
  assert.ok(!html.includes("Retired bullet"), "a role the PDF leaves out is not previewed")
})
