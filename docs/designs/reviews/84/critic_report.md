# Stage 7: Critic Review — design #84

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, FeatureRange lines 1-62.
Reviewers: `egm-design` (completed, feature-spec standard), `egm-structural` (completed, feature-spec standard), `egm-style` (completed). One round; review only, no resolution (per the task brief).

## Part 1: Design Critic (`egm-design`)

Checked against lib/skills/import-document.ts, lib/skills/import-github.ts, lib/ai/placeholders.ts, lib/ai/generate.ts, lib/knowledge/ingest.ts, lib/knowledge/facts.ts, lib/settings/index.ts, app/forms.ts, lib/web/page.ts, lib/db/migrations/0001-initial.ts. Verdict: not ready (3 Blockers, 9 Majors, 5 Nits).

### 🔴 DC-1. No alternatives considered (lines 1-62)

Unweighed options: links in the `contact` setting vs a `links` table; `documents.source_url` vs a link id on `documents`; placeholders by row id vs by value or hash; auto-reading chat links vs suggesting them; LinkedIn wall heuristic vs asking for the PDF up front. Add Alternatives with trade-offs for at least storage, placeholders and chat intake.

### 🔴 DC-2. No Risks & Mitigations (lines 5-62)

Cover at least: retiring facts when a re-read fails or hits duplicate content; contact details leaking through scheme-less addresses; other people's data from LinkedIn teaser pages; the settings migration.

### 🔴 DC-3. Chat links clash with job intake (lines 15, 57)

ARCHITECTURE.md line 101 sends a pasted link through `read_posting`; line 103 connects a company from any address. No rule tells the user's own link from a posting, careers page or article. A pasted posting URL would become a profile row and be read into facts about the user, which then prove requirements in reviews — breaking the honesty guarantee. Contradicts line 16's "Nothing is added without the user". Say who decides and on what signal, or make chat links suggestions; add a Done-when case that a pasted posting does not become a row.

### 🟡 DC-4. Re-read collides with content-hash dedup (lines 24-25, 55; ingest.ts; import-document.ts:86-96)

(a) unchanged page → no new document → "last read" never moves; (b) text already stored from an upload → row shows never read; (c) a page reverting to a stored earlier version → old facts retired, insert conflicts, link ends with zero facts. Never says retiring happens only after a successful read with new content; a failed read, wall or duplicate must retire nothing. State when retiring happens and where "last read" lives for a read with no new document.

### 🟡 DC-5. GitHub rows do not fit one-document-per-link (lines 24-25, 29, 55; import-github.ts:69-99)

One document per repository; unchanged repos skipped. Retiring a profile row's earlier facts would retire unchanged repos' facts with no replacement; re-reading all breaks "Spending once" (ARCHITECTURE.md line 113). A repo document can belong to a profile row and a repo row. Repos read during onboarding have no `source_url`. `import_github` input is `{ username }` only; single-repo needs a named input change.

### 🟡 DC-6. Edited and removed facts on re-read (line 25; facts.ts)

`changeFact` keeps the edit in the same document with `replaces`; a re-read extracts a fresh unedited version, so the user sees both. A fact removed via `removeFact` comes back on re-read, against rule 7. The "corrected fact" analogy is a different mechanism (one-to-one via `replaces`). Suppress re-extracted facts matching edited or removed ones; add a Done-when case.

### 🟡 DC-7. Contact details can leak to the provider (lines 23, 36; placeholders.ts)

Stored with `https://` added, but documents write `github.com/you` or `www.you.dev`; whole-address matching on the stored form stops hiding scheme-less forms that are hidden today. Boundaries undefined: is `github.com/you/repo` "other text" (username leaks)? trailing `/ . )`? Match ignoring scheme, `www.` and trailing slash; define the boundary (not preceded by `@` or a word character; followed by end, space or punctuation); decide on continuing paths; test each case.

### 🟡 DC-8. Bug 4 is not shown to exist (lines 37, 48)

`generate.ts` rebuilds placeholders per call and restores outputs and tool results before storage (185, 254, 271, 321); `lib/applications/pdf.tsx` builds the header from `contact` directly. Row-id tokens lengthen every prompt, and a removed row's token cannot be restored. Name the stored artifact, or drop bug 4; if kept, give the token format and what a deleted row's token becomes.

### 🟡 DC-9. Settings migration unspecified (lines 23, 54; settings/index.ts:58-67)

`getSetting` parses with the current Zod schema; once `links` becomes objects, every existing `contact` (a string array today) fails to parse — breaking placeholders and so every model call (generate.ts 148) and the Profile page. "Moved over once" names no mechanism (SQL migration vs schema preprocess). Stored form is already an array; commas are only the form input (app/forms.ts 113). Name the mechanism; it must run before the new schema is read.

### 🟡 DC-10. LinkedIn wall detection incomplete; risks storing other people's data (lines 17, 31)

LinkedIn often answers bots with HTTP 999 or a public teaser page (name, headline, "People also viewed") — neither a redirect nor only a sign-in prompt. Reading it stores teaser text or other people's facts as the user's: bug 2's harm again. Treat 999 and pages lacking full profile sections as the wall, or never fetch LinkedIn; add a teaser fixture.

### 🟡 DC-11. The conversation cannot do what the page can (lines 9-17)

Covers only adding from chat. Not covered: Read/re-read, change type, flip on-resume, remove, accept suggestion, upload the LinkedIn PDF. Suggestions appear only on the Profile page. Name the card carrying these controls and the skill or button for each.

### 🟡 DC-12. Architecture changes under-declared (lines 15, 32, 60)

Is Read a new skill (Skills table) with its own typed result and renderer (rule 6)? Which component renders "the chat's card shows the row"? `import_document` takes `origin: "upload" | "chat"`, no source URL or row id input. Line 60 omits the Skills table, the `settings` row, and the `contact` comment.

