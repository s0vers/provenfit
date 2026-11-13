# Round 2, Stage 6: Comprehension Test — design #84

Target: revised `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`. FeatureRange 1-143, DetailedRange 144-228. Reviewer: `egm-comprehension` (completed), reading the document alone.

## What this proposes

Today a user's links are one comma-separated text field. This design replaces it with a list of rows. Each row stores `{ url, kind, onResume }`, and `kind` is one of `linkedin`, `github` or `site`.

- The type is guessed by `linkKind` and the user can change it. The type decides how Read works: GitHub imports the account's repositories; Website fetches the page; LinkedIn is never fetched — the user uploads LinkedIn's "Save to PDF" file instead, and a guard in `readPage` refuses `linkedin.com/in/…` everywhere.
- Read opens a new chat. Facts from a page or PDF are grouped under a document named by the link's address.
- Import cards offer "Add to links" buttons, filled by the page's own address plus `ownLinks`, a guess at which addresses in the text are the user's profiles.
- In a chat, the agent can add, retype, toggle or remove links through a new `links` input on `save_settings`.
- Placeholder redaction matches a link by its normalised "core" with a boundary rule. The resume header lists only the `onResume` rows, in short form.
- Old stored lists of plain strings are upgraded on read by a `z.preprocess`, not by a SQL migration.
- The work is planned as seven commits, each tied to numbered "Done when" checks.

## How the existing system works, per this document

- `contact.links` is a comma-separated list of addresses inside the `contact` setting.
- `getSetting("contact")` is read by `prepare()` before every model call.
- `lib/ai/placeholders.ts` swaps contact details, including numbered `[LINK_n]` tokens, for placeholders before text goes to a model, and swaps them back afterwards.
- `import_document` reads uploads or URLs into facts stored under `documents`. Documents are unique by their text, so an unchanged page is a duplicate. `import_github` imports repositories, one document per repository.
- A separate follow-up ships first and fixes three bugs: adds the scheme when a link is read, stops `rememberContact` saving every link it finds (and drops the eight-link cap), and replaces the email before the links.
- Tasks run per chat (`startTask`), at most one per chat. #82 adds `newThread` and removes `generalThread()`.
- `readPage`/`publicFetch` fetch pages and refuse addresses on this machine; the robots.txt rule does not apply to addresses the user gives.

The reviewer could paraphrase every section; no section-level Blockers.

## Findings

1. 🟡 **R2-CO-1. The "same-address rule" is referenced but never named; lookups do not say core or exact** (45-46, 59, 71, 97, 103, 130). Storage is raw, uniqueness is by core (59). `readLink` "find the row with that address" (71), `addLink` "already a row" (97), `save_settings` "the row with that address" (103) and removal do not say which. Example: stored `https://www.you.dev/`, user says "remove you.dev". Name the rule at 59 and state that every lookup compares cores.
2. 🟡 **R2-CO-2. The placeholder boundary rule has no trailing side** (111, 139). Is `you.dev` replaced inside `you.devices`, `you.dev.evil.com`, `you.dev/blog`? For `/blog` the optional `/` is consumed, leaving `[LINK_1]blog`, restored as `<stored address>blog`. Done when 11 tests only the leading side.
3. 🟡 **R2-CO-3. Risk 216 cites follow-up behaviour not in line 8's list** ("the follow-up replaces every link a document holds during its own extraction call"). Which follow-up (#97 or #98), and where is this defined?
4. 🟡 **R2-CO-4. Lines 13 and 8 contradict on today's behaviour.** Line 13: a chat link is "read but never kept". Line 8 (and 217): `rememberContact` saves every link it finds today. Does 13 describe the state after #97, or does `rememberContact` skip the source URL?
5. 🟡 **R2-CO-5. Where "That is not a link." appears is unclear** (201 vs 71, 198). Line 201 implies a task failure in chat; `readLink` parses `url` with zod first (71) and errors on the Profile page without a chat (198).
6. 🟢 **R2-CO-6.** `task.step` and `progress` (74) are explained only by reference to `importMyGithub`.
7. 🟢 **R2-CO-7.** Undefined terms: "Needs-you card", "next-step chips", "In the conversation first" (98); "22-callable cap", tool vs skill (103); "render path" (124).
8. 🟢 **R2-CO-8.** What `origin: "chat"` / `"upload"` changes (64-65) is not explained.
9. 🟢 **R2-CO-9.** Line 57 "moves here from `lib/github/read.ts`, which imports it" first reads as already importing it.
10. 🟢 **R2-CO-10.** Lines 20 and 23: say once that "Upload PDF" is the Read control with a LinkedIn label.
11. 🟢 **R2-CO-11.** Line 8 cites the prerequisite as a file section; line 227 as #97. Give both on line 8.
12. 🟢 **R2-CO-12.** One sentence on what #82's `newThread` returns would make line 73 self-contained.

## Verdict

Readable end to end, and its parts connect. Five Majors (core vs raw lookups, trailing boundary, the unexplained follow-up behaviour in Risks, the contradictory description of today's link-keeping, and where the "not a link" error appears); no Blockers.
