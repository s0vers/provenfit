# Round 2, Stage 9: Implementation Readiness Test — design #84

Target: revised design, DetailedRange lines 144-228 ("## Implementation plan" to the end), read with lines 1-143.
Reviewers: `egm-implementation-readiness` (completed), `egm-codebase-details` (completed), `egm-style` (completed). One round; review only. Settled decisions were passed as settled.

Orchestrator spot-checks: `lib/settings/index.ts:70, 85` (`setSetting` takes `z.infer`, the output type) confirms R2-IR-1; `lib/threads/index.ts:89-90` (a stored result that fails `skillResult.safeParse` shows without its card) and `lib/skills/results.ts:22` (`leftOut` already uses `.default([])`) confirm R2-IR-2.

## Part 1: Implementation Readiness (`egm-implementation-readiness`)

Verdict: not ready as written. No Blockers; 8 Majors, each a concrete build or test failure or a choice left to the implementer, all small to fix in text. Settled decisions respected.

### 🟡 R2-IR-1. Commit 1 will not pass `pnpm typecheck` (167)

"The comma field keeps working … because `setSetting` parses through the same preprocess" holds at runtime, not in types: `setSetting<K>(key, value: SettingValue<K>)` takes `z.infer` (output) (`settings/index.ts:71, 85`), so `saveContact` (`app/actions.ts:520-527`) passing `links: string[]` is a type error. `components/profile/forms.tsx:56` (`contact?.links?.join(", ")`) would show `[object Object]`. Say exactly: `saveContact` maps strings to `{ url, kind: linkKind(url), onResume: true }` (or `setSetting` takes `z.input`), and the comma field shows `links.map(l => l.url).join(", ")`.

### 🟡 R2-IR-2. A required `links` result field hides stored cards (155, 172; design 82, 84)

Stored messages parse with `skillResult.safeParse(result).data ?? null` (`lib/threads/index.ts:90`); a required `links` makes every older import card vanish from its conversation, including the seeded card in `e2e/seed.sql:63` (shots change). Use `links: z.array(z.string()).default([])` on both schemas, as `leftOut` does; test that an old card still renders.

### 🟡 R2-IR-3. No shared function changes the list (153, 157, 180, 185)

Four callers (`addLink`, `changeLink`, `removeLink`, `save_settings`) all read `contact`, find a row (by `linkCore`?), apply the same-address rule, write back. `links.ts` is barred from the database (52) and no other home is named. Tests 180 and 185 call `addLink` directly, but no test imports `@/app/actions` today and `revalidatePath` fails outside a Next request. Name a database-side `changeLinks(changes)` (in `lib/settings/index.ts` or a sibling) with signature and result (added / changed / unchanged); point tests 2 and 7 at it.

### 🟡 R2-IR-4. Server action signatures are not given (152-153, 156; design 69, 96-97)

The Profile add field (a form: `(state, form) => FormState`) and the card's `AddLinkButton` (`addLink(url)` answering "added") both call `addLink` — one action or two? `changeLink`/`removeLink` parameters missing. `linkForm`'s fields are missing; the add field has no type select, so the GitHub refusal belongs to the type change. `readLink(url, form)` has no return type or `useActionState` shape despite showing errors and redirecting. The existing `link` regex (`app/forms.ts:91-93`) refuses ports, which matters for the e2e row "pointing at this machine" (192).

### 🟡 R2-IR-5. Malformed rows cannot be removed (201; 198, 217)

If `readLink`'s step-1 parse, `changeLink` and `removeLink` validate with `linkForm`'s address rule, a garbage row never reaches line 201's chat failure and can never be removed, contradicting Risk 217 ("The user removes them"). Say `removeLink`, `changeLink` and the `readLink` lookup accept any string up to a length limit and match stored rows; only adding checks shape.

### 🟡 R2-IR-6. `readLink` conflicts with #82's helper and "calls no model" (design 73-75, 132; plan 182)

#82 (76, 88) routes every work-starting action, including skill-only turns, through one helper that starts `nameThread` while the title is empty. Calling `startTask` directly bypasses it (chat never named; unlike how #82 moves `importMyGithub`); using it makes Done when 4 false. Test 4 checks only the skill. Also unstated: `newThread`'s title, whether its message carries `file` for LinkedIn, and the error mapper (`importMyGithub` maps `GitHubError`; `readLink` runs GitHub reads too). Pass a fixed title such as "Read <shown address>" through the helper, and state the mapper.

