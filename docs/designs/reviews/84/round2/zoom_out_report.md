# Round 2, Stage 5: Initial Zoom Out — design #84

Target: revised `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, lines 1-228 (FeatureRange 1-143, DetailedRange 144-228).
Reviewers: `egm-zoom-out` (completed), `egm-inventive-catalyst` (completed).
Goldfish context: ARCHITECTURE.md, AGENTS.md, DESIGN.md, `docs/designs/followups/84.md` (linked); design #82 for the dependency. Settled decisions were passed as settled, to be raised only if they break something concrete.

## Part 1: Zoom Out (`egm-zoom-out`)

Verdict: ready once two Majors are fixed; no Blockers. Context sufficiency passes; the design answers Why directly. Verified: `getSetting` parses on every read so the preprocess is needed (`prepare()`, `generate.ts:148`); `usernameShape` at `lib/github/read.ts:28`; `importMyGithub` passes `task.step`/`progress`; the 22-callable cap and 260-character limit (`test/prompt-size.test.ts:19-20`); the Profile page reads contact via `getSetting`, so old strings never reach the browser; #82's `newThread(kind, title, messages)` fits Reading-a-link step 3. No settled decision breaks anything found.

### 🟡 R2-ZO-1. `reader()` and `ownLinks()` are in the wrong layer

- Lines 52, 61-65, 148. `lib/settings` is the bottom layer (Rule 3). `reader` encodes skill names and input shapes there — an upward dependency in all but name; #98 changing `import_github`'s input would have to edit `lib/settings`. The browser needs neither function.
- Simpler: `reader` beside its only caller `readLink` (a `switch` with three cases); `ownLinks` in `lib/skills/import-document.ts` beside its `links` regex. Move the Done-when 5 and 9 tests (183, 187) out of `test/settings.test.ts`.

### 🟡 R2-ZO-2. Four write paths for links, rules enforced in none in particular

- Lines 97, 103, 152-153, 157, 167-173. Writers: Profile `addLink`/`changeLink`/`removeLink` (via `linkForm`), card `addLink`, `save_settings` `links`, and `saveContact`. Only `linkForm` refuses GitHub for a non-profile address; `save_settings` could store a `github` row for `github.com/org/repo`, and `reader` would derive a non-username. Against Rule 2.
- Simpler: one `changeLinks(edits)` in `lib/settings` taking `{ url, kind?, onResume?, remove? }`, matching by `linkCore`, refusing GitHub for non-profiles, one read-modify-write of `contact`; every writer becomes a thin caller. Add it to Files and commit 3.

### 🟢 R2-ZO-3. `ownLinks` re-scans text #97 already scans

- Lines 61, 82; followups/84.md line 17. #97 finds every link (existing regex) and passes them as `alsoHide`. Make `ownLinks` a filter over that list so hidden and offered links cannot drift. Drop the speculative name-in-host rule (and its Risk, line 221).

### 🟢 R2-ZO-4. "Grouped under the address" vs grouping by document id

- Lines 29, 48. `app/profile/page.tsx:19` groups by `document.id`; a changed re-read creates a second document with the same name, so two groups share a title. Accept it, or group non-user documents by name and add the page to Files. Line 48 has no consumer now the read log is cut; reword.

### 🟢 R2-ZO-5. Commit 2 fixes an existing privacy gap

- Lines 108-112, 168. Core matching fixes today's behaviour (a stored `https://you.dev` does not hide `you.dev`; `you.dev` is hidden inside `sub.you.dev`). Say so, and that no other commit depends on it.

### 🟢 R2-ZO-6. `readLink` is a fourth copy of "run a skill as a turn"

- Lines 69-75. `doWithJob`, `connectGithubInChat`, `importMyGithub` (`app/actions.ts:182-330`) repeat the steps. Optional: one helper (e.g. `runSkillAsTurn`) in #82, which already touches all of them.

### 🟢 R2-ZO-7. The `reader` table pretends three unlike cases are alike

