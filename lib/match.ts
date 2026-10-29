import "server-only"

import { z } from "zod"

import { keywordPlan, type KeywordPlan } from "@/lib/ats"
import { keywordSkillsFirst, rolesOf, workPlace } from "@/lib/ats-keywords"
import { checkClaims } from "@/lib/claims"
import { claimPassages, isConfidentialProject } from "@/lib/passages"
import { escapeRegExp, neutralizeTags } from "@/lib/text"
import {
  GeneratedDocsSchema,
  JudgementSchema,
  type Application,
  type ChunkKind,
  type ClaimCheck,
  type GeneratedDocs,
  type IndexedChunk,
  type JobPosting,
  type Judgement,
  type KnowledgeBase,
  type RequirementEvidence,
  type RetrievalHit,
  type Warnings,
  someWarnings,
} from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import { chunkTag, knowledgeBlock } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { jobText } from "@/lib/rag/retrieve"
import { requirementsFor, type JobRequirements } from "@/lib/requirements"
import { store } from "@/lib/store"
import { currentTask, fallible } from "@/lib/tasks/context"

const HITS_PER_REQUIREMENT = 3
const MAX_POOLED = 8

/** Facts that apply to every posting, whatever the search found: what the candidate wants and their rules. */
const ALWAYS_SHOWN: ChunkKind[] = ["preferences", "guidance"]
/** Past applications are not evidence of skill, and the always-shown kinds would only take a search slot. */
const NOT_SEARCHED: ChunkKind[] = ["history", ...ALWAYS_SHOWN]

type Evidence = {
  requirements: JobRequirements | undefined
  perRequirement: RequirementEvidence[]
  pooled: RetrievalHit[]
}

/**
 * Multi-query retrieval: each requirement the posting states becomes its own hybrid search, so a narrow
 * requirement ("WCAG 2.1") finds its one chunk instead of being drowned out by the posting's overall theme.
 * Every requirement's hits are kept, ordered by summed fused score; a cut across requirements would drop the
 * one chunk that answers a single requirement, such as a degree, in favor of chunks that loosely match many.
 * A posting without extracted requirements falls back to one search over its own text.
 */
async function gatherEvidence(
  job: JobPosting,
  jobVector: number[],
  runId?: string,
  warnings?: Warnings
): Promise<Evidence> {
  const requirements = (
    await fallible(
      "requirements",
      "requirements-missing",
      () => requirementsFor([job], runId),
      warnings
    )
  )?.get(job.id)
  if (!requirements?.requirements.length) {
    const hits = await store.search(jobVector, jobText(job, 4000), MAX_POOLED, {
      excludeKinds: NOT_SEARCHED,
    })
    return { requirements, perRequirement: [], pooled: hits }
  }
  const queries = requirements.requirements.map((r) => r.text)
  const vectors = await embed(queries, "RETRIEVAL_QUERY")
  const perRequirement = await Promise.all(
    requirements.requirements.map(async (r, i) => ({
      requirement: r.text,
      importance: r.importance,
      hits: await store.search(vectors[i], r.text, HITS_PER_REQUIREMENT, {
        excludeKinds: NOT_SEARCHED,
      }),
    }))
  )
  const pooled = new Map<string, RetrievalHit>()
  for (const { hits } of perRequirement) {
    for (const hit of hits) {
      const existing = pooled.get(hit.chunkId)
      pooled.set(
        hit.chunkId,
        existing ? { ...existing, fused: existing.fused + hit.fused } : hit
      )
    }
  }
  return {
    requirements,
    perRequirement,
    pooled: [...pooled.values()].sort((a, b) => b.fused - a.fused),
  }
}

/** Preferences and search rules always ride along so location, work authorization, and exclusions can veto a posting. */
function evidenceBlock(kb: KnowledgeBase, ids: string[]) {
  const byId = new Map(kb.chunks.map((c) => [c.id, c]))
  const chosen = ids
    .map((id) => byId.get(id))
    .filter((c): c is IndexedChunk => !!c)
  for (const c of kb.chunks) {
    if (ALWAYS_SHOWN.includes(c.kind) && !chosen.includes(c)) chosen.push(c)
  }
  return chosen.map(chunkTag).join("\n")
}

