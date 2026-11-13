# Stage 9: Implementation Readiness Test — design #84

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, DetailedRange lines 19-61 ("Design" through "Done when"). The document has no implementation-plan header; this range was audited as the closest thing to one.
Reviewers: `egm-implementation-readiness` (completed), `egm-codebase-details` (completed), `egm-style` (completed). One round; review only, no resolution.

Note: the design describes behaviour, not a build plan, so most Blockers here are the expected gap between a feature spec and a plan. They still have to be closed before building.

## Part 1: Implementation Readiness (`egm-implementation-readiness`)

Verdict: not ready. No file list, no phases, no named tests; several data and control-flow choices are left to the implementer, some conflicting with the code.

### 🔴 IR-1. No file list and no phases (19-61)

Touches at least `lib/settings/index.ts`, `app/forms.ts`, `app/actions.ts`, `components/profile/forms.tsx`, `app/profile/page.tsx`, a new migration in `lib/db/migrations/` and its `index.ts`, `lib/knowledge/ingest.ts`, `lib/knowledge/facts.ts`, `lib/skills/import-document.ts`, `lib/skills/import-github.ts`, `lib/github/read.ts`, `lib/skills/results.ts`, `lib/ai/placeholders.ts`, `lib/applications/pdf.tsx`, `lib/threads/reply.ts`, tests and `e2e/screens.spec.ts`. No stable checkpoint between, e.g., the data migration and Read.

### 🔴 IR-2. Link row storage and migration undecided (23)

Inside the `contact` setting (`lib/settings/index.ts:64`, `z.array(z.string())`) or a table? id format? `kind` spellings? `getSetting` parses with the schema (82), so an old `string[]` makes every `getSetting("contact")` throw — including `generate.ts:148`, every model call. "Moved over once": SQL data migration on `settings.value` or parse-time conversion? New form shape (`app/forms.ts:95-115` reads comma text, caps at 8) undefined. Duplicate rows and `www.`/slash normalisation unstated.

### 🔴 IR-3. `documents.source_url` as read log vs ingest dedup (24, 25, 55)

`import_document` returns early on stored text (`import-document.ts:86-96`); `ingest` ignores conflicts on `(collection, content_hash)` (`ingest.ts:44-51`). An unchanged re-read writes nothing; "last read" never moves; nothing is replaced. Decide what Read does on unchanged content; "last read" is undefined when nothing is stored (the wall). Column type, nullability, index, backfill unspecified; the `NewDocument` field (`ingest.ts:8-17`) is not named.

### 🔴 IR-4. Which facts are retired, and when (25)

`changeFact` (`facts.ts:40-69`) keeps an edit in the same document with `replaces` set, so the edited-fact rule needs e.g. "skip chunks where `replaces is not null`". Ordering vs storing new facts, transaction, and behaviour on a failed or empty read unstated. `afterFactRetired(factId)` (`lib/learning/questions.ts:53`) is per fact: loop or bulk? GitHub: per-repo documents with unchanged repos skipped (`import-github.ts:68-71`) — retiring a profile link's facts wipes unchanged repos'; which address is a repo document's `source_url`?

### 🔴 IR-5. LinkedIn PDF and wall detection have no design (17, 31, 56)

A PDF has no address: how its facts attach to the row, count toward "N facts", get retired on Read; which action takes it (`uploadDocument`, `app/actions.ts:366`, posts into the chat thread). `import_document` keeps only `.text` from `fetch_page` (83), so a redirect to `/authwall` is invisible today. Say where detection runs (`lib/web`, tool, or skill), whether it covers Lightpanda, the concrete test for "only the sign-in prompt", the result shape for "could not be read", and how the row shows it.

### 🔴 IR-6. The Read entry point cites code that does not exist (32)

No GitHub import on the Profile page; `importMyGithub` (`app/actions.ts:302`) writes into the general thread. Undecided: action name and input, task kind, reporting thread, whether Profile Read adds chat messages, how the row shows progress/success/failure, and behaviour when `runningTask` already blocks the thread.

### 🔴 IR-7. Single-repository reading has no interface (29)

`import_github` takes `{ username }` (64); `readRepos` lists and cannot fetch one (`lib/github/read.ts:100`). Need input schema, `lib/github` function, result shape, private and others' repos, and parsing of `github.com/user` vs `/user/repo` vs `/orgs/x`, gists, `/tree/main`. Skills and Tools tables change; line 60 omits them.

### 🔴 IR-8. Who adds a chat link as a row (15, 57)

