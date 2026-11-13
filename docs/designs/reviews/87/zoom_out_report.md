# Stage 5: Initial Zoom Out report

Target: `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`, lines 1-71 (full file).
Reviewers: `egm-zoom-out` (completed), `egm-inventive-catalyst` (completed). Direct dispatch, one round, no fixes applied (review-only run).
GoldfishContext: ARCHITECTURE.md, AGENTS.md, docs/designs/85-…, lib/worker/tasks.ts, lib/threads/index.ts, lib/threads/reply.ts, lib/db/migrations/0001-initial.ts.

## Part A: Zoom Out (Skeptical Architect)

Verdict: **Revise.** No blockers, 7 Major, 4 Nit. The reviewer confirmed the "Today" claims against the code: `tasks.trace` exists and nothing writes it, `runningTask` marks a restart-cut turn failed, `dropLastReply` re-runs every chat round, and lib/ai has no `display` setting.

### ZO-1 🟡 Major: a much simpler resume design is not among the versions (lines 17-24, 48-53)

`reply.ts` already stores each skill result as its own message when it finishes, stores each chat tool call as a `tool` message, answers a repeated tool or skill call within a turn from the `answered` map, and produces short accounts through `brief(result)` and `[used fetch_page]`. The minimal version is version 1 with the step list written to `tasks.trace` and, on resume, the `answered` map pre-filled from stored messages and the trace. No plan tool, planner or per-step calls. The plan never names or measures it; it should be the baseline the plan-based versions must beat on resume cost. Line 52 should reuse `brief` and the existing `messageLine` shapes rather than a new summary format.

### ZO-2 🟡 Major: version 3 mostly copies what skills already do (line 21)

Skills already run as their own calls with their own prompts, context and tiers (`runSkill`) and return a brief account. Version 3 is that structure one layer up, and the costliest to build (new orchestrator outside `converse`, step-context selection, hand-off between steps). Unless the plan says what version 3 can do that "version 2 plus skills" cannot, cut it.

### ZO-3 🟡 Major: the cost gate and Go button are new features in a measuring prototype (line 43)

Nothing in lib/ estimates a skill's cost today (`estimat` matches only a comment in lib/ai/prices.ts). Line 43 needs a per-step estimator, a paused-turn state and a Go action; none answers which version wins. Leave to #88 or its own issue.

### ZO-4 🟡 Major: too many configurations for the budget (lines 20, 22, 28, 33-35, 57-66)

Version 1; version 2 with plan tool; version 2 with separate planner; version 3; version 4 alone; version 4 with plan tool; possibly a "summarized" fallback; plus two history shapes over ten turns. Each runs five conversations with a deliberate failure, recorded in light and dark, under a $3 cap that stops at the cap. The run will likely stop partway. Rank variants or cut the matrix; one recording of the leading candidates is enough.

### ZO-5 🟡 Major: stored results will skew cost comparisons between versions (lines 57-60)