- Lines 62-65. LinkedIn needs a file. Goes away with R2-ZO-1.

Not over-engineered: the preprocess (47); unchanged `documents` and id-less entries; extending `save_settings`; the single `readPage` guard; the Not doing list.

## Part 2: Inventive Catalyst (`egm-inventive-catalyst`)

Read the target, followups/84.md, ARCHITECTURE/AGENTS/DESIGN, and `lib/skills/import-document.ts`, `lib/knowledge/ingest.ts`, `lib/ai/placeholders.ts`, `lib/settings/index.ts`, `lib/db/migrate.ts`, `lib/db/migrations/*`, `lib/threads/reply.ts`, `app/actions.ts`. None of the findings reopens a settled decision.

### 🟡 R2-IC-1. Grouping by address loses to "spend once"

- Lines 29, 48, 81, 91, 132, 134, 184.
- A document's identity is its text hash; `storedCollection(text)` (`import-document.ts:86`) returns `duplicate` before a name is written, and `ingest` does `on conflict (collection, content_hash) do nothing` (`ingest.ts:44-46`). The first name to store a text keeps it.
- Ordinary failure: line 38 invites attaching the LinkedIn PDF in the composer; `uploadDocument` names it `file.name` ("Profile.pdf", `app/actions.ts:394`). Pressing "Upload PDF" on the row with the same file then says "Already saved" and the facts never appear under `linkedin.com/in/…`. Done when 6 fails; the line 184 test only covers a fresh database. Pages read before #84 under model-chosen names never regroup either.
- Fix: on a duplicate hit with a `url` or row-address `name`, rename the stored document to the address (one domain update, no model, so "costs nothing" holds). Optionally name a composer PDF by the row's address when the agent just asked for it (line 39). Test: same PDF from composer then row → facts under the address.
- Costs: a document the user saw as "Profile.pdf" moves group silently; identical text from two rows → last read wins the name; a new rename export in `ingest`/documents.

### 🟡 R2-IC-2. The upgrade puts other people's links on the resume, though the design can tell them apart

- Lines 47, 61, 217.
- Risk 217 says old links cannot be told apart, yet `ownLinks` (61) makes exactly that call from `email` and `name`, which sit in the same `contact` object the preprocess parses. Until the user visits Profile, every rendered resume (116) shows other people's links to employers — the bug #97 says it fixes.
- Fix: preprocess at the `contact` level; set `onResume` from the `ownLinks` shape test. Keep every old link as a row; only the header flag changes. Update Risk 217, Done when 3 and its test (181).
- Costs: a real portfolio on a domain without the user's name starts off the header (fails safe); the guessed flag can shift if name/email change before the first save.

### 🟢 R2-IC-3. A third option for the upgrade: a one-time code migration

- Lines 47, 219. `lib/db/migrate.ts` runs only `sql` strings today, but that is the runner, not a limit. Let `Migration` take an optional `run(client)` that maps `settings.contact` with `linkKind` (and the R2-IC-2 test) under the existing advisory lock. Then the preprocess and Risk 219 go.
- Costs: `db` importing from `lib/settings/` cuts against rule 3's direction (tolerable since `links.ts` imports nothing, but a precedent); not replayable as pure SQL. Keeping the preprocess is acceptable.

### 🟢 R2-IC-4. Offered-but-not-added profile links can reach the model through the card

- Lines 82, 84, 216. The new `links` field stores exact addresses in a skill result; `messageLine` (`lib/threads/reply.ts:66-67`) sends `brief(result)` to the model on every later turn. If `brief` passes `links`, every unadded profile link goes to the provider every turn, against ARCHITECTURE Privacy.
- Fix: `links` is card-only and left out of `brief`; Test 7 checks the outcome told to the model omits the offered address.

Holds up: three types each tied to a reader; the single `readPage` LinkedIn guard; `save_settings` growing one input; one browser-safe rules module; a new chat per Read; commit order and Done-when mapping.
