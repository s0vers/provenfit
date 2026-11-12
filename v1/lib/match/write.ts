import "server-only"

import { keywordSkillsFirst, rolesOf, workPlace } from "@/lib/ats-keywords"
import { keywordPlan, type KeywordPlan } from "@/lib/ats"
import {
  GeneratedDocsSchema,
  type ClaimCheck,
  type GeneratedDocs,
  type JobPosting,
  type KnowledgeBase,
  type Warnings,
} from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import {
  evidenceBlock,
  gatherEvidence,
  requirementsBlock,
} from "@/lib/match/evidence"
import { checkedClaims, fixClaims } from "@/lib/match/fact-check"
import { groundDocs } from "@/lib/match/ground"
import {
  BULLETS,
  candidateBlock,
  postingBlock,
  roleChunkIds,
  STATUS_RULES,
  VOICE,
} from "@/lib/match/prompts"
import { withModelSlot } from "@/lib/match/slots"
import { currentTask, fallible } from "@/lib/tasks/context"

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

/**
 * Draft, fact-check against the whole resume, and revise once with the specific unsupported claims. The draft
 * with fewer unsupported claims is kept, and what still fails is returned with it so the UI can flag it. It runs in
 * a shared model slot.
 */
export const writeApplication = (...args: Parameters<typeof write>) =>
  withModelSlot(() => write(...args))

async function write(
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
