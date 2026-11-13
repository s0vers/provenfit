# Stage 6: Comprehension Test — #82 Hold several conversations

Target: `docs/designs/82-hold-several-conversations-each-named-from-what-it.md`. FeatureRange 1–72, DetailedRange 21–72 (the `## Design` section; the doc has no separate implementation-plan heading). The reviewer (egm-comprehension, completed) read the document alone, with no other files.

### What this proposes

The single chat becomes many separate chats. Opening `/` gives an empty new chat, and nothing is saved until the first message is sent; from then on the chat lives at `/chat/<id>`. The Today panel lists the chats under the Jobs list; below 1280px the list opens as a side sheet instead. After the first answer, a fast, cheap model gives each chat a name of three to six words, set once and only while the chat has no name. The user can rename or delete a chat. Each morning's report goes into its own "report" chat.

Two chats can produce replies at the same time. A partial unique index on running tasks limits each chat to one reply at a time. Long chats load in pages: the newest 30 or so turns first, older ones while scrolling up, and tool inputs and outputs only when the row is opened. A rolling summary (`threads.summary` / `summarized_through`) means the model no longer gets the whole history on every reply. Before any change, the work is measured against a seeded chat of 2,000 messages and must meet three performance budgets set from that baseline.

### How the existing system works, per this document

There is one "general" conversation. A constraint called `threads_one_general` enforces it, and `generalThread()` fetches it. Everything goes into it: job discussions, imports, settings, and the morning report written by `lib/worker/daily.ts`. Replies run as rows in a `tasks` table linked to a thread. A check in the code is meant to stop two replies at once, but two requests can both pass it. The model is sent a "window" of recent turns. The Chat page has a Today panel with three numbers, a cost meter, "Needs you" and a Jobs list; it is hidden below 1280px. The cost meter's right edge is currently cut off. Opening a long chat gets slower as the chat grows.

### Findings

**CO-6-1 🟡 Line 25: `threads_one_general`, `kind`, "subject".** What `threads_one_general` is, whether `kind` is new or existing, and where "subject" lives are not stated. A newcomer cannot tell new schema from reuse, nor whether one report chat per date is enforced (line 35 depends on it).

**CO-6-2 🟡 Lines 27, 42: "the window the reply sends".** Its size and the meaning of "turn" are never given; easily confused with the 30-turn client page (line 47). `summarized_through` type (id or time) not given; whether summarizing runs before or after the reply's model call not given.

**CO-6-3 🟡 Lines 26, 41: naming failure.** Line 26 implies retry while empty; line 41 says only after the first answer. If the call times out or fails, does a later reply retry, or does the row show the first message forever?

**CO-6-4 🟡 Lines 29, 62: what the losing concurrent send sees.** Error, no-op, or the running task? Is the second message saved?

**CO-6-5 🟡 Line 37: `stepRaised` / "raised step" undefined.**

**CO-6-6 🟡 Line 36: "opening and welcome messages" / "the first chat" undefined.** First chat ever, first after migration, or the existing general thread? What happens to the existing general thread in the migration?

**CO-6-7 🟡 Lines 15, 17, 54: "skill" undefined.** Line 15's promise that what a skill stored survives Delete cannot be judged.

**CO-6-8 🟡 Line 41: "fast tier", "mid model", "gateway" undefined;** "its cost shows under that turn" assumes an undescribed per-turn cost display.

**CO-6-9 🟢 Lines 12, 48: Today panel contents disagree** (Needs you in one, not the other); "three numbers" unnamed.

**CO-6-10 🟢 Line 35: report chat creation on failure.** Is the report chat created before the run, so a failed run leaves an empty chat in the list? What if it is deleted and the run retried?

**CO-6-11 🟢 Line 52: "the benchmark checklist"** has no link or path.

**CO-6-12 🟢 Lines 19 vs 56: two performance promises.** "As fast as a short one" vs "under budgets set from the baseline".

**CO-6-13 🟢 Line 47: cursor "keyed on its time"** does not say how equal timestamps are ordered; turn vs message not defined.

**CO-6-14 🟢 Lines 3, 17, 71: sibling issues** #83 and #85 named but not described ("that job's own chat", "the map").

**CO-6-15 🟢 Lines 11, 18, 48: existing UI assumed** (rail, usual suggestions, Stop/Edit/Try again, clipped cost meter).

**CO-6-16 🟢 Line 15: Delete while a reply runs** not covered.

**CO-6-17 🟢 Lines 65–66:** ARCHITECTURE.md and DESIGN.md not linked; "shots" means screenshots.

### Overall (reviewer)

Every section could be paraphrased, so no Blockers. The Majors are mechanisms the design relies on but does not spell out: window and summary, concurrent sends, naming retry, migrating the existing thread, and undefined project terms (skill, step, tiers).

Note for the author: this document is an issue-sized design for readers who already know the project, so CO-6-5, -7, -8, -14, -15 and -17 matter less than the others here. CO-6-1, -2, -3, -4, -6 and -10 point at real gaps that Stages 5 and 7 also found.