Chat links reach `import_document` only when the model calls it (`lib/threads/reply.ts:21-23`). Undecided: skill or reply code adds the row; exclusion of postings (`read_posting`); the GitHub path; the new field on `importDocumentResult` (`lib/skills/results.ts:14-23`) and the renderer change for "the chat's card shows the row".

### 🟡 IR-9. Suggestions: no storage, flow or privacy rule (16, 41, 58)

Where kept, how accepted or dismissed, whether dismissed ones return, where shown; no rule for "a personal domain". Privacy: `rememberContact` saves links before the model call so it hides them (`import-document.ts:40-52, 97-98`); suggestions-only sends the user's own profile links to the provider unhidden (ARCHITECTURE line 125).

### 🟡 IR-10. Placeholder rules cannot be coded; bug 4 cannot fail first (36-37, 48, 50)

Boundary rule, trailing slash, `www.`; stored `https://` vs bare `you.dev` in text and what `restore` puts back; token format. Placeholders live inside one `generate`/`converse` call (`generate.ts:148, 162-185, 247-321`) and are never stored, so bug 4's test cannot be written. Restate or drop.

### 🟡 IR-11. No test plan (50-61)

No test files (`test/settings.test.ts`, `test/skills.test.ts`, `test/ai.test.ts`, `test/knowledge.test.ts`, `test/migrate.test.ts`); no fixtures for the wall, redirect, Lightpanda fallback or single-repo API. Untested edges: edited fact survives re-read; unchanged re-read; migrating scheme-less or garbage links; bad URL row. e2e has no seed rows (`e2e/seed.sql`) or steps.

### 🟡 IR-12. Type guessing partly specified (12, 23, 54)

Personal site vs other; `twitter.com` as X; `linkedin.com/company/…` vs `/in/…`; repo addresses in the migration. Put the full table in one named module.

### 🟢 IR-13. Resume header (13, 59): `renderPdf` joins `contact.links` as given (`pdf.tsx:44`); say where `onResume` filters and the display form (strip `https://` only, or `www.` and slash too).

### 🟢 IR-14. Line 60's update list: add Privacy, Skills and Tools tables, the `documents` and `settings` Data rows.

### 🟢 IR-15. Line 30 restates ARCHITECTURE.md 91-92; say which code path changes, or drop it.

## Part 2: Codebase Details (`egm-codebase-details`)

Verdict: not ready (3 Blockers, 10 Majors). Orchestrator spot-checks confirmed CB-2 (`test/skills.test.ts:96-107` asserts the profile link never reaches the provider), CB-8 (`lib/ai/grounding.ts:55` treats only `\[[A-Z_0-9]+\]` as a placeholder) and CB-9 (`lib/web/read.ts:48-50` returns the requested URL on the render path).

### 🔴 CB-1. Line 32 cites a feature that does not exist

Profile page (`app/profile/page.tsx`, `components/profile/forms.tsx`) has only the contact form and fact rows. The only task-run GitHub import is `importMyGithub` (`app/actions.ts:302-325`), started from `components/results/connect-github.tsx:31`. `startTask(kind, threadId, …)` (`lib/worker/tasks.ts:148`) needs a thread, one task per thread (`runningTask`). Undecided: which thread a Profile Read reports into (`generalThread()`?), whether its card appears there, what happens when a reply is running (existing `busy` error?). Reuse: job-button pattern (`app/actions.ts:192-210`) and `importMyGithub` passing `task.step`/`progress` into `runSkill`.

### 🔴 CB-2. Lines 41, 58 remove the step that keeps the user's links from the model

`rememberContact` (`import-document.ts:44-52`) saves links before `extractFacts`, so the first call hides them (comment 40-43; asserted by `test/skills.test.ts:96-107`). Suggestions-only sends a resume's own LinkedIn/GitHub to the provider on first import, breaking ARCHITECTURE Privacy (125). Say whether unaccepted suggestions are hidden and where they are stored so `placeholders()` (via `prepare`, `generate.ts:148`) sees them.

### 🔴 CB-3. Bug 4 (line 48) describes something the code does not do

Nothing persisted holds `[LINK_n]`. `generate` restores before returning (185); `converse` restores streamed text, reasoning and final text (271, 306, 321); tool results are hidden only for the model's view (254). Line 37's fix and line 50's failing test have no failing case. Name the stored artefact or drop bug 4 and line 37.

### 🟡 CB-4. No file list, phases or test cases

