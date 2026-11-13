# Consolidated review, round 2: design #84, Links as a list, each typed and read on request

Target: the revised `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, 228 lines. It was not changed during this review.

Mode:

- A consolidated (uninterrupted) EGM review, running all five stages once each.
- Review only. No findings were resolved and the design was not edited.
- The user's decisions were passed to reviewers as settled. Reviewers were told to raise one only if it breaks something concrete.

Split: the boundary is `## Implementation plan` at line 144. FeatureRange is 1-143 and DetailedRange is 144-228.

Goldfish context:

- ARCHITECTURE.md, AGENTS.md, DESIGN.md.
- `docs/designs/followups/84.md`, which the design links to.
- Design #82, the dependency.
- Stage 6 read the document alone.

| Stage                      | Report                                                                   | Reviewers (all completed)                                                 |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 5 Initial Zoom Out         | [zoom_out_report.md](zoom_out_report.md)                                 | zoom-out (R2-ZO), inventive-catalyst (R2-IC)                              |
| 6 Comprehension            | [comprehension_report.md](comprehension_report.md)                       | comprehension (R2-CO)                                                     |
| 7 Critic                   | [critic_report.md](critic_report.md)                                     | design (R2-DC), structural (R2-SR), style (R2-ST)                         |
| 8 Intermediate Zoom Out    | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | zoom-out (Z8)                                                             |
| 9 Implementation Readiness | [implementation_readiness_report.md](implementation_readiness_report.md) | implementation-readiness (R2-IR), codebase-details (R2-CB), style (R2-S9) |

## Verdict

**Close to ready, but not ready to build yet.** No stage found a Blocker, and no reviewer found that a settled decision breaks anything. The rewrite fixed every round-1 Blocker at the level of the design. What is left is mostly unspecified joins between the new pieces and the code as it is:

- Commit 1 would fail its own type check.
- Old cards would lose their card.
- Four places write links, and no one function owns that.
- "Grouped under the link's address" fails against de-duplication by text.
- `readLink` goes around #82's single helper.
- The LinkedIn guard can be bypassed by a redirect.

Each fix is a sentence or a paragraph. Stage 8 showed that four merged fixes keep the design at about its current length. One open scope question goes to the user: keep or cut changing links from a chat (C6).

The orchestrator checked these claims against the code itself, not through reviewers:

- `setSetting` takes the schema's output type (`lib/settings/index.ts:70, 85`).
- A stored result that fails `skillResult.safeParse` shows without its card (`lib/threads/index.ts:89-90`).
- `brief()` is an allow-list (`lib/skills/brief.ts:12-20`).
- `retryReply` runs `reply` again, not the skill (`app/actions.ts:350-359`).
- The Profile page groups facts by `document.id` (`app/profile/page.tsx:17-21`), and fact rows save with a Save button (`components/profile/forms.tsx:96-104`).
- #82 line 76 routes all work-starting actions through one helper that runs `nameThread`.

## 🔴 Blockers

None.

## 🟡 Majors

**C1. Commit 1 breaks the type check, and the new result field hides old cards.**

- **Type check.** `setSetting(key, value: SettingValue<K>)` takes `z.infer`, the schema's output type. After the preprocess, these stop type-checking: `saveContact` passing `links: string[]` (`app/actions.ts:520-527`), the fixtures at `test/skills.test.ts:107` and `test/ai.test.ts:49`, and `placeholders({ links: [string] })`. Also, `components/profile/forms.tsx:56` would show `[object Object]`.
- **Old cards.** If `links` is required on `importDocumentResult` or `importGithubResult`, every import card stored before #84 fails `safeParse` and loses its card. That includes the seeded card in `e2e/seed.sql:63`.
- **Fix:**
  - In commit 1, say that `saveContact` maps each string to an entry, or that `setSetting` takes `z.input`.
  - Say that the comma field shows `links.map(l => l.url)`.
  - Give the field as `links: z.array(z.string()).default([])`, as `leftOut` already is.
- Sources: R2-IR-1, R2-CB-1, R2-IR-2, R2-CB-2.

**C2. Four write paths for links, and no one function owns them.**

