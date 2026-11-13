# Round 2, Stage 8: Intermediate Zoom Out — design #84

Target: revised design, lines 1-228 (unchanged since this round's Stage 5). Reviewer: `egm-zoom-out` (completed), given this round's Stage 5-7 reports, #82 and followups/84.md.

Verdict: no Blockers. Taken as four merged shapes rather than one patch per finding, the requested fixes do not bloat the design. Four findings are wrong or overstated (R2-IC-4, R2-DC-11, R2-DC-5, R2-IC-2); two proposed extras should be rejected (R2-IC-3's code migration, R2-ZO-6's helper). One feature, changing links from chat, is worth cutting. Nothing reopens a settled decision.

Orchestrator spot-check: `lib/skills/brief.ts:12-20` confirms `brief()` is an allow-list that returns only `saved`, `alreadySaved`, `collection` and `leftOut` for `import_document`, so R2-IC-4 is wrong.

## Findings

### 🟡 Z8-1. One rule — "a link's document is named by its row" — resolves R2-IC-1, R2-DC-1 (a, b, c), R2-ZO-4, R2-DC-10

- Lines 29, 48, 81-82, 132, 134, 184. One problem: documents are identified by text (`import-document.ts:86-96` returns before naming; `ingest.ts:44-45` skips copies), while the Profile page groups by `document.id` (`app/profile/page.tsx:19`).
- One paragraph in "Reading a link":
  1. When `import_document`'s `url` or `name` has the same core as a row, the name is the row's stored address (covers DC-1c).
  2. On a duplicate hit with such a name, one `update documents set name` — no model, so "Already saved" still costs nothing (covers IC-1, DC-1b).
  3. The Profile page groups non-user facts by `document.name` (one line in `groups()`; covers DC-1a, ZO-4).
- Compute `links` before the duplicate return (local regex, no model), so a re-read card still offers Add (DC-10).
- Cost: two uploads both named "resume.pdf" merge into one group — accept, or group by name only for link-shaped names. Add `app/profile/page.tsx` and `lib/knowledge/ingest.ts` to Files; test the same PDF from composer then row.
- Not cuttable: line 13 names ungrouped facts as part of the problem, and lines 38-39 send users down the composer path that breaks Done when 6.

### 🟡 Z8-2. One writer, `changeLinks`, resolves R2-ZO-2, R2-DC-7, R2-CO-1, R2-SR-4, R2-ST-9

- Lines 45, 59, 71, 97, 103, 130, 152-153, 157. One function takes `{ url, kind?, onResume?, remove? }[]`, matches by `linkCore`, enforces GitHub-only-for-profiles and the same-address rule, one read-modify-write. It absorbs `linkForm`'s rule (form becomes shape-only), the bodies of `addLink`/`changeLink`/`removeLink`, and `save_settings` `links` if kept. Naming the rule once answers whether lookups compare cores; `readLink`'s lookup (71) uses it too.
- Placement: rules stay in browser-safe `links.ts`; the writer touches the database, so it goes in `lib/settings/index.ts` or a sibling (line 52 promises `links.ts` imports no database code).

### 🟡 Z8-3. Cut "change links from the conversation"

- Lines 37, 103, 157, 173, 188, 220; Done when 10. R2-DC-3 is real: the reply model never sees the rows. But Why (12-14) never asks for chat editing; the Profile card, Add button and Read cover every requested flow; ARCHITECTURE "In the conversation first" (64-69) is about jobs; `save_settings` today covers only budget, notifications and skipped steps.
- Cutting removes R2-DC-3, a fourth writer (R2-DC-7), the prompt-budget risk (220), unmeasured schema tokens every round, commit 7, Done when 10 and its test.
- If kept: a `linksNote()` beside `githubNote()` (`lib/threads/setup.ts:106`), joined into `given` at `reply.ts:161`, listing rows as placeholders with type and resume state when there are rows; `save_settings` calls `changeLinks`.
- A scope question for the user, not a defect. Recommendation: cut.

### 🟡 Z8-4. `readLink` uses #82's helper with a title (resolves R2-DC-2 and R2-ZO-6)

- Lines 28, 69-75; Done when 4. #82 line 76 already requires one helper that names only untitled chats, so `runSkillAsTurn` exists by design. One sentence: `readLink` makes the chat with `newThread('general', 'Read <shown address>', …)` and starts work through the helper; `nameThread` never runs, and "calls no model" holds. Otherwise the test at line 182 ("one call") fails or #82's rule is bypassed.

### 🟢 Z8-5. LinkedIn guard: one rule, not three

- Lines 90-92, 134. `fetchHtml` returns the post-redirect address (`page.ts:103-105`), but a refused download is retried in the browser with the original link (`read.ts:39-50`). Rule: refuse a LinkedIn profile address as given and after redirects, checked before the status code, and never retry a LinkedIn refusal in the browser. This catches `/pub/` (redirects to `/in/`) and `lnkd.in` without a separate domain list. Rarer than a Major, but lines 92 and 134 say "never".

### 🟢 Z8-6. Trailing boundary: specify the trailing `/`

- Lines 110-111, 139. As written the optional `/` is consumed, so `you.dev/blog` → `[LINK_1]blog` → `you.devblog`. Rule: consume a trailing `/` only when nothing continues the address; the match must not be followed by a letter, digit, `-`, or `.`+letter. Tests: `you.devices`, `you.dev/blog`, `github.com/young`.

### 🟢 Z8-7. Agree with R2-ZO-1: move `reader` out of `lib/settings`

- Lines 62-65, 183. It is exactly what #98 changes (followups/84.md line 40), and its only caller is `readLink`. A three-case `switch` there also dissolves R2-ZO-7.

## Wrong or overstated

- **R2-IC-4 is wrong.** `brief()` is an allow-list (`brief.ts:14-20`); `messageLine` and the skill callable send only `brief(result)` (`reply.ts:67, 218`). At most add half a sentence that `links` is card-only.
- **R2-DC-11 is overstated.** `import_document` reads `contact` after the model call and writes it at once (`import-document.ts:110-115`); the window is milliseconds. With Z8-2 the link writers no longer race.
- **R2-DC-5 is not #84's.** `retryReply` re-runs `reply` after any failed skill-only turn today (`importMyGithub`, `doWithJob`, `connectGithubInChat`; `app/actions.ts:350-359`), and `documentUnread` already refuses the LinkedIn case. Belongs in #82's helper or its own issue; #84 adds at most a Risk line.
- **R2-IC-2 would make things worse.** Every stored link is on the header today; the upgrade keeps, not creates, that. Guessing `onResume` from `ownLinks` needs a contact-level preprocess on name and email, would silently drop real portfolios, and leans on the name-in-host heuristic R2-ZO-3 proposes dropping. Reword Risk 217 to "nothing tells them apart reliably".
- **R2-IC-3 adds more than it saves:** a new runner kind and `lib/db` importing `lib/settings` to replace a few-line preprocess. R2-ST-10 (move the rejected SQL migration to Alternatives) is a fair editorial nit.
- **R2-DC-4's `lnkd.in` and `/pub/` additions** fold into Z8-5.
- **R2-SR-1** (move Not doing and Risks above the plan) is a Nit; the series is inconsistent.

## Net effect on size

| Change                     | Effect                                                    |
| -------------------------- | --------------------------------------------------------- |
| Z8-1 rename on duplicate   | adds one database update                                  |
| Z8-1 group by name         | adds one line in the Profile page                         |
| Z8-4 title on the new chat | adds one sentence                                         |
| Z8-5 LinkedIn guard        | adds one check                                            |
| Z8-6 trailing boundary     | adds one clause                                           |
| Z8-2 `changeLinks`         | replaces three action bodies and `linkForm`'s GitHub rule |
| Z8-3 cut chat editing      | removes commit 7, Done when 10, Risk 220 and R2-DC-3      |
| Z8-7 move `reader`         | moves the table                                           |

The design stays about the same length, with fewer write paths.
