# Round 2 · Stage 6: Comprehension test — #85 (revised)

Reviewer: egm-comprehension (completed). It read the persona and the target only. FeatureRange is lines 1-140; DetailedRange is lines 141-411.

**What this proposes**

The document plans a throwaway prototype for issue #85. It builds a "profile map" of what Provenfit knows about the user. The map has nodes for skills, tools, projects, roles, certifications and personal details, edges between them, short "gists" that are facts copied as written, and cluster summaries. Before each model call, the map would choose which facts to send by matching the message or job requirement against node names and spellings.

The prototype first measures cheap fixes that need no map: sending each fact once, tuned limits, a shorter history and cache marks. A gate then decides whether routing through the map is worth paid model runs. It passes if facts are 15% or more of input characters, or if under 90% of needed facts arrive. The prototype compares two ways of building the map: a deterministic build with no model, which #86 will ship, and a build by a fast-tier model. An optional model layer can also rewrite the summaries.

Everything runs against a frozen copy of the database. Labels written by an agent are used for grading, and the user spot-checks a sample. Every reported number comes from a held-out half of the eval set. The output is a report on master that answers 11 questions for #86. The code branch is kept and never merged.

**How the existing system works, per this document**

Chat sends 6 retrieved facts each round, plus the instructions, the tools and up to 20 history messages. A turn can take up to 6 rounds. Each `retrieve` the model calls adds a round with 8 more facts. `review_job` sends 4 facts for each of up to 8 requirements, often with duplicates. The resume, cover letter and CV writers send 40, 40 or 80 facts, retrieved on the first 2,000 characters of the posting. `check_claims` repeats the cited facts under every line.

The user's gateway never reads a cached prompt back, so every round pays for the whole prompt again. `retrieve` is SQL over `chunks` and `documents` and scores by rank alone. `converse` records all of a turn's rounds as one `model_calls` row. `reviewPosting` re-reads a posting's requirements with a model on every run.

## Findings (0 🔴, 5 🟡, 9 🟢)

| ID       | Sev | Lines                  | Finding                                                                                                                                                                                                                                  |
| -------- | --- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2-CO-1  | 🟡  | 74, 66-69              | **How certification nodes are found is unclear.** "A certification is a list entry marked as one" could mean the technology list or a certifications section in a resume.                                                                |
| R2-CO-2  | 🟡  | 58-89 vs 256           | **The number of builds is unclear.** "Build it both ways, with and without the model layer" could mean two builds or four. Report item 6 needs broad questions graded both with and without the layer. Name each build or configuration. |
| R2-CO-3  | 🟡  | 80, 233-234 vs 170-201 | **"Label" has two meanings.** It means the eval labels, and also the fact ids in a prompt ("F1 to F20", "listing the labels it was offered"). Rename one, for example "fact tags".                                                       |
| R2-CO-4  | 🟡  | 102-103                | **"On the existing labels only" is unexplained.** It could mean "graded in code only, never run with the model" or "no new labels are written". This decides whether techniques 5 and 6 can reach the paid shortlist.                    |
| R2-CO-5  | 🟡  | 135                    | **"The local model" isn't named.** No embedding model is named, linked or deferred to ARCHITECTURE.md, and choosing one is a follow-up (120, 387).                                                                                       |
| R2-CO-6  | 🟢  | 111, 114, 126, 131-137 | **Lines 1-140 use terms defined only later.** "Labelled turns" and "labelled repeats", "spend cap", "the copied `messages`" and "a frozen copy" are defined further down; "task traces" is never defined.                                |
| R2-CO-7  | 🟢  | 52                     | "A category from the list" comes before the list is introduced at line 66.                                                                                                                                                               |
| R2-CO-8  | 🟢  | 98                     | "The writers" is defined only at line 213.                                                                                                                                                                                               |
| R2-CO-9  | 🟢  | 84                     | `ungrounded` has no file path or description, unlike `mentions` and `stated`.                                                                                                                                                            |
| R2-CO-10 | 🟢  | 143                    | pstack is neither defined nor linked. The sentence's own gloss is enough to follow the plan.                                                                                                                                             |
| R2-CO-11 | 🟢  | various                | **Project terms neither defined nor deferred:** named call, callables/`chatTools`, collection (which the snapshot counts depend on), `replaces`, `!queued`, gateway notice, the worker, `context`.                                       |
| R2-CO-12 | 🟢  | 63, 72-75              | Document kinds (`github`, `resume`, `profile`) and how a fact relates to its document are used without definition.                                                                                                                       |
| R2-CO-13 | 🟢  | 172 vs 173, 211-212    | "From the facts alone" really means "without any map output". The labeller also gets conversations, postings and the stored reviews.                                                                                                     |
| R2-CO-14 | 🟢  | 102                    | "If the user is asked about" is ungrammatical; it probably means "if the message turns out to ask about the user".                                                                                                                       |

Verdict: no Blockers; I could paraphrase both ranges. Compared with round 1, the undefined-terms cluster is mostly gone, because line 17 now defers facts, tiers, gateways, learnings and the approval rule to ARCHITECTURE.md.