- **Where links are written:** `addLink`, `changeLink` and `removeLink` (server actions), the card's `addLink`, `save_settings` `links`, and `saveContact`.
- **The GitHub rule is only checked in the browser.** "GitHub only for `github.com/<user>`" lives only in browser-side `linkForm`. ARCHITECTURE's Forms rule says the server must check it again. `save_settings` could store a `github` row for `github.com/acme/repo`, and `reader` would then pass a username that is not one.
- **Lookups don't say how they match.** It is not stated whether lookups compare the exact address or its core.
- **Tests can't call the actions.** The tests in lines 180 and 185 call `addLink`, but no test imports `@/app/actions` today, and `revalidatePath` fails outside a Next request.
- **Details missing:** the signatures of `changeLink` and `removeLink`, the fields of `linkForm`, the return shape of `readLink`, and whether the form and the card share one `addLink`.
- **Bad rows can't be removed.** If removal checks the address shape, a malformed row can never be removed, which contradicts Risk 217.
- **`saveContact` is ambiguous.** "Keeps the stored links" can be read as erasing them.
- **Fix:** add one database-side function, `changeLinks(edits)`, in `lib/settings/index.ts` or next to it. It takes `{ url, kind?, onResume?, remove? }[]` and:
  - matches rows by `linkCore`, the name for the same-address rule;
  - refuses `github` unless `linkKind(url) === "github"`;
  - accepts any stored string when changing or removing;
  - does one read-modify-write;
  - returns what changed.

  Every writer becomes a thin caller, and the tests call it directly. Give each action's signature, and say that `saveContact` leaves `links` as stored.

- Sources: R2-ZO-2, R2-DC-7, R2-IR-3, R2-IR-4, R2-IR-5, R2-IR-16, R2-CB-3, R2-CB-4, R2-S9-1, R2-S9-2, R2-CO-1, R2-SR-4, R2-ST-9, Z8-2.

**C3. "Grouped under the link's address" does not hold.**

- **Why it fails.** Documents are identified by their text. `storedCollection` returns before any name is written (`import-document.ts:86-96`), and `ingest` skips a second copy (`ingest.ts:44-45`). The Profile page groups by `document.id`.
- **What goes wrong:**
  - **(a)** A changed page that is read again shows a second group with the same title.
  - **(b)** A LinkedIn PDF first attached in the composer stays named "Profile.pdf". The design's own line 38 invites this. "Upload PDF" on the row then says "Already saved", and Done when 6 fails. A page read before #84 is stuck the same way.
  - **(c)** A chat read of `https://you.dev/` and a row `you.dev` get different names.
- **Fix, one paragraph (Z8-1):**
  1. When the `url` or `name` has the same core as a row, name the document with the row's stored address.
  2. When the text is already stored under such a name, run one `update documents set name`. No model is called, so "Already saved" stays free.
  3. Group facts not from the user by `document.name` on the Profile page.
  4. Compute `links` before the early returns.
- **Add:** `app/profile/page.tsx` and `lib/knowledge/ingest.ts` to Files, and a test that sends the same PDF from the composer and then from the row.
- **Cost:** two uploads both named "resume.pdf" will share a group.
- Sources: R2-IC-1, R2-DC-1, R2-DC-10, R2-ZO-4, R2-IR-7, R2-CB-7, R2-CB-17, Z8-1.

**C4. `readLink` conflicts with #82's helper and with "calls no model".**

- **The conflict.** #82 (lines 76 and 88) starts every action that begins work through one helper. While a chat has no title, that helper runs `nameThread`, which is a model call. If `readLink` calls `startTask` directly, it goes around the helper and the chat is never named. If it uses the helper, Done when 4 ("calls no model") is false.
- **Fix:** create the chat with a title, for example `Read <shown address>`, and start the work through #82's helper. That one sentence also answers R2-ZO-6: no second helper is needed.
- **Also state:**
  - the error mapper, since GitHub reads can fail;
  - that "calls no model" holds only if the first read kept at least one fact (R2-CB-23).
- Sources: R2-DC-2, R2-IR-6, R2-CB-9, R2-ZO-6, Z8-4.

**C5. A redirect can get past the LinkedIn guard, so "never downloaded" is false.**

