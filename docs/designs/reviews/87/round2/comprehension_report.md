# Round 2, Stage 6: Comprehension Test report

- **Target:** `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md` as revised.
- **Ranges:** FeatureRange covers lines 1-176. DetailedRange covers lines 177-239.
- **Reviewer:** `egm-comprehension` (completed). It read only its persona and the target.

## What this proposes

This is a throwaway prototype (issue #87). It measures two changes to how a chat turn is shown, and three ways to recover a failed turn, before #88 builds anything.

The two changes form a 2×2 grid:

- **A `plan` tool.** The model calls it first in any turn with two or more steps. The app then ticks the items off as a checklist.
- **Notes.** The model writes short notes between tool calls, and each note is shown above its step.

Today's loop is cell A.

On the resume side, the prototype adds "Try again from here". This keeps the failed turn's stored tool and skill messages, shows them to the model with their output, and answers repeated calls from storage. It is measured against two baselines: today's whole-turn Try again, and the user typing "carry on".

A separate run compares shortened history against full-text history, on a gateway that has no cache.

All runs share the same setup:

- five scripted conversations
- a restored database dump
- recorded job feeds
- a raised round cap and tool cap
- a $3 spend cap

Fixed rules turn the numbers into a recommendation for #88: differences under 10% count as noise, and the cost ceilings are 15%.

## How the existing system works, per this document

A turn is up to 6 rounds. Each round is model thinking, then one tool or skill call, then its result. Every round sees the rounds before it.

Steps are reported live with their name, subject and time, but only in memory. Thinking comes back empty because no `display` is set.

Each tool call is stored as a `tool` message, with its output cut to 2,000 characters. Each skill result is stored as a message with its card. These messages survive a failure, Stop or a restart.

Between the user's messages, history is rebuilt as shortened text:

- the last 20 messages
- each message cut at 1,200 characters
- tool results reduced to `[used X]`
- thinking dropped

So "carry on" works today, but it loses tool output. Try again (`dropLastReply`) deletes the reply and its tool and skill messages, and re-runs everything. Stored reviews and documents are not paid for again. Job searches and chat rounds are.

## Findings

No section failed the paraphrase test.

**CO2-1 🟡 Major, L40, 72, 77, 119, 173: "the user's gateway" vs "provider" is undefined.**

- The reader cannot tell whether the gateway is a proxy in front of Anthropic, a third-party router, or the same thing as "the user's real provider" (L119).
- L72 says it "never reads its prompt cache back". The history experiment rests on that statement, but the document does not explain it.
- **Needed:** one or two sentences on what the gateway is, and why it drops cache reads and might drop beta headers.

**CO2-2 🟡 Major, L15, 54, 193, 227: how a call is matched to a stored one is never stated.**

- L15 implies a way of spotting repeated calls within a turn that the document never describes.
- L54 does not say how a new call is matched to a stored one: by tool name plus identical input, or by normalised input.
- Whether conversation 5 reads the page again depends on this rule.

**CO2-3 🟡 Major, L46, 123-124, 170, 204-206: the opening check runs a flagship turn before the safeguards exist.**

- The check is run step 1 and commit 2. The prototype database comes at step 2 and commit 3, and the recorded feeds at commit 4.
- So the check's flagship turn on cell A runs against the user's own database and live feeds. This contradicts L170 and L112.
- That turn also pays for `review_job` and `build_resume` uncached, so its cost cannot calibrate the warm cell-A runs.

**CO2-4 🟡 Major, L68, 126, 129: forced-error injection is underspecified.**

- N is never given, and the document does not say whether it varies by conversation.
- "The call after" could mean the next chat call or the next tool call.

**CO2-5 🟡 Major, L68, 111, 126: killing a skill mid-run when its result is already stored.**

- After the warm-up, `review_job` and `build_resume` return from storage almost at once.
- The document does not say which skill runs long enough to be killed, or how the kill is timed.

**CO2-6 🟡 Major, L142: the plan-tool rule is vague.**

- "At most one round and 15%" names no baseline: B against A, D against C, or both.
- "Cell D shows something cell C does not" has no judge and no criterion.

**CO2-7 🟡 Major, L125, 186-190: who drives the turns, the app or the runner.**

- The document does not say whether `run.ts` calls the chat loop in-process or drives the app over HTTP.
- That decides where the error is injected, and which process is "the process running the turn".

**CO2-8 🟡 Major, L197 vs L34, 92: `search_jobs` vs `find_jobs`.**

- Are these the same callable?
- Do `connect_board` and `fetch_page` also need recording?

**CO2-9 🟢 Nit, L11, 14, 82, 114, 115:** "tool" vs "skill", "card" and "callables" are undefined.

**CO2-10 🟢 Nit:** These internal names are undefined: `runningTask`, `tasks` and `tasks.trace`, `model_calls`, `turnsSpent`, task vs turn, Go, the estimator, and the paused state.

**CO2-11 🟢 Nit, L13:**

- The default is cited "from Opus 4.7 on", but the chat runs on Sonnet 5.5.
- "Comes back empty" followed by "whatever does arrive" reads as a contradiction.

**CO2-12 🟢 Nit, L119:** five rounds of 2k-8k tokens at $2 per million comes to $0.02-0.08, not the stated $0.05-0.10. Explain the gap, for example output tokens or growing context.

**CO2-13 🟢 Nit, L126-130, 179:** no reasons are given for three choices: C runs before B, the killed process skips the re-run, and the branch waits until #86 lands.

**CO2-14 🟢 Nit, L36, 58:** the document does not say where a note written after the last tool call, before the final answer, is stored.

**CO2-15 🟢 Nit, L218, 221:** "The same result" and "The branch still works" are in the checks table but are not Done-when lines.

**CO2-16 🟢 Nit, L46:** "flagship turn" is used before it is defined at L92.