Files: `lib/settings/index.ts` (64), `lib/ai/placeholders.ts` (`Contact`), `components/profile/forms.tsx` (duplicated `Contact`, line 12), `app/forms.ts` (91-113), `app/actions.ts` (`saveContact`, `uploadDocument`), `lib/applications/pdf.tsx` (44), `lib/knowledge/ingest.ts`, `lib/skills/import-document.ts`, `lib/skills/import-github.ts`, `lib/github/read.ts`, `lib/ai/grounding.ts`, a new `lib/db/migrations/0010-*.ts` plus `index.ts`; tests asserting current behaviour: `test/ai.test.ts:49-54`, `test/skills.test.ts:107, 113-119`.

### 🟡 CB-5. Line 23: migration mechanism undecided

Strict parse (`settings/index.ts:80-83`) makes a stored `string[]` throw in every `getSetting("contact")`, including `prepare()` before every model call. Pick a SQL migration (next id 0010) or a `z.preprocess` upgrade on read. Say how row `id` is made (see CB-8). Stored links are already an array; commas exist only in the form (`forms.tsx:56`, `app/forms.ts:113`).

### 🟡 CB-6. Lines 24-25: re-reading collides with existing dedup

Unchanged text returns `duplicate: true` with no document (`import-document.ts:86-96`; `test/skills.test.ts:113-119`); `import_github` skips unchanged repos (70-71). "Last read" (from `documents.added_at`) never moves. `unique (collection, content_hash)` (0001-initial.ts:22) stops one document belonging to two URLs. Zero surviving facts → return before `ingest` (116-125) → no document, no `source_url`. Undecided: does Read bypass `storedCollection` (ARCHITECTURE 113-115 allows it when the user asks); where "last read" lives with nothing ingested; how `source_url` reaches `ingest` (`NewDocument` has no field).

### 🟡 CB-7. Line 36 as written lowers privacy

With `https://` stored (23) and whole-address matching, `github.com/you` and `www.you.dev` in text stop being hidden; today the case-insensitive substring match (placeholders.ts:27) hides them. Define scheme/`www.`/slash handling and a boundary rule that also fixes bug 3 (links hidden before email, 29-30).

### 🟡 CB-8. Line 37's token format would break grounding

`lib/ai/grounding.ts:55` treats only `\[[A-Z_0-9]+\]` as a placeholder; a uuid token (lowercase, hyphens) would be read as a claim, marking every carrying fact or line ungrounded. `converse`'s split-token buffering (`generate.ts:268-272`) assumes short tokens. Prompt wording naming placeholders (`reply.ts:46`, `import-document.ts:25`) must change too.

### 🟡 CB-9. Line 31: the redirect check cannot work on the render path

`fetchHtml` returns the final URL (`page.ts:104`), but when the download is refused — LinkedIn's usual answer — `readPage` renders and returns the requested URL (`read.ts:48-50`); `RenderPage` returns only HTML (`render.ts:4`). `import_document` discards `fetch_page`'s `url` (83). Decide where detection lives, whether `RenderPage` must return the final URL, and a testable rule for "only the sign-in prompt".

### 🟡 CB-10. Line 29: GitHub paths under-specified

`import_github` accepts `{ username }` (64); `readRepos` lists ≤30 repos and drops forks and archived (`read.ts:119-121`); no single-repo reader. Undecided: input, new function, explicit forks/archived, username parsing (`?tab=repositories`, `/orgs/x`; `usernameShape` at `read.ts:28`), each repo's `source_url`. Conflict: a profile Read stores each repo; a later repo-row Read of the unchanged repo hits the hash and the row shows "never read, 0 facts".

### 🟡 CB-11. Line 25: retiring edge cases

Edited fact = new chunk with `replaces` and the same `document_id` (`facts.ts:56-60`); state `replaces is not null` as the test and whether it counts once the newest document differs. Removed facts (`removeFact`) come back on re-read: allowed? Reuse `update chunks set retired_at = now()`, `afterFactRetired(factId)` (`questions.ts:53-71`) per fact, `afterFactsChanged()` for new ones.

### 🟡 CB-12. Line 41: suggestion storage and display undecided

Settings key or field on `importDocumentResult` (`lib/skills/results.ts`)? Import card or Profile page? Dismissal? Exact "personal domain" rule. Line 57 has no mechanism in Design; today the chat path (`import_document` with `url`) never touches `contact.links`.

### 🟡 CB-13. Line 56: LinkedIn PDF path not designed

