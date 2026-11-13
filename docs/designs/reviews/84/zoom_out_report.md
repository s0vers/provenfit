# Stage 5: Initial Zoom Out — design #84

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, lines 1-62.
Reviewers: `egm-zoom-out` (completed), `egm-inventive-catalyst` (see second part).
Goldfish context: ARCHITECTURE.md, AGENTS.md, DESIGN.md; reviewers could read the code.

## Part 1: Zoom Out (`egm-zoom-out`)

The reviewer read lib/skills/import-document.ts, lib/ai/placeholders.ts, lib/ai/generate.ts, lib/skills/import-github.ts, app/actions.ts, app/forms.ts, lib/web/page.ts and lib/db/migrations/0001-initial.ts to check claims. Bugs 1-3 are confirmed in the code. Bug 4 does not appear to exist as written.

### 🔴 ZO-1. Bug 4 (and line 37) looks like a bug that does not exist

- Lines 37, 48, 50.
- Placeholders are applied and removed inside one model call (`lib/ai/generate.ts:162-185`, `247-321`): the prompt is hidden, the output is restored before returning. Stored messages hold real values, not `[LINK_n]`. History sent on a later turn is hidden again with the current list, so numbering is consistent within each call. No older chat holds a placeholder whose meaning could change, so "a test that fails before the fix" cannot be written.
- Either show the stored path that keeps a positional placeholder, or drop line 37 and bug 4.

### 🟡 ZO-2. The 8-value user-editable `kind` is not earned (Rule 1)

- Lines 7, 12, 13, 23, 29-31.
- Only three behaviours depend on type: GitHub runs `import_github`, LinkedIn gets wall handling, everything else runs `import_document`. All three can be derived from the host at read time. `kind`'s only other job is the `onResume` default, set once at row creation and stored. The header shows no type label.
- Simpler: rows `{ id, url, onResume }`; derive the reader from the host at read time; set `onResume` from the host when the row is added. Removes the type-guessing migration and an e2e path (line 61).

### 🟡 ZO-3. Keying a row's reads on `documents.source_url` conflicts with de-duplication and GitHub storage

- Lines 24, 25, 29, 55.
- `documents` is unique on `(collection, content_hash)`; `import_document` returns early with `duplicate: true` and stores nothing when the text was already read (`import-document.ts:86-96`); `import_github` stores one document per repository, named `repo.fullName`, skipping unchanged ones (`import-github.ts:88-96`).
- Consequences: re-reading an unchanged page creates no document, so "last read" never moves; a page whose text matches an earlier upload gets no `source_url`; a GitHub profile row has N repo documents, so "fact count from source_url" is undefined; the doc does not say whether re-reading unchanged content replaces facts (line 55) or is skipped under "Spending once".
- Decide what identifies a read (row id on the document; read time and count on the row; or `documents.name`/`origin`) and state what Read does on unchanged content.

### 🟡 ZO-4. A chat link becoming a contact row brings bug 2 back

- Lines 15, 57.
- Most chat links are postings (`read_posting`) or company sites (`connect_board`), not the user's profiles. Adding every chat link as a row recreates "other people's links in my header". Limit it to links the user gives as their own (the line 16 profile-shaped test, or the model calling `import_document` with `url`).

### 🟡 ZO-5. Profile-page-centred design breaks conversation-first

- Lines 11-17, 39-41.
- AGENTS.md: "Anything a page can do, a reply or a button in the conversation can do." The doc does not say how, from the conversation, a user removes a row, flips on-resume, re-reads, or accepts a suggestion, nor where suggestions (line 16) are held.
- Simpler: carry suggested profile links on the `import_document` result card as one-click Add buttons, so the suggestion is the card, with no pending-suggestion state. Name the Read result's card (Rule 6).

### 🟡 ZO-6. Independent changes bundled into one design

- Whole document.
- Bundles a migration, type guessing, per-type reading, single-repo reading, LinkedIn wall detection plus attributed PDF upload, auto-reading chat links, suggestions, the on-resume switch and two placeholder fixes. Bugs 1, 2 (stop `rememberContact` adding every link; drop the 8-link cap at `app/forms.ts:106`) and 3 each ship alone and need none of the rows, typing or reading.
- Land the fixes first, then rows plus Read; defer LinkedIn and single-repo reading.

### 🟡 ZO-7. The LinkedIn path is built for a fetch that almost always fails

- Lines 17, 31, 56.
- Anonymous LinkedIn profile fetches nearly always hit the wall, so the design pays for detection, a failed state and an extra fetch to fall back to PDF almost every time.
- Simpler: for a LinkedIn row, Read is the "Save to PDF" upload, never a fetch. Reuse `uploadDocument` / `import_document` (origin `upload`, `app/actions.ts:366-407`); only the link to the row is new.

### 🟢 ZO-8. The precedent at line 32 does not exist

- No GitHub import on the Profile page; `importMyGithub` (`app/actions.ts:302`) starts from the conversation card `components/results/connect-github.tsx`. The pattern (`startTask` → `runSkill` → `addMessage`) is right, but a Read pressed on the Profile page then shows its card in the general thread; say so.