- **Download path.** `publicFetch` follows redirects (`page.ts:94, 104`). So `lnkd.in/…`, a personal domain that forwards to LinkedIn, and legacy `/pub/` addresses all get downloaded.
- **Render path.** When LinkedIn refuses the download (status 999), `readPage` gives the original address to the renderer, which follows the redirect again (`read.ts:39-50`). The teaser page, which lists other people, could then become the user's facts. That is exactly what line 92 rules out.
- **Fix, one rule (Z8-5):**
  - Refuse a LinkedIn profile address both as given and after redirects, checked before the status.
  - Never retry a LinkedIn refusal in the browser.
  - Use `linkKind(url) === "linkedin"` so the host rule is written only once.
- **Tests to add:** `uk.linkedin.com/in/x`, `linkedin.com/in/x` with no scheme, and a `linkedin.com/jobs/…` address that still downloads.
- Sources: R2-DC-4, R2-CB-8, R2-CB-16, R2-S9-9, Z8-5.

**C6. Changing links from a chat: the model cannot see the links (a scope question for the user).**

- **The gap.** The reply model is never given the rows. `save_settings` returns only `saved`. So "take my GitHub off my resume" cannot be matched to a `[LINK_n]`.
- **Done when 10's test proves less than it claims.** It calls `save_settings` directly, so it proves the tool works, not that the agent picks it.
- **Recommendation from Z8-3: cut it.**
  - The Why never asks for it.
  - The Profile card, the Add button and Read cover every flow the user asked for.
  - Cutting it removes commit 7, Done when 10, Risk 220, a fourth writer, and schema tokens sent on every round that nothing measures.
- **If it stays:**
  - Add a `linksNote()` beside `githubNote()` (`lib/threads/setup.ts:106`). It lists the rows as placeholders with their type and resume state.
  - Have `save_settings` call `changeLinks`.
  - Narrow Done when 10, or add an eval case.
- Sources: R2-DC-3, R2-S9-7, R2-CB-4, Z8-3.

**C7. The upgrade path leaves duplicates and does not carry over `alsoHide`.**

- **Duplicates.** Old lists were filled by `rememberContact` from many documents, so they can hold both `https://github.com/x` and `github.com/x`. The preprocess turns each into its own row, which breaks "two entries never have the same address" (line 45). Lookups then become undefined.
  - **Fix:** drop later entries with the same core during the preprocess or the first save, and test it.
- **`alsoHide`.** #97 adds `alsoHide: string[]` to `prepare`. Once rows are objects, the design must say how those strings merge with rows, and whether they get the core match and boundary rule. Add `lib/ai/generate.ts` to Files.
- **Other people's links.** Reword Not doing line 212 so it does not contradict Risk 217, for example: "Telling the user's links from other people's in an old list".
- Sources: R2-S9-5, R2-IR-9, R2-CB-6, R2-IR-11, R2-CB-5, R2-S9-10.

**C8. The placeholder match has no trailing boundary, and it corrupts restored text.**

- **Unwanted matches.** `you.dev` is replaced inside `you.devices`, and `github.com/you` inside `github.com/young`.
- **Lost slash.** The optional trailing `/` is consumed, so `you.dev/blog` becomes `[LINK_1]blog`, which is restored as `you.devblog`.
- **Fix:**
  - Consume a trailing `/` only when nothing else of the address follows it.
  - The match must not be followed by a letter, a digit, `-`, or a `.` and a letter.
  - Add those three cases to the test for Done when 11.
- Sources: R2-CO-2, R2-DC-8, Z8-6.

**C9. Tests that cannot fail, or are not fully specified.**

- **Done when 12.** The PDF test checks that the raw bytes do not contain the address. That always passes, because `renderToBuffer` compresses its content. Extract the text with `unpdf`'s `extractText` or `documentText` (R2-CB-10).
- **Done when 8.** `read_posting` never touches `contact`, so its test passes regardless of routing (R2-CB-22).
- **Done when 9.**
  - The fixture has no LinkedIn profile.
  - No contact name or email is given, though `ownLinks` depends on them.
  - No expected output is given.
  - Editing the shared `resume.txt` changes `evals/import-document.eval.ts` and `test/skills.test.ts`. Join the extra text inside the test instead (R2-IR-8, R2-S9-8, R2-CB-19).
- **Done when 7.** Nothing tests the button turning into "Added" (R2-S9-19).
- **e2e Read.** It needs a connected model in the seed, and the address it uses must be named (R2-S9-18, R2-IR-13).