Reuse `uploadDocument` (`app/actions.ts:366-408`), `documentText`, and PDF reading in `page.ts` (`pageHtml`/`pdfAsPage`). Undecided: how the row's URL reaches `ingest` as `source_url` (today `{ name, text, origin: "upload" }`).

### 🟢 CB-14. Line 30: robots.txt already does not apply to `fetch_page`/`readPage` (only `lib/jobs/boards/find.ts`, `site.ts` check it); say it is already true.

### 🟢 CB-15. Line 60: also stale — Privacy (125), Skills `import_github` (246), Data `documents` (190), "Spending once" (113) if Read bypasses the hash. `e2e/seed.sql` has no contact/link rows; name seed data or steps.

**Reuse summary:** `readPage`/`fetch_page` (download then Lightpanda, nothing new for line 30); `afterFactRetired`, `afterFactsChanged`; the `changeFact`/`removeFact` retire pattern; `startTask` + `runSkill(…, { progress })` as in `importMyGithub`; `uploadDocument`/`documentText` for the LinkedIn PDF; `fetchHtml`'s final URL for the download-path redirect check.

## Part 3: Style as build instructions (`egm-style`)

Verdict: not ready to build (1 Blocker, 13 Major, 4 Nit).

### 🔴 S9-1. Line 57 (and 15): "A link given in a chat is read and appears as a row" covers every pasted URL

Conflicts with ARCHITECTURE "Job intake" (`read_posting`); every posting link would become a row and facts. Say which chat links qualify, and what happens when the address is already a row.

### 🟡 S9-2. Line 23: "rows" is ambiguous (DB rows vs array entries in the `contact` setting); `kind` vs "type" elsewhere (12, 28, 54); `kind` literals not listed ("personal site" needs an identifier).

### 🟡 S9-3. Line 23: "stored with `https://` added" — only when no scheme? `http://`? trailing slash, `www.`, case? Line 24's matching depends on it.

### 🟡 S9-4. Line 23: "moved over once" — migration or on-read conversion? "Typed by host" cannot tell a GitHub profile from a repository (29). `onResume` for moved links unstated: under line 13's defaults, existing X and blog links silently leave the header.

### 🟡 S9-5. Line 24: how `source_url` differs from `documents.origin`; "come from it" untestable (match rule, which document is "last read", which facts count); editing a row's address loses history; GitHub rows have many repo documents.

### 🟡 S9-6. Lines 25 vs 55: "retires … as history", "never replaced", "replaces" for one operation; the correction analogy does not say what new facts point to; the edited-fact rule has no Done-when check.

### 🟡 S9-7. Line 29: "GitHub profile" is not a listed type; state the address shapes; the repository case names no entry point (`import_github` filter or `read_github`); which type a repository row gets.

### 🟡 S9-8. Line 30: robots.txt reason does not cover chat links (15); state whether accepted suggestions (16) are read.

### 🟡 S9-9. Line 31: "text is only the sign-in prompt" is untestable; name the marker, the redirect host, and whether the check runs on Lightpanda-rendered pages.

### 🟡 S9-10. Lines 17, 31: no stored place for "could not be read" (status comes from documents, a failed read stores nothing), so it vanishes on reload; how the LinkedIn PDF becomes the row's facts is not in Design.

### 🟡 S9-11. Line 36: "hidden" vs ARCHITECTURE's "replaced with placeholders"; "whole address" with or without the stored scheme; "never inside other text" needs a boundary rule (`you.dev` after `@` is arguably a whole token).

### 🟡 S9-12. Line 37: no placeholder format; what an old chat's placeholder becomes after its row is deleted.

### 🟡 S9-13. Lines 41, 58: "above" points outside Design; no rule for "a personal domain"; suggestion storage and dismissal unstated; "the user's own profiles" is not testable (test URL patterns); "adds none silently".

### 🟡 S9-14. Line 54: name the host-to-type table and fallback; list operations that must survive reload (add, remove, change type, toggle on-resume).

### 🟡 S9-15. Line 60: also the Skills table, Behaviour: Privacy, and the Data table (`settings` contact, `documents.source_url`).

### 🟢 S9-16. Line 30 paraphrases ARCHITECTURE "Reading pages"; point to it.

### 🟢 S9-17. Line 39 heading: "from imported resumes and pages".

### 🟢 S9-18. Line 59 omits the `https://`-stripping check from line 13.

### 🟢 S9-19. Line 61: e2e omits the LinkedIn wall and placeholder stability; reading a live outside address is flaky — name the fixture or local page.