### 🟢 ZO-9. Single-repository reading may be YAGNI

- Lines 29, 55. `import_github` takes only `username`. The user's repos are already read through their profile. Keep only for repos outside their account, and say so in Why.

### 🟢 ZO-10. Bug 3 fix could be simpler

- Lines 36, 47. In `placeholders.ts:29-30` links are swapped before the email. Swapping the email first is a one-line fix; boundary matching also works. Neither needs row ids.

### 🟢 ZO-11. Line 31 drops into implementation detail

- `/authwall`, `/login` redirect paths. Goes away if ZO-7 is adopted.

### 🟢 ZO-12. The ARCHITECTURE.md update list (line 60) is incomplete

- Also affected: Skills rows for `import_document` (reads links) and `import_github` (single repo); `documents` in Data; possibly Privacy; Onboarding/settings, where the contact shape changes.

### 🟢 ZO-13. Series context at line 3 is unexplained

- One line on what #84 depends on from #82-#83 and what later issues need from it.

**Verdict:** Not ready. Fix ZO-1 first, then data identity (ZO-3), chat-link scope (ZO-4) and the conversation surface (ZO-5). Cutting `kind` (ZO-2) and splitting scope (ZO-6, ZO-7) would make the design smaller.

## Part 2: Inventive Catalyst (`egm-inventive-catalyst`)

Read lib/skills/import-document.ts, lib/skills/import-github.ts, lib/knowledge/ingest.ts, lib/knowledge/facts.ts, lib/ai/placeholders.ts, lib/ai/generate.ts, lib/db/migrations/0001-initial.ts. Goal is clear. Two false compromises in the data design, both from one column doing two jobs; one bug whose cause the code does not support.

### 🟡 IC-1. `documents.source_url` is both provenance and the read log

- Lines 23-24; also 14 and 54.
- `documents` is `unique (collection, content_hash)` (0001-initial.ts:22); `import_document` returns `duplicate: true` and writes nothing when the text is stored (import-document.ts:86-96), and stores nothing when no fact survives grounding (116-125).
- Effects: re-reading an unchanged page never moves "last read"; a page earlier uploaded as a file, or read via another row, shows as never read; a zero-fact read looks like no read; editing a row's address cuts it off from its history, since the join is on the URL string, not the row id line 37 introduces.
- Fix (Segmentation): keep reads separate from documents, e.g. `link_reads (link_id, document_id null, read_at, facts)` or `lastRead { at, documentId }` on the row; on a duplicate, point the read at the existing document. Costs: a table must justify itself (Rule 1); a row field caches domain data in settings and goes stale, so the count should be computed from live chunks; rows cannot simply move to a domain table because `lib/ai/placeholders` reads them from settings and Rule 3 forbids `ai` importing a domain module.

### 🟡 IC-2. "Reading again retires earlier facts" treats a read as all-or-nothing

- Lines 25, 29; done-when 55.
- `import_github` skips stored repositories and re-stores only changed ones (import-github.ts:68-71) and names failed repositories for the next read (112-116). Retiring by URL would retire facts of unchanged and failed repos with nothing to replace them. Same for a page read that fails partway or falls back to Lightpanda and returns less.
- Fix (mark-and-sweep): a read records which documents it saw (new or duplicate); only facts from earlier documents of that link not seen are retired, only after a successful read, never for failed items, never on a sign-in wall. `chunks.retired_at` and `replaces` exist (0001-initial.ts:32-33), so "user-edited facts are never replaced" can be written as `replaces is not null`; state it.
- Costs: skills report what they saw (result shapes of `import_github` and `import_document` change); an edited fact lives beside newly read facts that may say the same thing — say whether conflict checking (learning loop step 3) runs.

### 🟡 IC-3. Bug 4 is not supported by the code; a real gap is missed

- Lines 37, 48, 50.
- `prepare()` builds the hide/restore map from current settings on every call (generate.ts:148); every output is restored before return/storage (185, 254, 321). No placeholder outlives its call; the failing test cannot be written.
- Real gap: `converse` captures the map once per turn, so a chat link that becomes a row mid-turn (line 15) is not hidden in tool outputs for the rest of the turn.
- Fix (Inversion): name placeholders by kind (`[LINKEDIN]`, `[GITHUB]`, `[PORTFOLIO_2]`) so position/id never matters and the model knows which link is which. Separately, rebuild the hide map after any tool that changes `contact`, or say why not.

### 🟢 IC-4. LinkedIn: fetch first, then guess the wall

- Lines 17, 31. The type is known before any read: offer the Save-to-PDF upload on LinkedIn rows from the start; keep wall detection only as a safety net.

### 🟢 IC-5. Chat links are added silently while page links need a click

- Lines 15-16. Chat links are also the entry for `read_posting` and `connect_board`. Only links read through `import_document`'s `url` input should become rows, shown on an undoable card with type guess, switch and Read; or route chat links through the same one-click suggestion as line 16.

No contradiction found in Reading by type (29-30) or the robots.txt exemption (30); both follow ARCHITECTURE "Finding a company's jobs".