### 🟡 R2-IR-7. Facts are not grouped under one address (design 29, 48, 81; plan 154-155)

`app/profile/page.tsx:19` groups by `document.id`; a changed re-read shows a second same-titled group. "Named by that address" uses the `url` given, so `https://you.dev/` from chat and row `you.dev` differ. The duplicate path (`import-document.ts:87-96`) returns `name` unchanged. Files gives the page only "draw the Links card". Name by the row's stored `url` when `linkCore` matches; say whether `groups()` keys non-user documents by `name`; add both to Files and Tests.

### 🟡 R2-IR-8. The Done-when 9 fixture does not match the case (187)

`test/fixtures/resume.txt` has only `https://github.com/jordanrivera` and an `example.com` email, no LinkedIn; the plan extends it with a repository and a site but not LinkedIn. Unstated: editing the shared fixture (read by `test/skills.test.ts`, maybe evals) vs an in-test string; the `contact.name` `ownLinks` needs; the fixture is missing from Files. Give the exact lines (including `linkedin.com/in/jordanrivera`), where they go, and the contact.

### 🟢 Nits

- R2-IR-9. Old lists can hold one link twice (`github.com/x`, `https://github.com/x`); say whether the preprocess drops later same-core entries; add to test 3.
- R2-IR-10. `reader`'s return type is unstated; LinkedIn needs the file text first (`reader(link, text?)` or a function input).
- R2-IR-11. #97 adds `alsoHide: string[]` to `prepare`; say whether those become rows or a separate list, which decides whether they get the core match and boundary.
- R2-IR-12. Describe the "Upload PDF" control (e.g. a hidden `<input type="file" accept=…>` behind the Button posting to `readLink`).
- R2-IR-13. Name the e2e Read row's address (e.g. `http://127.0.0.1/`, passes the regex, refused by `publicFetch`) and whether it comes from the UI or the seed.
- R2-IR-14. Map ARCHITECTURE.md sections to commits (1 Data `settings`; 2 Privacy; 4-5 Reading pages; 6 In the conversation first; 7 Tools `save_settings`).
- R2-IR-15. `contact` read-modify-write races; #82 adds an atomic array-append in `lib/settings` for the same reason — accept or reuse.
- R2-IR-16. `save_settings` `links` checks (GitHub refusal, `remove` on a non-row) and their test rows.

## Part 2: Codebase Details (`egm-codebase-details`)

Verdict: not ready (no Blockers, 10 Majors, 13 Nits). Every file the plan says exists does exist. Confirmed as written: `usernameShape` at `lib/github/read.ts:28` (not exported); duplicated `Contact` at `components/profile/forms.tsx:12`; `test/ai.test.ts:49`; `test/skills.test.ts:96-107`; `save_settings` tests at `test/threads.test.ts:226-250`; PDF test at `test/documents.test.ts:142`; 22-callable cap at `test/prompt-size.test.ts:19`; comma-field e2e at `e2e/screens.spec.ts:103-123`; no contact row in `e2e/seed.sql`; `prepare()` reads contact; `importMyGithub` passes `task.step`/`progress`; `startTask` accepts `"import"`; `documentText`/`UnreadableDocument`; `publicFetch` refuses this machine; `components/ui/checkbox.tsx` and `select.tsx` exist; every ARCHITECTURE.md section named exists. DESIGN.md was not opened.

### 🟡 R2-CB-1. Commit 1 cannot pass typecheck (167; 149, 153)

`setSetting` takes `z.infer` (`settings/index.ts:71, 85`): `saveContact` (`app/actions.ts:520-527`), fixtures `test/skills.test.ts:107` and `test/ai.test.ts:49`, and `placeholders({links: [string]})` stop type-checking. Change them to build entries, or widen `setSetting` to `z.input`. (Same as R2-IR-1.)

### 🟡 R2-CB-2. Stored cards lose their card unless `links` defaults (155, 172)

`lib/threads/index.ts:90` and `components/conversation/conversation.tsx:90` `safeParse` stored results. Use `.default([])` as `leftOut`/`failed` do (`results.ts:22, 134, 138`). (Same as R2-IR-2.)

