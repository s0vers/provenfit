# Consolidated review — design #84: Links as a list, each typed and read on request

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md` (62 lines, unchanged during the review).
Mode: consolidated (uninterrupted) EGM review, all five stages, one round each. Review only: no findings were resolved and the design was not edited.
Split: no implementation-plan header. FeatureRange = 1-62. Stage 9 audited lines 19-61 (Design to Done when) as the closest thing to a plan.
Goldfish context: ARCHITECTURE.md, AGENTS.md, DESIGN.md (Stage 6 read the document alone). Reviewers could read the code.

| Stage                      | Report                                                                   | Reviewers (all completed)                                        |
| -------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| 5 Initial Zoom Out         | [zoom_out_report.md](zoom_out_report.md)                                 | zoom-out (ZO), inventive-catalyst (IC)                           |
| 6 Comprehension            | [comprehension_report.md](comprehension_report.md)                       | comprehension (CO)                                               |
| 7 Critic                   | [critic_report.md](critic_report.md)                                     | design (DC), structural (SR), style (ST)                         |
| 8 Intermediate Zoom Out    | [intermediate_zoom_out_report.md](intermediate_zoom_out_report.md)       | zoom-out (ZO8)                                                   |
| 9 Implementation Readiness | [implementation_readiness_report.md](implementation_readiness_report.md) | implementation-readiness (IR), codebase-details (CB), style (S9) |

## Verdict

**Not ready to build.** The problem in Why is real: the code confirms bugs 1-3. But the design adds machinery the problem does not need, and that machinery is where nearly every Blocker comes from: a read log on `documents.source_url`, retiring facts when a link is read again, fetching LinkedIn and then detecting its sign-in wall, and row-id placeholders. Two changes would also make privacy worse than it is today. Several reviewers worked independently from the code and reached the same answer: **make the design smaller rather than longer.** Ship the three real bug fixes on the existing `string[]` first. Then add rows `{ id, url, onResume }` with a Read that reuses the existing skills and cards.

Orchestrator spot-checks of the code (done in the main context, not by reviewers):

- `lib/ai/generate.ts` hides and restores only inside each call (162-185, 247-321). Bug 4 is therefore not real.
- `lib/skills/import-document.ts:40-52` and `test/skills.test.ts:96-107` show that links are saved before the model call so that call hides them.
- `lib/ai/grounding.ts:55` treats only `\[[A-Z_0-9]+\]` as a placeholder.
- `lib/web/read.ts:48-50` returns the requested URL, not the final one, on the render path.
- `lib/settings/index.ts:64` already stores links as `z.array(z.string())`.
- `app/forms.ts:106` caps links at eight.

## 🔴 Blockers

**A1. Bug 4 does not exist, and its fix would break grounding.**

- Placeholders live only inside one `generate`/`converse` call and are restored before anything is stored. No older chat holds `[LINK_n]`, so line 50's "test that fails before the fix" cannot be written.
- Row-id tokens such as a uuid would fail `grounding.ts:55`'s `[A-Z_0-9]` pattern. Every fact or line that carries one would be marked ungrounded.
- **Action:** delete line 37 and bug 4 (line 48). Do not redesign the token.
- Sources: ZO-1, IC-3, DC-8, CB-3, CB-8, IR-10, S9-12; CO-1 in part.

**A2. Two changes reduce privacy.**

- **(a) Suggestions skip the early save.** Line 41 makes found links suggestions only. That removes the step that saves them before the model call. The user's own `linkedin.com/in/…` and `github.com/<user>` would then reach the provider unhidden on import. This breaks ARCHITECTURE Privacy and the existing test at `test/skills.test.ts:96-107`.
- **(b) Scheme-less addresses stop matching.** Line 23 stores links with `https://` added, and line 36 hides only whole addresses. Together they stop hiding `github.com/you` and `www.you.dev` in text, which the substring match hides today.
- **Action:** hide the profile-shaped links found in a document for that call even when they are not saved. Store links as given and add the scheme only when reading (fixes bug 1 at `lib/web/page.ts:89`). Define a boundary rule that ignores scheme, `www.` and a trailing slash. Bug 3 has a one-line fix: hide the email before links (`placeholders.ts:29-30`).
- Sources: ZO8-3, CB-2, IR-9, DC-7, CB-7, S9-11, ZO-10, ZO8-2.