"Spending once" returns a stored document, unchanged review or already-read document. Running the find-and-resume conversation under version 1 stores the resume and review, so later versions get them nearly free and run order decides the numbers. State how state is reset between versions (a restored snapshot per run, as #85 §1 does), or exclude skill cost and compare chat-round cost only.

### ZO-6 🟡 Major: the history experiment is out of scope and its outcome is already known (lines 30-37, 63)

Shortened against full history between messages is a token-cost question unrelated to showing steps or resuming. The only provider measured is known never to read the cache back, so "full history where cache reads work" cannot be backed by anything this prototype measures. Drop the section or name the provider that will show the cache-read side.

### ZO-7 🟡 Major: the dependency on #85 is uncertain (lines 24, 53)

#85 runs on a throwaway branch; its per-round records are "build what measuring needs", and only the cheap fixes ship. Nothing guarantees the records exist on master when #87 starts. Say whether #87 builds on #85's branch, waits, or builds the records itself; otherwise line 59's per-round counts have no source.

### ZO-8 🟢 Nit: where step notes are stored is unclear (lines 50-51)

`messages` already has `reasoning`, and each tool call is a `tool` message; a note could sit on the tool message it led to. `tasks` also has a `progress` jsonb column used by lib/worker/daily.ts; say why `trace`, not `progress`, holds the step list.

### ZO-9 🟢 Nit: "the diagram" is not in the document (lines 32, 35)

"Turns 1.1 to 1.3" and "turn 2.1" refer to a figure not included or linked.

### ZO-10 🟢 Nit: version 4 drops into implementation detail (line 22)

The beta header, `display: "updates"` and model names are details line 28 says are unconfirmed. Keep them in the check.

### ZO-11 🟢 Nit: the cost of failure today is not stated (lines 7, 14)

Skill outputs already survive a retry; only chat rounds and job searches are repaid. `model_calls` and `turnsSpent` could size that waste first. If it is a few cents, the resume half may not justify four versions.

What the reviewer judged sound: reusing the unused `tasks.trace` column; leaving step editing out (line 46); the check before any version runs (line 28); the clear exit in "Done when".

## Part B: Inventive Catalyst

## IC-1 🟡 Major: two histories when one would do (lines 30-37, 52)

The plan treats history between messages as shortened text against full history, with a per-provider recommendation (line 37). That is two code paths, against ARCHITECTURE.md rule 2. It also creates a third shape itself: line 52 resumes from "the steps done as their short accounts", which keep more meaning than `[used fetch_page]` (reply.ts:64).

Proposed: write each step's short account once, when the step finishes, and use the same record both to resume and as later-message history. Add "plan plus step accounts" as a third arm of the ten-turn history measurement (line 63).

Liabilities: someone writes the account (deterministic like `brief()` is thin; model-written costs a call per step); accounts go stale when facts or postings change.

## IC-2 🟡 Major: resume works from short accounts, while the next step may need the full output (lines 14, 52-53)

A resumed step may lack the ranked job ids or the posting a review read, and must re-fetch, which repeats the waste line 14 names. The doc does not say what happens where #85's reuse has not shipped, nor whether non-idempotent steps (`find_jobs` saving postings, `import_document`) can run twice on resume.

Proposed: skill results are already stored as messages (reply.ts:216) and tool uses stored shortened (reply.ts:189). Have each step record point to the message or result it produced, and state that a step marked done is never re-run on resume.

Liabilities: step records then depend on messages that edit or Try again can delete (IC-3); loading stored outputs enlarges the resumed call.

## IC-3 🟡 Major: the record of a turn is split between `tasks.trace` and `messages` (lines 13-14, 44, 50-51)

Plan, step states, times, cost and accounts go in `tasks.trace` (jsonb, 0001-initial.ts:146). Notes are "saved per step" without saying where. Tool uses, reasoning and cards already live in `messages`, which `rewindTo` and `dropLastReply` delete (index.ts:99-132). After an edit or whole-turn Try again, the old trace lists steps whose messages are gone. "Try again from here" is a second retry path beside `dropLastReply`, and the doc does not say how they interact.

Proposed: pick one owner for a turn's steps (trace with step ids on messages, or steps as messages with the trace holding only the plan) and define rewind and retry once against it. Say where notes live relative to `messages.reasoning`.

Liabilities: a step id on messages needs a migration and an ARCHITECTURE.md Data-table update; trace-only ownership couples thread rendering to the worker module.

## IC-4 🟡 Major: when the trace is written decides whether restart-resume is possible (lines 13, 45, 51)

Step state lives only in the in-memory `live` map; `runningTask` marks an unheld task failed after a restart (tasks.ts:66-84). The doc never says the trace is written at each step transition. Written only at finish, a restart leaves it empty as today. Also: a resumed turn as a new task row splits the turn's cost in `turnsSpent` (tasks.ts:117-141), and "one task per thread" needs the resume to take the failed task's place.

Proposed: write the step record at each transition the `step()` handle sees (tasks.ts:193-208); a resumed task names the task it continues; restart-resume stays a user action (Continue), not automatic, since only unattended work is held to the budget.

Liabilities: one DB write per step change; a step half-written at process death counts as not done and runs again.

## IC-5 🟡 Major: version 3 leaves its main variable undefined and depends on #85/#86 (lines 21, 24)

"Only the context that step needs": who chooses it? Design 85 gives that job to the profile map, built in #86. Hand-picked context flatters version 3; full context measures nothing new.

Proposed: fix the context rule for version 3 as a held input (step text plus previous step's account, facts by whatever #86 shipped) and report version 3 with and without that retrieval.

Liabilities: one more arm under the $3 cap (IC-7).

## IC-6 🟢 Nit: the Go gate holds up the whole plan, not just the costly step (line 43)

"Find frontend jobs and write a resume for the best one" waits for Go even for the cheap search and ranking, which are what make the writing estimate meaningful.

Proposed: run ungated steps at once and pause at the first gated step with its estimate and Go.

Liabilities: a paused turn holds the thread's single task slot unless pausing ends the task and Go resumes it.

## IC-7 🟢 Nit: the test matrix is not counted against the $3 cap (lines 57-66)

Six arms × five conversations, plus injected failures, plus two or three ten-turn history runs, on the middle tier through a gateway with no cache reads. The run order is not stated, so hitting the cap partway leaves the comparison incomplete.

Proposed: rank arms; run 1 vs 2 vs 4 and resume vs re-run first; name which arms may be dropped, and report them as not measured.