### 🟡 R2-CB-3. No owner for link-list changes; tests cannot call server actions (153, 157, 180, 185, 188)

`links.ts` cannot touch the database; no test imports `@/app/actions`, and `revalidatePath` is not set up under vitest. One database-backed `changeLinks(changes)` called by the actions and `save_settings`, and tested directly. (Same as R2-IR-3, Z8-2.)

### 🟡 R2-CB-4. `save_settings` `links` underspecified (157; 103)

Kind for an entry with no `kind` (`linkKind`?); GitHub refusal; exact vs core match; `remove` on a non-row; what goes into the returned `saved`.

### 🟡 R2-CB-5. #97's `alsoHide` is not carried to object rows (150, 160, 168)

`prepare` adds `alsoHide: string[]` to stored links; after commit 1 those are objects. `lib/ai/generate.ts` is missing from Files; say how strings merge with rows and whether they get core and boundary matching.

### 🟡 R2-CB-6. Old lists break "one row per address" (149, 167; 45-46)

`rememberContact` merged matches from many documents (`import-document.ts:37, 49`), so `https://github.com/x` and `github.com/x` can coexist; lookups by address are then undefined. Dedupe by core in the preprocess or first save.

### 🟡 R2-CB-7. "Grouped under the address" does not hold (154-155; 29, 81)

Name by the matching row's stored address when cores are equal; `groups()` (`app/profile/page.tsx:15-25`) groups by `document.id`, and every changed re-read is a new document (`ingest.ts:44-47`). The page is listed only for the Links card.

### 🟡 R2-CB-8. Redirects bypass the LinkedIn guard (158, 170; 134)

`publicFetch` follows redirects (`page.ts:94, 104`); a 999 refusal sends the original address to the renderer, which follows again (`read.ts:39-50`). "Never downloaded, from a row or a chat" is false. Check the final `downloaded.url` and disable the render fallback for it, or weaken the claim.

### 🟡 R2-CB-9. `readLink` bypasses #82's start-work helper (171; 73-75)

#82 line 76's helper checks the chat, starts the task and starts `nameThread`. Name it and follow #82's `askInChat`/`doWithJobFromPage` pattern (new chat, redirect to `/chat/<id>`).

### 🟡 R2-CB-10. Done-when 12's test can pass with the bug present (190)

`renderToBuffer` (`pdf.tsx:48`) compresses content streams, so "does not contain that address" on raw bytes always passes. Extract text with `unpdf`'s `extractText` (as `lib/knowledge/document.ts:14`, `lib/web/page.ts:71`) or `documentText`.

### 🟢 Nits

- R2-CB-11. Line 201: after #97 adds `https://` before parsing (`page.ts:89`), most junk fails as "The page could not be reached."; `links.ts` needs its own scheme rule since it cannot import `lib/web` (pulls in `unpdf`, `undici`).
- R2-CB-12. Lines 150, 154: `lib/settings/index.ts` exports no `Contact`; add `export type Contact = SettingValue<"contact">` (or home it in `links.ts`) and say where the client form imports it from.
- R2-CB-13. Lines 61, 172: `ownLinks` should reuse the `links` and `emails` regexes (`import-document.ts:36-37`), moved to `links.ts`.
- R2-CB-14. On a first import `contact.name` is saved after extraction (`import-document.ts:110-115`); state whether `ownLinks` runs before or after.
- R2-CB-15. Line 152: `linkForm` should reuse the `link` regex and message (`app/forms.ts:91-93`).
- R2-CB-16. Line 158: the guard should call `linkKind(url) === "linkedin"` so the host rule is written once.
- R2-CB-17. Line 155: early returns must carry `links` too (`import_document` duplicate `:87-96` and no-facts `:116-125`; `import_github` `:67`, `:71`).
- R2-CB-18. Lines 182, 185: reuse the `vi.spyOn(page, "fetchHtml")` stub (`test/tools.test.ts:25-28`, `test/read-posting.test.ts:41-44`); no personal-page fixture exists — name the one to add.
- R2-CB-19. Line 187: editing `resume.txt` changes `evals/import-document.eval.ts:8` and `test/skills.test.ts`; concatenate inside the test.
- R2-CB-20. Line 161: assign ARCHITECTURE.md sections to commits.
- R2-CB-21. Lines 151, 116: `renderPdf` draws one header for resume, CV and cover letter, so "On resume" governs all three; say so or rename.
- R2-CB-22. Line 186: `read_posting` never touches `contact`, so Done-when 8's test passes trivially; it does not test routing.
- R2-CB-23. Line 21: fact rows save with a Save button (`forms.tsx:96-104`), not at once; precedents are `removeProfileFact`, `switchLearning`. Also Done when 4's "calls no model" holds only if the first read kept a fact (zero-fact reads store no document, `import-document.ts:116-125`).