**A3. "A link given in a chat is read and added as a row" collides with job intake.**

- Per ARCHITECTURE, a pasted posting goes to `read_posting` and a company address goes to `connect_board`.
- As written, a posting URL becomes a profile row and is read into facts about the user. Those facts can then prove requirements in reviews, which breaks the honesty line. It also contradicts line 16's "nothing is added without the user".
- **Action:** one sentence fixes it. A page read through `import_document`'s `url` (whose description already limits it to the user's own page) offers an Add-to-links button on its card, the same suggestion as line 16. Add a Done-when case that a pasted posting does not become a row, and say what happens when the address is already a row.
- Sources: DC-3, ZO-4, IC-5, S9-1, IR-8, CB-12, CO-8, ZO8-4. ZO8-4 argues this is a one-line fix rather than a design flaw. It stays a Blocker until that line is written.

**A4. The read log and retiring model do not fit how documents are stored.**

- `documents` is unique on `(collection, content_hash)`. `import_document` returns `duplicate` and stores nothing for unchanged text. It also stores nothing when no fact survives grounding.
- `import_github` stores one document per repository and skips unchanged ones.
- As a result:
  - "last read" never moves on an unchanged re-read;
  - a page already uploaded shows as never read;
  - a zero-fact read looks like no read;
  - a GitHub profile row has many documents;
  - retiring by URL would wipe the facts of unchanged or failed repositories with nothing to replace them;
  - editing a row's address loses its history;
  - a removed fact comes back when the link is read again;
  - an edited fact sits next to a freshly extracted copy of itself.
- **Action (recommended, ZO8-1):** cut the read log and retiring.
  - Pass the row's address as the `name` that `import_document` and `documents.name` already have.
  - Keep "Spending once": an unchanged page returns `duplicate`.
  - Changed text adds facts, and learning-loop step 3 handles conflicts.
  - List retiring on re-read under Not doing.
  - This costs only the "read 3 Nov, 14 facts" line.
- **Rejected alternatives:** a `link_reads` table, mark-and-sweep retiring, and suppressing re-extracted facts (IC-1, IC-2, DC-4/5/6 fixes). Each one builds machinery for a feature that Why does not need.
- Sources: ZO-3, IC-1, IC-2, DC-4, DC-5, DC-6, IR-3, IR-4, CB-6, CB-10, CB-11, CO-2, CO-3, CO-4, S9-5, S9-6, ST-14, ZO8-1, ZO8-7, ZO8-9.

**A5. The settings change breaks every model call unless the upgrade is specified.**

- `getSetting` parses with the strict schema. Once `links` holds objects, a stored `string[]` makes `getSetting("contact")` throw, including in `prepare()` before every model call.
- "Existing comma links are moved over once" describes data that is not there: links are already stored as an array, and the commas exist only in the form.
- Moved links also need an `onResume` rule. Under line 13's defaults, existing X and blog links would silently leave the resume header.
- **Action:** a `z.preprocess` that maps a string to `{ id, url, onResume: true }`, or a named SQL migration (next id 0010) that runs before the new schema is read.
- Sources: DC-9, IR-2, CB-5, S9-2, S9-4, ZO8-2.

## 🟡 Majors

**B1. Too much scope in one design. Land the bug fixes first.**

- Bugs 1-3 each ship alone on the existing list:
  - bug 1: add the scheme when reading;
  - bug 2: stop `rememberContact` saving links and drop `.max(8)`;
  - bug 3: hide the email first.
- After that, add rows and Read.
- Cut the user-editable 8-value `kind`. Choose the reader from the host when Read runs, and set the `onResume` default from the host when the row is added.
- Drop single-repository reading unless Why names a need for repositories outside the user's account.
- Sources: ZO-2, ZO-6, ZO-9, ZO8-1, ZO8-2, DC-15.

**B2. The LinkedIn path is built around a fetch that almost always fails, and its detection cannot work.**

