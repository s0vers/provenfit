# Stage 6: Comprehension test — #85 profile map prototype

Reviewer: egm-comprehension (completed). Read the persona and the target only. FeatureRange 1-88, DetailedRange 89-127.

**What this proposes**

The document proposes a throwaway prototype for issue #85. It builds a "profile map": a graph of what Provenfit knows about the user. Nodes are skills, tools, projects, roles, certifications and personal details. Each node has a name, other spellings, a one-line gist and links back to its source facts. The map sits in front of retrieval and decides whether a turn or step needs facts, and which ones. It does this with six inference-time techniques: graph routing, layered summaries, skipping retrieval, carrying a follow-up's subject forward, checking retrieval, and compression. The prototype also compares embedding models and rerankers on the user's own labelled data, adds signals that improve retrieval with use, and adds caching of tool results and earlier answers across chats. It measures all of this against today's code and a set of "cheap fixes", using a local snapshot of the user's real data. The output is a report recommending what #86 should ship.

**How the existing system works, per this document**

Chat sends 6 retrieved facts, the last 20 messages, instructions and the tool list on every round. A turn can take up to 6 rounds, and each `retrieve` tool call adds a round. Skills such as `review_job`, the resume, cover letter and CV writers, and `check_claims` send 32 to 80 facts each, often repeated. Skill instructions are never cache-marked. Facts are embedded with `nomic-embed-text-v1.5` through `@huggingface/transformers` and stored in a 768-dimension column. Today there are 111 facts and 881 jobs in a Docker database. Repeated tool calls are reused only within one turn. Retrieval appears to already rank by "meaning" and "words" (line 69), but the document never says so directly.

## Findings

| ID    | Sev | Lines            | Finding                                                                                                                                                                                       |
| ----- | --- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CO-1  | 🟡  | 101-107, 124     | "Measure, in three steps" heads five numbered steps; "Done when" asks for "the three steps' numbers". Unclear whether steps 4 and 5 are in scope.                                             |
| CO-2  | 🟡  | 91               | "pstack's Prototype playbook" is not defined or linked; the whole section depends on it.                                                                                                      |
| CO-3  | 🟡  | 7, 23-26         | "Facts", the core unit, are never defined; nor is Provenfit. `replaces`, "fact ids change on edit", `afterFactsChanged`, `afterFactRetired` appear without the fact lifecycle they belong to. |
| CO-4  | 🟡  | 25               | `stated` and `ungrounded` are named without description; "the grounding check" does not say which of the two it means, so the reason for preferring `stated` is hard to follow.               |
| CO-5  | 🟡  | 105 vs 24, 30-35 | "The fast tier" is undefined. The no-model build is unexplained: nodes need gists (line 24) and summaries need model calls (line 35), so it is unclear whether the no-model build drops them. |
| CO-6  | 🟡  | 43, 71           | `ats_check`, `pick_jobs`, `ask_gaps` used without saying what they do.                                                                                                                        |
| CO-7  | 🟡  | 69               | "A fourth ranked list beside meaning, words and the map" assumes an undescribed multi-list fusion; nothing says the map is a ranked list.                                                     |
| CO-8  | 🟡  | 75               | "Approval follows the product rule" points to a rule not stated or linked.                                                                                                                    |
| CO-9  | 🟡  | 96               | "Labels are written by the agent": which agent is unsaid, and it matters for trusting the numbers.                                                                                            |
| CO-10 | 🟢  | 13               | "Nothing is cached through a gateway": which gateway, and why it matters, is unsaid.                                                                                                          |
| CO-11 | 🟢  | 23               | Placeholders / `[ADDRESS]` assume an unexplained redaction mechanism.                                                                                                                         |
| CO-12 | 🟢  | 35               | "The Memory page's summary in #86" is undescribed.                                                                                                                                            |
| CO-13 | 🟢  | 78               | "Like learnings" uses an undefined product concept.                                                                                                                                           |
| CO-14 | 🟢  | 99               | `model_calls` not said to be a table.                                                                                                                                                         |
| CO-15 | 🟢  | 3, 84            | #82 and the series #82-#88 lack context.                                                                                                                                                      |
| CO-16 | 🟢  | 7, 47            | "Each step" used before #87 explains that turns run as steps.                                                                                                                                 |
| CO-17 | 🟢  | 39, 43           | "The writers" never defined outright.                                                                                                                                                         |
| CO-18 | 🟢  | 62               | "A fixed 6, 8 or 40": 8 appears nowhere in the token table (6, 32, 40, 80).                                                                                                                   |
| CO-19 | 🟢  | 41               | "It must fit": unclear whether outline, `recall` or both; whether 6,500 chars / 22 tools are today's values or hard limits.                                                                   |
| CO-20 | 🟢  | 57               | "The column stays the same" assumes a known 768-dim column.                                                                                                                                   |
| CO-21 | 🟢  | 97               | "Offers every fact to every requirement on purpose, so a variant goes through routing" reads as if the existing eval routes.                                                                  |

Verdict: every section can be paraphrased, so no Blockers. Main problems: the step-count mismatch (CO-1) and the undefined no-model build (CO-5), plus a cluster of undefined project terms.

Note from the orchestrator: the doc is written for readers who know the codebase (ARCHITECTURE.md defines facts, learnings, tiers, gateways, `ask_gaps` and the product rule). CO-3, CO-6, CO-8, CO-10 to CO-14 are largely resolved by linking ARCHITECTURE.md rather than restating it.
