# Stage 7: Critic Review report

Target: `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`, FeatureRange 1-71.
Reviewers: `egm-design` (feature-spec-standard, completed), `egm-structural` (feature-spec-standard, completed), `egm-style` (persona rules, completed). Direct dispatch, one round, no fixes applied (review-only run).

Totals: 2 Blockers (the same missing section, raised by two reviewers), 20 Major, 23 Nit before deduplication.

## Design Critic (DC)

Verdict: changes needed. The problem statement (L5-15) is clear and the four versions meet the Alternatives Rule. Beyond the context files it also read lib/ai/generate.ts, test/prompt-size.test.ts, lib/skills/index.ts and package.json.

- **DC-1 🔴 Blocker, whole doc: no Risks & Limits section.** Needed at least for: the cap cutting the run short, cost skew from stored results, privacy of recordings, side effects of re-running a step, the 6-round cap, the tool-count test cap, and dependence on #85's throwaway branch.
- **DC-2 🟡 Major, L7, L55-64, L68-70: "better" undefined; no measure of answer quality.** All metrics are cost, tokens, rounds, time and screenshots. Nothing checks that a resumed turn reaches the same outcome as a re-run, that version 3's narrowed context still answers correctly, or that the plan matches what the turn did. #85 measured missing-fact answers; #87 has no equivalent. Label each scripted conversation's expected outcome (skills, jobIds, final card), score versions against it, and state thresholds for #88.
- **DC-3 🟡 Major, L57-61 vs ARCHITECTURE.md "Spending once": stored results skew cost.** `review_job` and `build_resume` are paid on the first version run and nearly free after. State how each run starts from the same state, or report skill cost apart from chat-loop cost.
- **DC-4 🟡 Major, L66, L57-64: the $3 cap is not reconciled with the matrix.** About 7 variants × 5 conversations, plus failure, resume and re-run each, plus two 10-turn runs. `review_job` runs on the smart tier (Opus 5.5 at $4/$20 per Mtok, lib/ai/prices.ts); nothing is cached through the gateway (generate.ts L278-279). Totals plausibly exceed $3. n=1 per cell leaves variance unmeasured. Estimate per cell, order cells by need, state repetitions, and say what the report concludes if the cap stops it.
- **DC-5 🟡 Major, L20, L22: the plan tool pushes against the 6-round cap and the tool-count test.** The flagship conversation needs at least five sequential rounds; a first `plan` call plus updates can exceed `stepCountIs(6)` (generate.ts L229), making version 2 look worse for an unrelated reason. Each plan round re-sends uncached instructions and tools. The conversation exposes 4 chat tools + 18 skills = 22, exactly the cap in test/prompt-size.test.ts L19-21; `plan` breaks it (as may #85's `recall`). State whether `maxRounds` is raised, whether plan updates ride with other calls, count plan rounds separately, and acknowledge the cap.
- **DC-6 🟡 Major, L22, L39-46: version 4 alone and version 1 have no steps to resume from.** Define a "step" per version (plan item, or tool call when there is no plan) and how resume works without a plan, or exclude those versions from resume metrics.
- **DC-7 🟡 Major, L30-37: "full history, thinking included" needs an unstated architecture change.** `converse` sends one `prompt` string (generate.ts L289) and reply.ts flattens history to text. Full history needs provider-native message arrays; Anthropic needs interleaved thinking blocks passed back unchanged with signatures, so text from `updates` or `summarized` cannot be replayed as thinking. Say what is stored to replay thinking, where, and how placeholder hiding applies to it.
- **DC-8 🟡 Major, L35-37, L63: the history result is decided before it runs.** On a gateway that never reads cache, full history can only cost more. "Full history where cache reads work" rests on no measurement. Measure a direct provider or limit the recommendation to the gateway and leave the rest open for #88.
- **DC-9 🟡 Major, L44-45, L50-53; tasks.ts L72-85: resume under-specified.** When the trace is written (every step change, or only at finish, which leaves nothing after a restart); which earlier task the new one reads; side effects of a partly failed step (facts from `import_document`, a learning, a stage, saved postings) applied twice because the `answered` map lives in memory for one turn (reply.ts L166); ids lost from short accounts (jobId from `pick_jobs` for `review_job`); who writes a tool's account.
- **DC-10 🟡 Major, L43; 0001-initial.ts L144: waiting for Go does not fit the task model.** `tasks.state` allows queued, running, done, failed, cancelled. A running task waiting on Go locks the thread and is failed by a restart; a finished one means Go starts a resumed task. How step costs are estimated before they run, and how scripted runs click Go, are not stated.
- **DC-11 🟡 Major, L24, L53; #85 L91, L99, L126: depends on #85 code that may exist only on a throwaway branch.** Name the base branch or include building the per-round records here.
- **DC-12 🟡 Major, L64, L70: privacy of recordings and screenshots.** They show the user's real facts and jobs. #85 L95 keeps personal data local and git-ignored and commits only numbers. Adopt that rule or record against a synthetic profile (AGENTS.md: their data stays on their machine).
- **DC-13 🟢 Nit, L21:** version 3 does not say who picks each step's context or how outputs pass between steps.
- **DC-14 🟢 Nit:** no Goals/Non-goals; skill-internal progress, unattended daily tasks, and the change to ARCHITECTURE.md's "Replies" (steps in memory) are unaddressed.
- **DC-15 🟢 Nit, L51:** one line on why `tasks.trace` over step rows in `messages` or a new table.
- **DC-16 🟢 Nit, L60:** name the failure injection points (mid-skill, mid-stream, between rounds, simulated restart).

Checked accurate: L12 (one merged reasoning block, reply.ts L224-227), L13, L14. The `updates` beta header is unverified but L28's check covers it.

## Structural (ST)

Structure: H1, then H2s Why, Today, The four versions compared, What the user sees, Design, Measured, Done when; two H3s under "four versions". No skipped levels. Used #85 as house template.

- **ST-1 🔴 Blocker, whole doc: no Risks & Mitigations section.** Scattered: L28 fallback, L66 cap, L35 cache. Not covered: personal data in recordings (#85 L95 keeps them local and git-ignored); facts or jobs changing between failure and resume; stale or wrong step summaries in `tasks.trace`; trace growth; whether a data-changing step can safely run twice on Try again from here (L44).
- **ST-2 🟡 Major, L17-24, L39-46, L68-70: no Goals & Non-Goals.** Only L46 is a non-goal. Unstated: whether any UI ships, whether a throwaway branch is used, whether `tasks.trace` writes remain. #85 has a "Left out" list (L45-48).
- **ST-3 🟡 Major, L17-37: alternatives listed, not judged.** No expected cost or complexity per version, no note on why version 3 may lose quality, no designs considered and not tested (checkpointing the full message history; using the tool-call cache instead of step summaries).
- **ST-4 🟡 Major, L32, L35: broken reference to "the diagram".**
- **ST-5 🟡 Major, L26, L30: misplaced H3s.** "First, a check" is setup and "History across the user's messages" is a separate measurement; neither is a version. Promote to H2 or use #85's "How the prototype runs" H2 with numbered H3s (#85 L89-109), which would also hold the L66 budget paragraph.
- **ST-6 🟡 Major, L48-53: Design is thin for a spec whose main claim is resumability.** Missing: trace shape (fields or example), who writes it and when, how a restart-cut turn is found and offered, how the `plan` call maps to the stored plan, how notes tie to steps. No "how it runs" section (branch, data snapshot, how failures are forced), as #85 L91-99 has.
- **ST-7 🟢 Nit, L3, L24, L43, L53:** issue numbers and ARCHITECTURE.md are plain text, not links (consistent with #85).
- **ST-8 🟢 Nit, L22:** version 4 is one long paragraph; split into sub-bullets as #85 L55-60.
- **ST-9 🟢 Nit, L55:** "Measured" is H2 here, H3 in #85.
- **ST-10 🟢 Nit, L57:** five conversations, two named; list them or say where they live (#85 L96).

## Style (SY)

No blockers, 4 Major, 9 Nit.

- **SY-1 🟡 Major, L32, L35, L37: undefined "diagram".** It is not in this doc, ARCHITECTURE.md or #85. L35 already describes the shape in words, so the labels can be dropped.
- **SY-2 🟡 Major, L7: "better" has no measure.** Link Why to the metrics (L59-64) and decision (L70).
- **SY-3 🟡 Major, L32-37, L70: per-provider recommendation exceeds what is measured.** Only the gateway is measured. Add a direct-provider run or narrow L37 and L70; phrase L37 as a hypothesis.
- **SY-4 🟡 Major, L22: model behaviour stated as fact while L28 and L62 treat it as unconfirmed.** Write "are documented to return" with a source. Drop the unsourced "as DeepSeek and Claude's current models do".
- **SY-5 🟢 Nit, L12:** "comes back empty by default (`display: "omitted"`)" is unsourced, and "these models" has no antecedent.
- **SY-6 🟢 Nit, L14:** "job searches and chat rounds are" can misread; write "are paid again".
- **SY-7 🟢 Nit, L43:** ARCHITECTURE.md L49-50 asks only for the estimate first, not a confirmation wait; narrow the citation or say the Go wait is new.
- **SY-8 🟢 Nit, L53:** "where it has shipped" is redundant given L3, or needs a fallback.
- **SY-9 🟢 Nit, L57:** the test set cannot be reproduced from two of five names.
- **SY-10 🟢 Nit, L3:** "one after another in that order" says the order twice.
- **SY-11 🟢 Nit, L20:** drop "as Claude Code's task list works".
- **SY-12 🟢 Nit, L22:** overloaded item; split the measured variants out.
- **SY-13 🟢 Nit, L70:** "short" is filler; "what is dropped" from what?

Checked and supported: L13, L14 (`dropLastReply`, index.ts L115), L32 (20 messages, `[used fetch_page]`, reply.ts L13, L64), L35 (ARCHITECTURE.md L118-119).