const STATUS_RULES = `Chunks marked status="inferred", "stale", or "conflict" are unverified: never state them as fact, and never count them alone as meeting a requirement.
Chunks of kind "guidance" are the candidate's own search rules (exclusions, eligibility, pay floors); apply them. Kind "history" records past applications; a company already applied to lowers the score, and the summary says so.`

/** Facts are stored in the third person ("Jordan led..."), and the writer copies that voice unless told otherwise. */
const VOICE = `The evidence describes the candidate in the third person; the documents never do. The cover letter speaks as the candidate, in the first person ("I built"). The resume uses implied first person: no pronouns and never the candidate's name. The summary reads like "Full-stack engineer who has led...", and each bullet starts with a verb, past tense, or present tense for a current role.`

/** Bullet shape from resume research: action, scope, result. The examples are generic on purpose. */
const BULLETS = `Each bullet is one achievement: an action verb, what was built or done, its scope (team size, users, apps, languages, volume), then its result when the chunk states one. Keep every number and outcome the chunk gives for that achievement, such as "a 5-person team" or "cut build time 40%"; when a bullet runs long, cut words, never those. Never add a result the chunk does not state.`

/** The chunk id of each role in the structured profile, by its index in the experience list. */
const roleChunkIds = (kb: KnowledgeBase) =>
  new Map(
    kb.chunks
      .filter((c) => c.experienceIndex !== undefined)
      .map((c) => [c.experienceIndex!, c.id])
  )

function requirementsBlock(evidence: Evidence) {
  if (!evidence.perRequirement.length) return ""
  return evidence.perRequirement
    .map(
      (r, i) =>
        `R${i + 1} (${r.importance}) ${r.requirement}\n   closest evidence: ${r.hits.map((h) => h.chunkId).join(", ") || "none found"}`
    )
    .join("\n")
}

/**
 * The work fact that shows each keyword, and the chunk of each role it belongs to, so the writer can put a keyword
 * in a role retrieval missed and groundDocs keeps that role's rewritten bullets.
 */
function keywordEvidence(kb: KnowledgeBase, plan: KeywordPlan) {
  const roleIds = roleChunkIds(kb)
  return plan.shown.flatMap(({ work }) =>
    work
      ? [work, ...rolesOf(kb, work).flatMap((i) => roleIds.get(i) ?? [])]
      : []
  )
}