- LinkedIn usually refuses anonymous downloads. On the render path `readPage` returns the requested URL, so a redirect to `/authwall` is never seen.
- `import_document` discards `fetch_page`'s URL.
- Teaser pages (HTTP 999, or a public page with a "People also viewed" list) are neither a redirect nor "only the sign-in prompt". They could store other people's details as the user's facts.
- "Could not be read" has nowhere to be stored, so it would vanish on reload.
- How the PDF's facts attach to the row is not designed.
- **Action:** a LinkedIn row's Read _is_ the Save-to-PDF upload, through the existing `uploadDocument` and `import_document`. It is never fetched.
- Sources: ZO-7, ZO-11, IC-4, DC-10, CB-9, CB-13, IR-5, S9-9, S9-10, CO-2.

**B3. The Read entry point is undecided, and its cited precedent does not exist.**

- The Profile page has no GitHub import. `importMyGithub` starts from a conversation card.
- `startTask` needs a thread and allows one task per thread.
- **Action:** decide the action, the reporting thread (`generalThread()`?), whether the card appears there, and the behaviour when a reply is already running. Reuse the `importMyGithub` and job-button pattern.
- Sources: ZO-8, CB-1, IR-6, DC-12, CO-7.

**B4. The conversation cannot do what the page does.**

- Removing a row, flipping on-resume, reading again, accepting a suggestion and uploading the PDF are page-only.
- **Action:** reuse rather than build. Add and Read go through the existing import cards plus an Add button. On-resume and remove go through an extended `save_settings`. The PDF goes through the composer's attach. Name the result card (Rule 6).
- Sources: ZO-5, DC-11, ZO8-5, ST-8.

**B5. Alternatives, Risks and Not doing are missing.**

- The feature-spec standard rates the missing Alternatives as a Blocker (SR-1, DC-1, DC-2). This report downgrades that to a Major, following ZO8-6: short sections are enough.
- Alternatives: one paragraph comparing "fix the bugs on the existing list" with "typed rows plus reading".
- Risks:
  - the robots.txt policy;
  - the "never tried on this machine" safeguard for addresses the user gives;
  - A2.
- Not doing, matching sibling #82:
  - retiring facts on re-read;
  - fetching LinkedIn;
  - scheduled re-reads;
  - link types;
  - keeping other people's links;
  - removed facts returning after a re-import.
- Sources: SR-1, SR-2, SR-3, DC-1, DC-2, DC-17, ZO8-6.

**B6. No file list, phases or test cases (Stage 9).**

- This is expected for a feature spec, but it must exist before building.
- Files, from IR-1 and CB-4:
  - `lib/settings/index.ts`, `lib/ai/placeholders.ts`;
  - `components/profile/forms.tsx`, which has a duplicated `Contact` type;
  - `app/forms.ts`, `app/actions.ts`;
  - `lib/applications/pdf.tsx`, `lib/knowledge/ingest.ts`;
  - `lib/skills/import-document.ts`, `lib/skills/import-github.ts`, `lib/github/read.ts`;
  - `lib/skills/results.ts`, `lib/ai/grounding.ts`;
  - tests that assert current behaviour: `test/ai.test.ts:49-54` and `test/skills.test.ts:107, 113-119`;
  - `e2e/seed.sql`, which has no link rows, plus a local fixture rather than a live outside address.
- Sources: IR-1, IR-11, CB-4, CB-15, S9-19.

**B7. Rules that cannot be tested.**

- "a personal domain on the resume";
- "right for common hosts" (name the host-to-type table in one module, with its fallback);
- `twitter.com` as X;
- `linkedin.com/company` versus `/in`;
- GitHub profile versus repository address shapes;
- which operations must survive a reload.
- Sources: ST-2, ST-4, S9-7, S9-13, S9-14, IR-12, CO-9.

**B8. The ARCHITECTURE.md and DESIGN.md update list (line 60) is incomplete.**

- Also affected:
  - Privacy (line 125);
  - the Skills and Tools tables;
  - the `documents` and `settings` Data rows;
  - "Spending once", if Read bypasses the hash.
- Whether DESIGN.md changes for the Profile page must be stated. AGENTS.md requires both in the same commit.
- Sources: ZO-12, SR-7, IR-14, CB-15, S9-15.

## 🟢 Nits