**C10. Statements in the text that are wrong or ambiguous.**

- **Line 12 contradicts today's code.** It says a chat link is "read but never kept". Today `rememberContact` saves every link it finds (R2-CO-4, R2-ST-1).
- **Line 14** says LinkedIn should be read "when that is possible". That hints at a fetch the design rules out (R2-ST-2).
- **"Read" means four things:** the feature, a button label, parsing, and loading (R2-ST-3, R2-S9-3).
- **The follow-ups have more than one name.** Lines 8 and 209 cite a draft file that says "not filed", while lines 227-228 cite #97 and #98. "The follow-up" in Risks 216 and 217 is ambiguous. Use #97 and #98 everywhere (R2-SR-2, R2-S9-11, R2-CO-3, R2-CO-11).
- **"That is not a link."** It is unclear where this appears, and after #97 adds the scheme, most junk fails with "could not be reached" instead (R2-CO-5, R2-S9-4, R2-CB-11).
- **Line 21** says links save "the way a fact row does". Fact rows have a Save button. The real precedents are `removeProfileFact` and `switchLearning` (R2-CB-23).

**C11. `reader` and `ownLinks` are in the wrong layer, and `ownLinks` offers too much.**

- **Layer.** `reader` puts skill names and input shapes in `lib/settings`, the bottom layer. #98 would then have to edit settings. Move it beside `readLink` as a switch with three cases, which also handles the LinkedIn file case honestly. Move `ownLinks` to `import-document.ts` (R2-ZO-1, R2-ZO-7, R2-IR-10, Z8-7).
- **One scan, not two.** `ownLinks` should filter the list #97 already finds, using the existing `links` and `emails` regexes, so that what is hidden and what is offered cannot drift apart. Say whether it runs before or after `contact.name` is saved (R2-ZO-3, R2-CB-13, R2-CB-14).
- **Offers too much.** It offers every `linkedin.com/in/…` and `github.com/<x>`: references, co-authors and organisations. Reading `github.com/acme` stores that organisation's repositories as the user's facts. Extend the Risks entry, and add another person's GitHub profile to the Done when 9 fixture (R2-DC-6). Dropping the name-in-host rule (R2-ZO-3) also removes Risk 221.

## 🟢 Nits

- **N1. ARCHITECTURE.md sections per commit.** Say which section goes in which commit:
  - commit 1: the `settings` Data row;
  - commit 2: Privacy;
  - commits 4-5: Reading pages;
  - commit 6: In the conversation first;
  - commit 7: Tools, the `save_settings` row.

  Commit checks should also include the Docker build and list the commits that need `pnpm e2e` (R2-S9-6, R2-IR-14, R2-CB-20, R2-S9-17).

- **N2. Component names.** "A select" should be `NativeSelect`, per DESIGN.md. Confirm DESIGN.md's components table covers `Checkbox` (R2-SR-6, R2-ST-18, R2-DC-12).
- **N3. Section placement.** Move Not doing and Risks above Done when, or leave them, since the series itself is inconsistent. Move the `links` result field to "Adding from a card". Split Done when 2 and 6 so the plan stops citing "halves" (R2-SR-1, R2-SR-5, R2-SR-7).
- **N4. Missing links and terms.**
  - Link #82.
  - Restore the series wording.
  - Gloss these terms, or link them to ARCHITECTURE.md: Needs-you card, next-step chips, the 22-callable cap, render path, `origin`, `task.step`/`progress`, and what `newThread` returns (R2-SR-3, R2-SR-8, R2-CO-6, R2-CO-7, R2-CO-8, R2-CO-12).
- **N5. The "On resume" box.** `renderPdf` draws one header for the resume, the CV and the cover letter. So "On resume" governs all three; say so (R2-CB-21).
- **N6. Missing details.**
  - Describe the "Upload PDF" control.
  - Export the `Contact` type and say where the client form imports it from.
  - Give `reader`'s return type.
  - Have `linkForm` reuse the existing `link` regex. It refuses ports, which matters for the e2e row.

  (R2-IR-12, R2-CB-12, R2-IR-10, R2-CB-15, R2-IR-4)