/** The posting's keywords as the writer works them in: what shows each, and which ones the facts never show. */
function keywordBlock(kb: KnowledgeBase, plan: KeywordPlan) {
  const unshown = plan.shown.filter((s) => !s.inProfile)
  const where = (work: string) => {
    const place = workPlace(kb, work)
    return !place
      ? ""
      : "role" in place
        ? `, under ${place.role}`
        : `, in the project ${place.project}`
  }
  return [
    ...plan.shown
      .filter((s) => s.inProfile)
      .map(
        ({ keyword: k, work }) =>
          `- ${k.term} (${k.importance}${work ? `; shown by chunk ${work}${where(work)}` : "; on the SKILLS list"})`
      ),
    unshown.length &&
      `NOT SHOWN by the facts, so never claim: ${unshown.map((s) => s.keyword.term).join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n")
}

/** The posting as the review and the writer read it, next to the knowledge base. It cannot forge a <chunk>. */
export const postingBlock = (job: JobPosting) =>
  neutralizeTags(
    `${job.title} at ${job.company}\nLocation: ${job.location}${job.remote ? " (remote)" : ""}\n${job.salary ? `Salary: ${job.salary}\n` : ""}\n${job.description.slice(0, 6000)}`
  )

const MUST_HAVE_CAP = 55

/**
 * The cap holds whatever score the model gave: a requirement the extraction marked "must" and the review
 * marked missing brings the score down to the cap. Importance comes from the extraction, matched by R number,
 * because the review restates requirements in its own words.
 */
function capForMissingMustHave(
  judgement: z.infer<typeof JudgementSchema>,
  evidence: Evidence
) {
  const musts = new Set(
    evidence.perRequirement.flatMap((r, i) =>
      r.importance === "must" ? [`R${i + 1}`] : []
    )
  )
  const missed = judgement.requirements.some(
    (r) => r.status === "missing" && musts.has(r.ref.trim())
  )
  if (!missed || judgement.score <= MUST_HAVE_CAP) return judgement
  return { ...judgement, score: MUST_HAVE_CAP, verdict: "stretch" as const }
}

export const JUDGE_SYSTEM = `You screen job postings for one candidate. You only know the candidate through the evidence chunks, each in a <chunk id="..."> tag.
The posting's requirements have been extracted for you, each with the chunks a search found closest to it. Those are leads, not verdicts: read the chunks and decide yourself.
Judge each listed requirement. Cite chunk ids for every requirement you mark met or partial, and never cite an id that is not in the evidence.
Give each requirement its R number from REQUIREMENTS as ref.
A missing must-have (required years, a core skill, location or work authorization the candidate cannot meet) caps the score at ${MUST_HAVE_CAP}.
Calibrate: 85 and up is strong, 70 to 84 good, 50 to 69 a stretch, below 50 poor.
${STATUS_RULES}`

export async function judge(
  kb: KnowledgeBase,
  job: JobPosting,
  jobVector: number[],
  runId?: string
): Promise<Judgement> {
  const warnings: Warnings = {}
  const evidence = await gatherEvidence(job, jobVector, runId, warnings)
  const requirements = requirementsBlock(evidence)
  const { value, model, provider } = await generateJson(JudgementSchema, {
    purpose: "judge",
    runId,
    context: knowledgeBlock(kb),
    system: JUDGE_SYSTEM,
    parts: [
      {
        type: "text",
        text: `${requirements ? `REQUIREMENTS\n${requirements}\n\n` : ""}POSTING\n${postingBlock(job)}`,
      },
    ],
  })
  const known = new Set(kb.chunks.map((c) => c.id))
  const capped = capForMissingMustHave(value, evidence)
  return {
    ...capped,
    requirements: capped.requirements.map((r) => ({
      ...r,
      evidence: r.evidence.filter((id) => known.has(id)),
    })),
    retrieved: evidence.pooled,
    perRequirement: evidence.perRequirement,
    model,
    provider,
    warnings: someWarnings(warnings),
  }
}

/** The candidate in the resume schema's terms: each role's experienceIndex and chunk id, the projects, the skills. */
function candidateBlock(kb: KnowledgeBase) {
  const roleIds = roleChunkIds(kb)
  const roles = kb.profile.experience
    .map(
      (e, i) =>
        `experienceIndex ${i} = [${roleIds.get(i) ?? "no chunk"}] ${e.title} at ${e.company} (${e.start} to ${e.end})`
    )
    .join("\n")
  const projects = kb.profile.projects.map((p) => p.name).join(", ")
  const skills = kb.profile.skills.flatMap((g) => g.items).join(", ")
  return `CANDIDATE\n${kb.profile.name}, ${kb.profile.headline}\nRoles:\n${roles}\nProjects: ${projects || "none"}\nSKILLS: ${skills}`
}

const WRITER_SYSTEM = `You write a cover letter and tailor a resume for one candidate and one job.
Ground every sentence in the evidence chunks, each in a <chunk id="..."> tag. Report the ids you used in the citation fields only; never write ids or brackets inside the prose.
Rewrite resume bullets to lead with what this posting cares about, keeping every fact, number, and technology true to its source chunk. Do not invent employers, titles, dates, metrics, or skills.
${BULLETS}
Cover letter: specific to this company and role, confident and plain, no cliches such as "I am excited to apply" or "passionate", under 330 words. Address the posting's must-have requirements the evidence supports. The closing is only the sign-off phrase, such as "Sincerely,", without the name.
Resume: include every role. Pick 10 to 16 skills from the SKILLS list, most relevant to the posting first, copying each spelling exactly.
ATS KEYWORDS are the terms a keyword-matching ATS screens this posting for, each with the chunk that shows it. Work in every one, in the keyword's own words rather than a paraphrase, as ordinary lowercase words in a plain sentence: "Set up unit testing with Jest for the billing service", never "Built Unit Testing". Name it alongside what its chunk says, in a bullet under the role or project that chunk belongs to, and lead each role with the bullets that name keywords, since a crowded page prints only the first few. A must-have goes in a bullet as well as the skills; any keyword may also go in the summary or headline. Never write a keyword the facts do not show, and never stretch a chunk to fit one.
${VOICE}
${STATUS_RULES}`

/**
 * Draft, fact-check against the whole resume, and revise once with the specific unsupported claims. The draft
 * with fewer unsupported claims is kept, and what still fails is returned with it so the UI can flag it.
 */
export async function writeApplication(
  kb: KnowledgeBase,
  job: JobPosting,
  jobVector: number[],
  runId?: string,
  /** Where the application's warnings are kept: a step that fails adds its code, one that succeeds deletes it. */
  warnings?: Warnings
): Promise<{
  docs: GeneratedDocs
  evidence: string[]
  model: string
  claimCheck?: ClaimCheck
  /** The keyword support found before drafting, which scoring reuses. */
  keywordSupport?: Map<string, string>
}> {
  const task = currentTask()
  void task?.stage("evidence", "running", "Finding your evidence")
  // A failed keyword step costs the draft its keywords, not the draft; scoring tries again and clears the warning.
  const [evidence, plan] = await Promise.all([
    gatherEvidence(job, jobVector, runId, warnings),
    fallible(
      "evidence",
      "ats-missing",
      () => keywordPlan(kb, job, runId),
      warnings
    ),
  ])
  const ids = [
    ...new Set([
      ...evidence.pooled.map((h) => h.chunkId),
      ...(plan ? keywordEvidence(kb, plan) : []),
    ]),
  ]
  void task?.stage("evidence", "done", `${ids.length} facts`)
  const requirements = requirementsBlock(evidence)
  const keywords = plan ? keywordBlock(kb, plan) : ""
  // The candidate is the same for every posting, so it goes in the cached context; the evidence is retrieved per posting.
  const candidate = candidateBlock(kb)
  const chosen = `EVIDENCE\n${evidenceBlock(kb, ids)}`
  const brief = `${chosen}\n\n${requirements ? `REQUIREMENTS\n${requirements}\n\n` : ""}${keywords ? `ATS KEYWORDS\n${keywords}\n\n` : ""}POSTING\n${postingBlock(job)}`
  const finish = (docs: GeneratedDocs) =>
    plan ? keywordSkillsFirst(docs, plan.keywords) : docs

  const draft = async () => {
    const { value, model } = await generateJson(GeneratedDocsSchema, {
      purpose: "write",
      runId,
      context: candidate,
      system: WRITER_SYSTEM,
      parts: [{ type: "text", text: brief }],
    })
    return { docs: groundDocs(kb, value, job, new Set(ids)), model }
  }

  void task?.stage("draft", "running", "Writing the letter and resume")
  const first = await draft()
  void task?.stage("draft", "done", "Written")
  const check = await checkedClaims(kb, first.docs, runId, warnings)
  const keywordSupport = plan?.support
  if (!check)
    return {
      ...first,
      docs: finish(first.docs),
      evidence: ids,
      claimCheck: check,
      keywordSupport,
    }
  const fixed = await fixClaims(kb, first.docs, check, {
    job,
    candidate,
    evidence: chosen,
    known: new Set(ids),
    runId,
  })
  return {
    ...first,
    ...fixed,
    docs: finish(fixed.docs),
    evidence: ids,
    keywordSupport,
  }
}

/**
 * Rewrites only the passages the fact-check flagged, so a fix cannot disturb the rest of the documents, then
 * checks again. A revision can fix one claim and add others, so it only wins with fewer unsupported claims.
 */
export async function fixClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  check: ClaimCheck,
  {
    job,
    candidate,
    evidence,
    known,
    runId,
    scope = () => true,
  }: {
    job: JobPosting
    /** What the reviser may ground a correction in that is the same for every posting, so it stays cached. */
    candidate: string
    /** What else it may ground a correction in, chosen for this posting. */
    evidence?: string
    /** Chunk ids a citation may name. */
    known: Set<string>
    runId?: string
    /** The passage labels to fix and count; others stay as written. */
    scope?: (location: string) => boolean
  }
): Promise<{ docs: GeneratedDocs; claimCheck: ClaimCheck }> {
  const unchanged = { docs, claimCheck: check }
  const inScope = (c: ClaimCheck) =>
    c.unsupported.filter((u) => scope(u.location))
  const corrections = inScope(check)
  if (!corrections.length) return unchanged
  const flagged = new Set(corrections.map((c) => c.location))
  const passages = claimPassages(docs, kb).filter((p) =>
    flagged.has(p.location)
  )
  const task = currentTask()
  void task?.stage(
    "fix",
    "running",
    `Correcting ${corrections.length} unsupported ${corrections.length === 1 ? "claim" : "claims"}`
  )
  const revised = await generateJson(FixesSchema, {
    purpose: "revise",
    runId,
    context: candidate,
    system: REVISER_SYSTEM,
    parts: [
      {
        type: "text",
        text: `${evidence ? `${evidence}\n\n` : ""}PASSAGES\n${passages.map((p) => `[${p.location}] ${p.text}`).join("\n\n")}\n\nCORRECTIONS\n${corrections.map((c) => `- [${c.location}] "${c.claim}": ${c.reason}`).join("\n")}`,
      },
    ],
  }).then(
    ({ value }) =>
      groundDocs(
        kb,
        applyFixes(
          docs,
          value.fixes.filter((f) => flagged.has(f.location))
        ),
        job,
        known
      ),
    () => undefined
  )
  if (!revised) {
    void task?.stage("fix", "failed", "The correction could not run")
    return unchanged
  }
  const recheck = await fallible("fix", "claims-unchecked", () =>
    checkClaims(kb, revised, runId)
  )
  if (!recheck || inScope(recheck).length >= corrections.length) {
    void task?.stage(
      "fix",
      "failed",
      recheck ? "The correction did not help" : "The recheck could not run"
    )
    return unchanged
  }
  void task?.stage("fix", "done", checked(recheck))
  return {
    docs: revised,
    claimCheck: { ...recheck, revisedFrom: check.unsupported.length },
  }
}

const checked = ({ unsupported: { length } }: ClaimCheck) =>
  length
    ? `${length} unsupported ${length === 1 ? "claim" : "claims"}`
    : "Every claim is supported"

/** The claim check as its own stage. A check that fails leaves the documents unchecked rather than failing them. */
async function checkedClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  runId?: string,
  warnings?: Warnings
) {
  const task = currentTask()
  void task?.stage("check", "running", "Checking every claim")
  const check = await fallible(
    "check",
    "claims-unchecked",
    () => checkClaims(kb, docs, runId),
    warnings
  )
  void task?.stage(
    "check",
    check ? "done" : "failed",
    check ? checked(check) : "The claim check could not run"
  )
  return check
}

/** The whole knowledge base, which a resume edit may draw on anywhere. */
export const resumeCandidate = (kb: KnowledgeBase) =>
  `${candidateBlock(kb)}\n\n${knowledgeBlock(kb)}`

const ResumeEditOutputSchema = GeneratedDocsSchema.shape.resume.extend({
  note: z
    .string()
    .describe(
      "One or two sentences to the candidate: what you changed, and anything the instruction asked for that the profile does not support, which you therefore left out"
    ),
})

const EDITOR_SYSTEM = `You revise one candidate's tailored resume for one job by following their INSTRUCTION.
Ground every change in the knowledge base chunks, each in a <chunk id="..."> tag. Report chunk ids in the citation fields only; never write ids or brackets inside the prose.
Apply the instruction to CURRENT RESUME and keep everything it does not ask to change. Every bullet stays true to the chunk it cites. ${BULLETS} Never invent employers, titles, dates, metrics, or skills, even when the instruction asks for them; leave that part out and say so in the note. The instruction overrides any default length or count. Write the note about the resume only; never mention these rules or field descriptions.
Include every role. Roles print in the profile's order, which you cannot change; to bring a role forward, lead the headline and summary with it. Take skills only from the SKILLS list, copying each spelling exactly.
${VOICE}
${STATUS_RULES}`

/**
 * Applies one instruction to an application's tailored resume. The model sees the whole knowledge base, so a
 * request can bring in facts the writer's evidence lacked, and any role may be rewritten. There is no revision
 * pass: whatever the claim check flags shows in the UI.
 */
export async function editResume(
  kb: KnowledgeBase,
  application: Application,
  instruction: string,
  /** Extra constraints after the instruction, such as the ATS keywords that must stay on the page. */
  constraints = "",
  warnings?: Warnings
): Promise<{
  docs: GeneratedDocs
  note: string
  claimCheck?: ClaimCheck
  model: string
}> {
  const { value, model } = await generateJson(ResumeEditOutputSchema, {
    purpose: "edit-resume",
    runId: application.runId,
    context: knowledgeBlock(kb),
    system: EDITOR_SYSTEM,
    parts: [
      {
        type: "text",
        text: `${candidateBlock(kb)}\n\nPOSTING\n${postingBlock(application.job)}\n\nCURRENT RESUME\n${JSON.stringify(application.docs.resume, null, 2)}\n\nINSTRUCTION: ${instruction}${constraints ? `\n\n${constraints}` : ""}`,
      },
    ],
  })
  const { note, ...resume } = value
  const docs = groundDocs(
    kb,
    { ...application.docs, resume },
    application.job,
    new Set(kb.chunks.map((c) => c.id))
  )
  const claimCheck = await checkedClaims(kb, docs, application.runId, warnings)
  return { docs, note, claimCheck, model }
}

const FixesSchema = z.object({
  fixes: z.array(
    z.object({
      location: z
        .string()
        .describe("The passage label, such as P2, S, or B0.1"),
      text: z
        .string()
        .describe(
          "The whole passage with every unsupported claim removed or corrected; empty to drop the passage"
        ),
    })
  ),
})

const REVISER_SYSTEM = `You correct a candidate's application documents after a fact-check. For each listed passage, remove every claim named in CORRECTIONS or reword it to what the evidence chunks actually show, and keep the rest of the passage as written.
Never add a claim that is not already in the passage, except a number a correction says was left out: put it back as its source states it. Never write chunk ids or brackets in the text.
${VOICE}
${STATUS_RULES}`

/**
 * Replaces passages by their claim-check labels: P1 is the first letter paragraph, S the summary, H the headline,
 * B0.1 a bullet.
 */
function applyFixes(
  docs: GeneratedDocs,
  fixes: z.infer<typeof FixesSchema>["fixes"]
): GeneratedDocs {
  const text = new Map(fixes.map((f) => [f.location, f.text.trim()]))
  const keep = (location: string) => text.get(location) !== ""
  return {
    ...docs,
    coverLetter: {
      ...docs.coverLetter,
      paragraphs: docs.coverLetter.paragraphs
        .map((p, i) => ({
          ...p,
          text: text.get(`P${i + 1}`) ?? p.text,
          location: `P${i + 1}`,
        }))
        .filter((p) => keep(p.location))
        .map(({ location: _, ...p }) => p),
    },
    resume: {
      ...docs.resume,
      headline: text.get("H") || docs.resume.headline,
      summary: text.get("S") || docs.resume.summary,
      experience: docs.resume.experience.map((role) => ({
        ...role,
        bullets: role.bullets
          .map((b, i) => ({
            ...b,
            text: text.get(`B${role.experienceIndex}.${i}`) ?? b.text,
            location: `B${role.experienceIndex}.${i}`,
          }))
          .filter((b) => keep(b.location))
          .map(({ location: _, ...b }) => b),
      })),
    },
  }
}

const MAX_RESUME_SKILLS = 16
const skillKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, "")
const INLINE_CITATION = /\s*\[[\w-]+(?:,\s*[\w-]+)*\]/g

/** Pulls stray "[exp-0, summary]" tags out of prose and returns them as citations. */
function splitCitations(text: string, known: Set<string>) {
  const found = [...text.matchAll(INLINE_CITATION)].flatMap((m) =>
    m[0].replace(/[[\]\s]/g, "").split(",")
  )
  return {
    text: text.replace(INLINE_CITATION, "").trim(),
    citations: found.filter((id) => known.has(id)),
  }
}

/**
 * Enforces grounding after generation: strips citation tags from prose, drops citations to unknown chunks,
 * skills absent from the profile, roles that do not exist, and confidential projects. A role keeps rewritten
 * bullets only when its chunk was in the evidence the model saw; every other role keeps its original bullets, so
 * the tailored resume never hides or invents work history. Profile skills the posting names are added after the model's picks, and
 * the candidate's name is stripped from the sign-off because the PDF prints it below.
 */
function groundDocs(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  job: JobPosting,
  evidence: Set<string>
): GeneratedDocs {
  const known = new Set(kb.chunks.map((c) => c.id))
  const clean = (text: string) => splitCitations(text, known).text
  const roleIds = roleChunkIds(kb)

  const experience = kb.profile.experience.map((role, i) => {
    const roleId = roleIds.get(i) ?? ""
    const tailored = evidence.has(roleId)
      ? docs.resume.experience.find((e) => e.experienceIndex === i)
      : undefined
    const bullets = tailored?.bullets.filter((b) => b.text.trim()) ?? []
    return {
      experienceIndex: i,
      ...(roleId && { roleId }),
      bullets: bullets.length
        ? bullets.map((b) => ({
            text: clean(b.text),
            citation: known.has(b.citation) ? b.citation : roleId,
          }))
        : role.bullets.map((text) => ({ text, citation: roleId })),
    }
  })

  const profileSkills = kb.profile.skills.flatMap((g) => g.items)
  const byKey = new Map(profileSkills.map((s) => [skillKey(s), s]))
  const posting =
    `${job.title} ${job.tags.join(" ")} ${job.description}`.toLowerCase()
  const picked = docs.resume.skills
    .map((s) => byKey.get(skillKey(s)))
    .filter((s): s is string => !!s)
  // Whole words only, so "Go" does not match "Google" and "Java" does not match "JavaScript".
  const inPosting = (s: string) =>
    skillKey(s).length > 1 &&
    new RegExp(
      `(^|[^a-z0-9+#])${escapeRegExp(s.trim().toLowerCase())}([^a-z0-9+#]|$)`
    ).test(posting)
  const mentioned = profileSkills.filter(inPosting)
  // A crowded page prints as few as 10 skills, so the ones the posting names go first and survive the cut.
  const skills = [
    ...new Set([...picked.filter(inPosting), ...mentioned, ...picked]),
  ].slice(0, MAX_RESUME_SKILLS)

  // A confidential project prints by name in the Projects section, which no prose fix can reach.
  const confidential = isConfidentialProject(kb)
  const projectNames = new Set(
    kb.profile.projects.map((p) => p.name).filter((n) => !confidential(n))
  )
  const signOff = docs.coverLetter.closing.replace(
    new RegExp(`\\s*${escapeRegExp(kb.profile.name)}\\s*$`),
    ""
  )
  return {
    ...docs,
    coverLetter: {
      greeting: docs.coverLetter.greeting,
      paragraphs: docs.coverLetter.paragraphs.map((p) => {
        const split = splitCitations(p.text, known)
        return {
          text: split.text,
          citations: [
            ...new Set([
              ...p.citations.filter((id) => known.has(id)),
              ...split.citations,
            ]),
          ],
        }
      }),
      closing: signOff.trim() || "Sincerely,",
    },
    resume: {
      ...docs.resume,
      summary: clean(docs.resume.summary),
      skills,
      experience,
      projectNames: docs.resume.projectNames.filter((n) => projectNames.has(n)),
    },
  }
}
