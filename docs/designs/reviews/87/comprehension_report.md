# Stage 6: Comprehension Test report

Target: `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md`, FeatureRange 1-71, DetailedRange N/A.
Reviewer: `egm-comprehension` (completed). It read only its persona and the target, with no context files.

**What this proposes**

This is a throwaway prototype for issue #87. It compares four ways of running one agent "turn":

1. Today's single tool loop.
2. The same loop, with the model first calling a `plan` tool that it keeps updating. This is also measured against a separate cheap planner call.
3. A plan, with each step run as its own small model call.
4. Short live "notes" between tool calls (`display: "updates"`), each shown above the step it led to. This is tried alone and with the plan tool.

The user sees a checklist of steps with state, time and cost. Plans that include costly writing skills wait for a **Go** confirmation. A failed, stopped or restart-interrupted turn can resume from the step it reached. It does this by reading a short account of each finished step, stored in the unused `tasks.trace` column.

Separately, it compares sending a shortened text history between user messages against sending the full history and only appending to it. The deliverable is a report with token, cost and time numbers and a screen recording, capped at $3 of real provider spend. The report recommends what #88 should build.

**How the existing system works, per this document**

A turn is a single loop where the model calls tools until it answers. The UI shows each tool or skill name, what it is working on and how long it took (`lib/worker/tasks.ts`), but there is no plan up front. Reasoning comes back empty by default (`display: "omitted"`), and whatever does arrive is merged into one block per reply. Step data is kept in memory only, so a turn killed by a restart is just marked failed. "Try again" (`dropLastReply`) re-sends every chat round. Skill cards, reviews and documents are not paid for twice, but job searches and chat rounds are. Stop keeps the partial text but cannot continue. Between user messages, the history sent is the last 20 messages, with tool results collapsed to placeholders like `[used fetch_page]` and thinking dropped.

## Findings

No section was impossible to paraphrase, so there are no Blockers.

**CO-1 🟡 Major, lines 32 and 35, "the diagram's turns 1.1 to 1.3" / "turn 2.1".** The document has no diagram and no link to one, and that is the basis for telling the two history shapes apart. Include it or describe the shapes without it.

**CO-2 🟡 Major, lines 24 and 53, "#85".** "The per-round records #85 builds" and "#85's reuse across chats" are central dependencies, and neither is defined. Line 53's "where it has shipped" conflicts with line 3 (built in order), so it is unclear whether the prototype can rely on #85.

**CO-3 🟡 Major, lines 28, 32, 35, 66, "gateway" vs "provider".** Never defined or related. Line 35 says the gateway never reads the cache back; line 37 recommends full history "where cache reads work". The reader cannot tell which providers that would be, or whether this prototype can reach any of them.

**CO-4 🟡 Major, lines 32-35, tense of "Measured".** "Measured both ways" and "was measured never to" read as already done, inside a plan for a prototype not yet run. Existing finding or expected one?

**CO-5 🟡 Major, lines 39-45 vs 22, version 4 without a plan.** The user-facing section applies to versions 2, 3 and 4 and describes a plan, pending steps and Continue "at the next step". Version 4 alone has no plan, so no pending or next steps. The checklist, Go estimate and resume are undefined for that variant.

**CO-6 🟡 Major, lines 51-52, "a short account of its result".** Resume depends on it, but who writes it (model, template, code) and when, and how good it must be, are not said.

**CO-7 🟡 Major, line 21, version 3, "only the context that step needs".** Who decides that context, where version 3's plan comes from (plan tool or separate planner), and whether notes or the history comparison apply, are not said.

**CO-8 🟡 Major, line 28, "If neither works".** Ambiguous: `updates` and `summarized`, or gateway pass-through and AI SDK support? What `summarized` shows the user compared with `updates` is not said.

**CO-9 🟢 Nit, line 12, "these models".** Not named until line 22; unclear whether they are the same.

**CO-10 🟢 Nit, lines 3 and 12, "Provenfit".** The product is never described.

**CO-11 🟢 Nit, lines 11, 14, 42, "skill", "skill card", "result card".** Undefined; the tool/skill difference is not explained.

**CO-12 🟢 Nit, line 14, "are not paid twice".** Why skill outputs survive a retry, and whether resume uses the same mechanism, is not said.

**CO-13 🟢 Nit, lines 14, 20, 59, "round", "turn", "fast-tier".** Units not defined against each other; fast tier undefined.

**CO-14 🟢 Nit, line 43, `ARCHITECTURE.md` and "the ATS check".** Not linked; ATS check not described.

**CO-15 🟢 Nit, line 45, "restart".** What restarts (worker, server, browser), and how the user resumes such a turn (same Continue?), is not said.

**CO-16 🟢 Nit, line 44 vs 14, two "Try again" actions.** Does the whole-turn Try again stay beside Try again from here?

**CO-17 🟢 Nit, line 57, "Five scripted conversations".** Only two are described.

**CO-18 🟢 Nit, line 66, "$3" cap.** Whole run, per version or per conversation? Which estimate is shown before the run: the run's own cost or the Go estimate of line 43?