- **N7. `linkCore` merges query and fragment variants.** That is acceptable for profiles; say so (R2-DC-9).
- **N8. Writes to `contact` can race.** The window is milliseconds, so this is overstated. `changeLinks` (C2) removes the race between link writers (R2-DC-11, R2-IR-15).
- **N9. Wording:**
  - "today's list";
  - "costs nothing" versus "calls no model";
  - three names for the Add button;
  - "the user's own profiles" overstates what is detected;
  - LinkedIn claims at lines 39 and 124;
  - the rejected SQL migration belongs in Alternatives;
  - "every rule about an address";
  - "which imports it";
  - line 61;
  - line 81 misparses;
  - "stays under" should be "must stay under";
  - "in any case";
  - line 125 reads like a tagline;
  - "readers" and "type" in commit 1;
  - "keeps this rare";
  - "not replaced";
  - "loses nothing";
  - "returns `duplicate`";
  - line 155.

  (R2-ST-4 to R2-ST-17, R2-S9-3, R2-S9-12 to R2-S9-16)

- **N10. `readLink` is optional to merge.** It is a fourth copy of "run a skill as a turn". C4 settles this through #82's helper (R2-ZO-6).

## Contested, rejected or downgraded

- **R2-IC-4 is wrong.** It says offered links reach the model through `brief`. `brief()` is an allow-list, so the new `links` field never reaches the model. At most add half a sentence saying `links` is card-only.
- **R2-IC-2 is rejected.** It would guess "On resume" from `ownLinks` during the upgrade. That would silently take real portfolios off resumes, and every stored link is already on the header today. Reword Risk 217 to "nothing tells them apart reliably".
- **R2-IC-3 is rejected.** It proposes a one-time code migration. That means a new kind of migration runner, and `lib/db` importing from `lib/settings`, to replace a preprocess of a few lines. Stages 5 and 8 both judged the preprocess proportionate.
- **R2-DC-5 is not #84's to fix.** Retry running `reply` instead of the skill already applies to every skill-only turn today, and `documentUnread` already refuses the LinkedIn case. It belongs to #82's helper or its own issue. #84 adds at most one Risk line.
- **R2-DC-11 is downgraded to a Nit (N8).** It is about writes to `contact` racing.
- **R2-SR-1 is downgraded to a Nit (N3).** It is about where Not doing and Risks sit.
- **R2-DC-4's separate `lnkd.in` and `/pub/` rules** are folded into C5's single after-redirect check.

## Round-1 status

| Round 1 | Finding                                                                                   | Status in round 2                                                                                                                                                                                                                                               |
| ------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 🔴   | Bug 4 does not exist; row-id tokens break grounding                                       | **Resolved.** Bug 4 is removed and tokens stay positional (line 109).                                                                                                                                                                                           |
| A2 🔴   | Privacy regressions: suggestions skip the early save; scheme-less addresses stop matching | **Partly resolved.** #97 hides found links during extraction, and core matching hides scheme-less forms. Still open: carrying #97's `alsoHide` over to rows (C7) and the trailing boundary (C8).                                                                |
| A3 🔴   | Chat links become rows and collide with job intake                                        | **Resolved.** The Add button needs a click and postings go to `read_posting`. Done when 8's test is trivial (C9).                                                                                                                                               |
| A4 🔴   | Read log and retiring do not fit how documents are stored                                 | **Partly resolved.** The read log and retiring are cut. The same clash comes back as "grouped under the address" (C3).                                                                                                                                          |
| A5 🔴   | The settings change breaks every model call                                               | **Partly resolved.** A preprocess is chosen and keeps old links on the resume. Still open: commit 1's type check and old cards (C1), and duplicates in old lists (C7).                                                                                          |
| B1 🟡   | Too much scope; land the bug fixes first                                                  | **Resolved.** The fixes are #97, single-repository reading is #98, and there are three types.                                                                                                                                                                   |
| B2 🟡   | LinkedIn fetch cannot work; teaser pages; PDF not tied to the row                         | **Partly resolved.** LinkedIn is never fetched by design, and Read is the upload. Still open: redirects get past the guard (C5), and the PDF can fail to group under the row (C3b).                                                                             |
| B3 🟡   | Read entry point undecided                                                                | **Partly resolved.** Read opens a new chat through `readLink`. Still open: conflict with #82's helper and "calls no model" (C4).                                                                                                                                |
| B4 🟡   | The conversation cannot do what the page does                                             | **Resolved,** possibly beyond what was needed. Chat editing adds C6.                                                                                                                                                                                            |
| B5 🟡   | Alternatives, Risks and Not doing missing                                                 | **Resolved.** All three are present; their placement is a Nit (N3).                                                                                                                                                                                             |
| B6 🟡   | No file list, phases or test cases                                                        | **Partly resolved.** Files, seven commits and a test table now exist. Still open: some tests cannot fail or are underspecified (C9), and files are missing (`app/profile/page.tsx` grouping, `lib/knowledge/ingest.ts`, `lib/ai/generate.ts`, `test/fixtures`). |
| B7 🟡   | Rules that cannot be tested                                                               | **Partly resolved.** The type table and the `ownLinks` rule are stated. Still open: the inputs `ownLinks` needs, how lookups match addresses (C2), and the definition of "garbage" (C10).                                                                       |
| B8 🟡   | ARCHITECTURE.md and DESIGN.md update list incomplete                                      | **Resolved.** The list is complete; mapping sections to commits is a Nit (N1).                                                                                                                                                                                  |

