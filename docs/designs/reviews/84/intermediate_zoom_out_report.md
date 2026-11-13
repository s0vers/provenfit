# Stage 8: Intermediate Zoom Out — design #84

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, lines 1-62 (unchanged since Stage 5). Reviewer: `egm-zoom-out` (completed), given the Stage 5-7 reports.

Verdict: **Not ready. The fix is to make the design smaller, not to add sections.** Answering all ~60 earlier findings would roughly triple the document, mostly defending parts that need not exist. Four cuts plus one reuse remove about two thirds of the Blockers and Majors.

Orchestrator spot-checks (not by the reviewer): `lib/ai/generate.ts` calls `hide` and `restore` only inside each call (lines 162-185, 247-321), confirming bug 4 is not real; `lib/skills/import-document.ts:40-52` confirms `rememberContact` saves links before the model call so they are hidden (ZO8-3); `lib/settings/index.ts:64` stores links as `z.array(z.string())`; `app/forms.ts:106` has the `.max(8)` cap.

## Findings

### 🔴 ZO8-1. Cut the design to a smaller shape; adding text will not fix it

- Whole document; mainly lines 12-13, 17, 23-25, 29-31, 37, 54-56.
- Four elements not needed for the Why (line 7): the 8-value editable `kind`; `documents.source_url` as a read log with "last read / N facts"; retiring facts on re-read; fetching LinkedIn then detecting the wall.
- Smaller shape:
  - **Rows** `{ id, url, onResume }`; `onResume` defaults by host when added; the reader is chosen by host at Read time (github.com → `import_github`, linkedin.com → upload, else `import_document` with `url`).
  - **Read** runs the existing skills and shows their existing cards (`components/results/import-document.tsx`, `github.tsx`). No new skill, renderer or column.
  - **Facts to a link:** pass the row's address as the `name` `import_document` already takes and `documents.name` already stores. No schema change.
  - **Reading again:** keep "Spending once" (unchanged text returns `duplicate`); changed text adds facts and learning-loop step 3 handles conflicts. Retiring becomes a "Not doing" line.
  - **LinkedIn:** Read is the Save-to-PDF upload (existing `uploadDocument`, app/actions.ts:366); never fetched.
- Removes: ZO-2, ZO-3, ZO-7, ZO-9, ZO-11; IC-1, IC-2, IC-4; CO-2, CO-3, CO-4, CO-9; DC-4, DC-5, DC-6, DC-10, DC-15, DC-16; ST-2, ST-3, ST-14; most of DC-2 and SR-2.
- Costs: the "read 3 Nov, 14 facts" line (14) and replacing facts on re-read (55). Nothing in Why needs either.

### 🔴 ZO8-2. Ship the bug fixes first, on the existing `string[]`

- Lines 23, 36, 41, 43-50, 54.
- Stored form is already `z.array(z.string())`; commas exist only in the form input (app/forms.ts:113). "Existing comma links are moved over once" describes a migration of data that is not there.
- Bug 1: add `https://` when reading (`lib/web/page.ts:89`), not when storing. Bug 2: stop `rememberContact` saving links; drop `.max(8)` (app/forms.ts:106). Bug 3: hide the email before links, or match on boundaries (placeholders.ts:29-30).
- Storing links unchanged also removes DC-7 (the leak exists only because line 23 rewrites the stored value). DC-9 shrinks to a one-line `z.preprocess` mapping a string to `{ url, onResume: true }`; no SQL migration. Promotes ZO-6.

### 🟡 ZO8-3. New: line 41 removes a privacy safeguard

- Lines 16, 41. `rememberContact` runs before `extractFacts` on purpose (import-document.ts:41-43: saved "before the model is asked anything, so the model call that follows already hides them"). If found links become suggestions only, the user's own `linkedin.com/in/…` and `github.com/<user>` reach the provider unhidden during import, against ARCHITECTURE "Privacy" (line 125).
- Fix: hide profile-shaped links found in that document for that call without saving them, and state that the suggestion change keeps this hiding.

### 🟡 ZO8-4. Chat intake needs one sentence; DC-3 is overstated as a Blocker

- Lines 15, 57. `import_document`'s description already limits `url` to "their own web page" (import-document.ts:70); postings go to `read_posting`, companies to `connect_board`.
- Fix: "a page read through `import_document`'s `url` offers an Add-to-links button on its card", the same suggestion as line 16. Resolves DC-3, ZO-4, IC-5, CO-8 (a duplicate becomes "already a row"), ST-1, and removes pending-suggestion state (ZO-5). Keep a Done-when case that a pasted posting does not become a row.

### 🟡 ZO8-5. Conversation parity by reuse, not six new controls (DC-11 too wide)

- Lines 9-17. Add and Read through existing import cards and the Add button; on-resume and remove by extending `save_settings`; the LinkedIn PDF through the composer's attach. Keeps one result, one renderer.

### 🟡 ZO8-6. Structural sections should be a few lines each (DC-1, DC-2, SR-1 overstated as Blockers)

- Alternatives: one load-bearing choice, "fix the bugs on the existing list" vs "typed rows with reading", 3-4 lines.
- Risks, after cuts: robots.txt policy (ARCHITECTURE.md:92); the "link to this machine is never tried" safeguard still applies to user-given links; ZO8-3.
- Not doing: retiring on re-read, fetching LinkedIn, scheduled re-reads, link types, keeping other people's links. Answers SR-3 and DC-17.

### 🟡 ZO8-7. Earlier proposals to reject

- IC-1 (`link_reads` / `lastRead`), IC-2 (mark-and-sweep, changed result shapes), DC-4/DC-5 fixes: machinery for the read log and retiring that ZO8-1 removes.
- IC-3 (kind-named placeholders) and DC-8's token format: solve bug 4, which does not exist. Delete line 37 and bug 4; do not redesign the token.
- DC-10 (HTTP 999 and teaser fixtures): detail on a fetch that should not happen.
- DC-14 (header wrapping): speculative.

### 🟢 ZO8-8. "Stale" exists; name it (CO-3, ST-3 overstated)

- `removeFact` (lib/knowledge/facts.ts:72) and `afterFactRetired` (lib/learning/questions.ts:53, marks citing matches and applications stale) already do this. One clause settles it if retiring stays.

### 🟢 ZO8-9. DC-6 is a general re-import limitation

- A removed fact returning on a changed re-read already happens with any re-uploaded document. Record under "Not doing".

### 🟢 ZO8-10. Leave "Bugs this fixes" where it is (SR-5); moving it is churn.

## Earlier findings still valid after the smaller shape

- ZO-8: the Profile-page precedent (line 32) does not exist.
- ZO-12, SR-7: line 60's ARCHITECTURE.md/DESIGN.md update list is incomplete.
- ST-4: the "personal domain on the resume" rule (line 16) still needs stating.
- ZO-13, DC-13, SR-8: series dependencies (line 3).
- Style nits ST-5 to ST-15.