## Part 3: Style as build instructions (`egm-style`)

Verdict: not ready as written. No Blockers; 10 Majors leave the engineer guessing at behaviour or assertions; 8 Nits.

### 🟡 R2-S9-1. `changeLink` and `removeLink` are named only in Files (152-153, 173; 26)

No signatures or behaviour. The GitHub-shape check lives only in browser-side `linkForm`; ARCHITECTURE "Forms" requires the server action to re-check. What `save_settings` does with `kind: "github"` on a non-profile is unstated. Give the inputs; both refuse `github` unless `linkKind(url) === "github"`; say what each answers on refusal.

### 🟡 R2-S9-2. Line 153: "keeps the stored links in `saveContact`" — "still saves" or "leaves untouched"? With `links` dropped from `contactForm`, the wrong reading erases every row on each Contact save. Write "leaves `links` as stored" and add a test row.

### 🟡 R2-S9-3. Line 167: "readers" collides with `reader(link)` (commit 5); "the profile form's type" collides with link type. Write "the code that uses `contact.links` … and the `Contact` type in `components/profile/forms.tsx`".

### 🟡 R2-S9-4. Lines 201 vs 71, 198: zod parsing at step 1 would stop a garbage entry before any chat, but "That is not a link." comes from `fetchHtml` inside a task. Define "garbage" (e.g. `URL.canParse` fails after adding `https://`), the surface, and a test.

### 🟡 R2-S9-5. Line 45 vs 167, 181: "two entries never share an address" is enforced only by `addLink` and `save_settings`; an old list `you.dev, https://you.dev` upgrades to two rows with one core. Dedupe in the preprocess (with a test case) or weaken line 45.

### 🟡 R2-S9-6. Lines 161, 191: Done when 13's "same commits" has no section-to-commit mapping. Likely: commit 1 `settings` Data row; 2 Privacy; 4 Reading pages; 6 In the conversation first; 7 `save_settings` Tools row.

### 🟡 R2-S9-7. Line 188 vs Done when 10 (138): the test calls `save_settings` directly; it proves the tool, not that the agent picks it. Narrow Done when 10 or add an `evals/` case.

### 🟡 R2-S9-8. Line 187: Done-when 9's test gives no contact (name, email) or expected output, and "extended" edits a fixture `test/skills.test.ts` already relies on. Name both; use a new fixture or state that existing assertions hold.

### 🟡 R2-S9-9. Lines 184, 170: the guard has one test. Add `uk.linkedin.com/in/x`, scheme-less `linkedin.com/in/x`, and a `linkedin.com/jobs/…` that still downloads; say whether the guard reuses `linkKind`.

### 🟡 R2-S9-10. Line 212 vs 217: Not doing "keeping links that are not the user's" vs the upgrade keeping them as rows. Reword 212 to "Telling the user's links from other people's in an old list".

### 🟡 R2-S9-11. Lines 8, 209, 216-217, 225-228: one follow-up has three names; "the follow-up" in 216-217 is ambiguous next to 209's other one; followups/84.md says "not filed". Use #97/#98 everywhere.

### 🟢 Nits

- R2-S9-12. Line 216 "which keeps this rare" has no evidence.
- R2-S9-13. Line 216 "not replaced" → "not hidden by a placeholder".
- R2-S9-14. Line 196 "loses nothing" — remove-and-re-add loses the chosen type and On resume.
- R2-S9-15. Line 182 "returns `duplicate`" not tied to "Already saved".
- R2-S9-16. Line 155: naming by address applies only to `import-document.ts`.
- R2-S9-17. Line 165: list the commits that need `pnpm e2e` (1, 3, 5, 6); AGENTS.md also requires the Docker image build.
- R2-S9-18. Line 192: the e2e Read needs a connected model (else line 198 errors); say the seed provides one.
- R2-S9-19. Line 185: nothing tests the button turning into "Added" (33).