## Traceability matrix

| Action                 | Raw findings                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C1                     | R2-IR-1, R2-IR-2, R2-CB-1, R2-CB-2                                                                                                                                                                                                                                                               |
| C2                     | R2-ZO-2, R2-DC-7, R2-IR-3, R2-IR-4 (part), R2-IR-5, R2-IR-16, R2-CB-3, R2-CB-4 (part), R2-S9-1, R2-S9-2, R2-CO-1, R2-SR-4, R2-ST-9, Z8-2                                                                                                                                                         |
| C3                     | R2-IC-1, R2-DC-1, R2-DC-10, R2-ZO-4, R2-IR-7, R2-CB-7, R2-CB-17, Z8-1                                                                                                                                                                                                                            |
| C4                     | R2-DC-2, R2-IR-6, R2-CB-9, R2-CB-23 (part), R2-ZO-6, Z8-4                                                                                                                                                                                                                                        |
| C5                     | R2-DC-4, R2-CB-8, R2-CB-16, R2-S9-9, Z8-5                                                                                                                                                                                                                                                        |
| C6                     | R2-DC-3, R2-S9-7, R2-CB-4 (part), Z8-3                                                                                                                                                                                                                                                           |
| C7                     | R2-S9-5, R2-S9-10, R2-IR-9, R2-IR-11, R2-CB-5, R2-CB-6                                                                                                                                                                                                                                           |
| C8                     | R2-CO-2, R2-DC-8, Z8-6                                                                                                                                                                                                                                                                           |
| C9                     | R2-CB-10, R2-CB-18, R2-CB-19, R2-CB-22, R2-IR-8, R2-IR-13, R2-S9-8, R2-S9-18, R2-S9-19                                                                                                                                                                                                           |
| C10                    | R2-CO-3, R2-CO-4, R2-CO-5, R2-CO-11, R2-ST-1, R2-ST-2, R2-ST-3, R2-SR-2, R2-S9-3, R2-S9-4, R2-S9-11, R2-CB-11, R2-CB-23 (part)                                                                                                                                                                   |
| C11                    | R2-ZO-1, R2-ZO-3, R2-ZO-7, R2-IR-10, R2-CB-13, R2-CB-14, R2-DC-6, Z8-7                                                                                                                                                                                                                           |
| N1-N10                 | R2-S9-6, R2-S9-17, R2-IR-14, R2-CB-20; R2-SR-6, R2-ST-18, R2-DC-12; R2-SR-1, R2-SR-5, R2-SR-7; R2-SR-3, R2-SR-8, R2-CO-6, R2-CO-7, R2-CO-8, R2-CO-9, R2-CO-10, R2-CO-12; R2-CB-21; R2-IR-12, R2-CB-12, R2-CB-15; R2-DC-9; R2-DC-11, R2-IR-15; R2-ST-4 to R2-ST-17, R2-S9-12 to R2-S9-16; R2-ZO-6 |
| Rejected or downgraded | R2-IC-2, R2-IC-3, R2-IC-4, R2-DC-5                                                                                                                                                                                                                                                               |