- **N1. Series context.** Line 3 does not say what #84 depends on from #82 and #83. Add a "Depends on:" line, as #83 and #86 do. (ZO-13, DC-13, SR-8, CO-10)
- **N2. robots.txt.** Line 30's robots.txt sentence is already true in the code and does not cover chat links. Restate it as ARCHITECTURE's rule ("an address the user gives is read because they asked"), or drop it. (ST-1, S9-8, CB-14, IR-15)
- **N3. Undefined project terms.** Define in a few words, or link: placeholder, Lightpanda (or point to "Reading pages"), task, `import_github`, `import_document`, `rememberContact`, "the chat's card", "shots". (CO-1, CO-5 to CO-8, CO-11, S9-16)
- **N4. "Stale".** It already exists as `afterFactRetired`. Name it if retiring stays. (ZO8-8)
- **N5. Resume header.** Say where `onResume` filters and the exact display form. (IR-13, S9-18; DC-14 is speculative)
- **N6. Failure states.** States other than the sign-in wall (gone, challenge page, zero facts) are not shown. (DC-16)
- **N7. Wording.** (ST-5 to ST-13, ST-15, S9-2, S9-6, S9-17)
  - line 3 is redundant;
  - line 12 has a comma splice;
  - line 14 has an unclear "It";
  - "comma links";
  - "hidden" and "replaced" both describe one operation;
  - "past eight";
  - "adds none silently";
  - `kind` versus "type";
  - "rows" means both settings entries and UI rows;
  - the line 39 heading.
- **N8. Section order.** Line 25 is behaviour placed under Data. Line 41 repeats line 16. (SR-6) Leaving "Bugs this fixes" where it is follows ZO8-10 over SR-5.

## Contested or downgraded

- **DC-1, DC-2, SR-1** (missing sections as Blockers) → Major B5. A few lines each are enough, as ZO8-6 argues.
- **IC-1, IC-2, the DC-4/5/6 fixes and IC-3's kind-named tokens** are rejected as additions. They build machinery for a read log, retiring and a bug that the recommended shape removes (ZO8-7).
- **DC-10** (HTTP 999 and teaser-page fixtures) is moot if LinkedIn is never fetched. Its risk of storing other people's data is kept in B2.
- **DC-14** (header wrapping with many links) is speculative.
- **SR-5** (moving "Bugs this fixes") is churn.

## Traceability matrix

| Action | Raw findings                                                                                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1     | ZO-1, IC-3, DC-8, CB-3, CB-8, IR-10, S9-12, CO-1 (part), ZO8-7                                                                                                                  |
| A2     | ZO8-3, CB-2, IR-9, DC-7, CB-7, S9-11, ZO-10, ZO8-2 (part)                                                                                                                       |
| A3     | DC-3, ZO-4, IC-5, S9-1, IR-8, CB-12, CO-8, ZO8-4                                                                                                                                |
| A4     | ZO-3, IC-1, IC-2, DC-4, DC-5, DC-6, IR-3, IR-4, CB-6, CB-10 (part), CB-11, CO-2, CO-3, CO-4, S9-5, S9-6, ST-3, ST-14, ZO8-1, ZO8-7, ZO8-8, ZO8-9                                |
| A5     | DC-9, IR-2, CB-5, S9-2 (part), S9-4, ZO8-2                                                                                                                                      |
| B1     | ZO-2, ZO-6, ZO-9, ZO8-1, ZO8-2, DC-15                                                                                                                                           |
| B2     | ZO-7, ZO-11, IC-4, DC-10, CB-9, CB-13, IR-5, S9-9, S9-10                                                                                                                        |
| B3     | ZO-8, CB-1, IR-6, DC-12, CO-7                                                                                                                                                   |
| B4     | ZO-5, DC-11, ZO8-5, ST-8                                                                                                                                                        |
| B5     | SR-1, SR-2, SR-3, DC-1, DC-2, DC-17, ZO8-6                                                                                                                                      |
| B6     | IR-1, IR-11, CB-4, CB-15 (part), S9-19                                                                                                                                          |
| B7     | ST-2, ST-4, S9-7, S9-13, S9-14, IR-12, CO-9, CB-10 (part)                                                                                                                       |
| B8     | ZO-12, SR-7, IR-14, CB-15, S9-15                                                                                                                                                |
| N1-N8  | ZO-13, DC-13, SR-8, CO-10; ST-1, S9-8, CB-14, IR-15; CO-1, CO-5 to CO-8, CO-11, S9-16; ZO8-8; IR-13, S9-18, DC-14; DC-16; ST-5 to ST-13, ST-15, S9-17; SR-4, SR-5, SR-6, ZO8-10 |