### 🟢 DC-13. Line 3: dependencies on #82-#83 and what #85-#88 rely on are unstated.

### 🟢 DC-14. Lines 11, 13: unlimited rows, no word on header wrap/truncate with many on-resume links.

### 🟢 DC-15. Lines 12-13: a GitHub repository address guessed as GitHub (on-resume by default); probably "project" (off). Say which.

### 🟢 DC-16. Lines 14, 17: no failure states besides the wall (challenge page, gone, empty, zero facts); "read 3 Nov, 0 facts" is ambiguous.

### 🟢 DC-17. Lines 5-17: no Non-Goals (scheduled re-reads, signed-in LinkedIn, links for anyone but the user).

## Part 2: Structural (`egm-structural`)

Verdict: needs revision. Heading hierarchy and Markdown are sound (H1, Why, What the user sees, Design with Data / Reading by type / Placeholders / Picking up links from pages, Bugs this fixes, Done when). Against the feature-spec standard: Problem, Architecture and Goals are covered; Non-Goals, Alternatives and Risks are missing.

### 🔴 SR-1. No Alternatives Considered (lines 1-62)

Every decision is stated as the only path: typed rows (11), eight fixed types (12), `source_url` as the read log (24), retiring facts on re-read (25), row-id placeholders (37), suggestions over silent adding (16, 41), the LinkedIn PDF fallback (17). The standard fails a spec that "proposes a single path without proving that other viable designs were considered and rejected." Obvious candidates: keep one field and fix the four bugs; a separate read log; fewer types; position placeholders with a migration. Add "Alternatives considered" after Design.

### 🟡 SR-2. No Risks & Mitigations

Scattered or unanswered: no limit on rows (11) with no scaling bound for reading, storage or header; skipping robots.txt (30) should be stated as accepted policy (consistent with ARCHITECTURE.md line 92); lines 15/30 do not say user- and chat-given addresses keep the "a link to this machine is never tried" safeguard (ARCHITECTURE.md 79-80); text-based LinkedIn wall detection (31) can false-negative and store sign-in text as facts; a re-read that returns less loses facts (25). Add "Risks and limits".

### 🟡 SR-3. No Non-Goals

Sibling design 82 has "## Not doing" (line 68). Limits here are buried clauses (14, 16); unstated: scheduled re-reading, LinkedIn sign-in/cookies, whether other people's links are ever kept. Add "## Not doing".

### 🟢 SR-4. Line 12 punctuation (semicolon between portfolio and blog hosts).

### 🟢 SR-5. "Bugs this fixes" (43-50) is problem material placed after Design; Why (7) covers bug 2 only loosely; no sibling has the section. Make it an H3 under Why, or have line 7 point to it.

### 🟢 SR-6. Line 25 is behaviour under "Data" (move to Reading by type); line 41's "profile-shaped links above" points back two sections and repeats line 16 in a one-bullet subsection.

### 🟢 SR-7. Line 60 update list omits ARCHITECTURE Privacy (line 125) and the `documents` Data row, and does not say whether DESIGN.md changes for the Profile page; siblings 82 (65) and 83 (91) list DESIGN.md; AGENTS.md requires it in the same commit.

### 🟢 SR-8. No "Depends on:" line (designs 83 and 86 have one), though line 15 relies on chat cards #82 changes; references on lines 3 and 60 are plain text, not links.

## Part 3: Style (`egm-style`)

Close to clean: no hyperbole, buzzwords or taglines; follows AGENTS.md plain words. Findings are vague or inconsistent wording and two claims broader or narrower than the behaviour.

### 🟡 ST-1. Line 30: the robots.txt reason does not cover chat links

"Read is pressed by the user, so robots.txt does not apply." Line 15 reads chat links "at once" with no button. ARCHITECTURE.md line 92 states the real rule ("an address the user gives is read because they asked"). Reword: "The user gave the address, so robots.txt does not apply."

### 🟡 ST-2. Line 54: "right for common hosts" cannot be verified

Point to line 12's list: "the guessed type is right for every host listed under What the user sees."

### 🟡 ST-3. Line 25: "marks what relied on them stale" does not say what is marked

Unbounded (reviews, documents, matches, learnings?) and untested by Done when. Name it, or say it cannot be named yet.

### 🟡 ST-4. Line 16: "a personal domain on the resume" is not an applicable rule

Must it match the user's name or email domain, or be the only bare domain? Lines 41 and 58 depend on it. State the rule.

### 🟢 ST-5. Line 3: "one after another in that order" is redundant.

### 🟢 ST-6. Line 12: comma splice misreads the host-to-type map; use a semicolon.

### 🟢 ST-7. Line 14: unclear "It"; "only on the user's say" is informal. "A link is read again only when the user presses Read."

### 🟢 ST-8. Line 15: name "the chat's card" (the read's result card), per one-result-one-renderer.

### 🟢 ST-9. Line 16: "Nothing is added without the user" lacks an object: "until the user clicks it."

### 🟢 ST-10. Lines 23, 54: "comma links" is coined; use "comma-separated links".

### 🟢 ST-11. Line 30: "downloaded first, then Lightpanda" — "then loaded in Lightpanda".

### 🟢 ST-12. Line 36: "hidden" and "replaced" for one operation; use "replaced" (ARCHITECTURE.md line 125).

### 🟢 ST-13. Line 46: "past eight" → "with more than eight links".

### 🟢 ST-14. Line 55: says "replaces" where line 25 says "retired as history", and omits the edited-fact exception from Done when.

### 🟢 ST-15. Line 58: "adds none silently" implies some are added otherwise; drop "silently".
