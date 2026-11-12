import "server-only"

import { z } from "zod"

import {
  GeneratedDocsSchema,
  type Application,
  type ClaimCheck,
  type GeneratedDocs,
  type KnowledgeBase,
  type Warnings,
} from "@/lib/domain"
import { knowledgeBlock } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { checkedClaims } from "@/lib/match/fact-check"
import { groundDocs } from "@/lib/match/ground"
import {
  BULLETS,
  candidateBlock,
  postingBlock,
  STATUS_RULES,
  VOICE,
} from "@/lib/match/prompts"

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
