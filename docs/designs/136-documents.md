# Wave C: documents a user would send

Design only. It covers s0vers/provenfit#136, the v1 comparison (`recordings/v1-vs-now.md`), #131, the data gap and
#125, so wave C can start at full speed. It changes no code, and no screen rule here goes into DESIGN.md or
ARCHITECTURE.md until the user has answered the questions at the end (see `CLAUDE.local.md`: never invent the
interaction rules).

Every item below names:

- what the user sees;
- the files;
- the test that fails first;
- the check in the app: on a `pg_dump` copy of the user's database, a production build, the real model, driven in
  the browser and recorded to `recordings/wave-c-<item>-<date>.webm`, with what was expected and what was seen
  written in the report.

Honesty and reliability stay as they are:

- every line the agent writes traces to a fact and passes the claim check;
- a line the user types is theirs and is never checked;
- nothing is dropped without being listed;
- the floor keeps a resume as full as the user's own.

## Part 1: document quality (worker 1)

### 1. The cover letter reads as a letter (#136, point 1; v1 change 1, build)

- **User sees:**
  - a header like the resume's, then the date, the company, and "Re: <job title>";
  - "Dear <Company> hiring team,";
  - a paragraph on why this company and role, in the posting's own words and never invented;
  - two paragraphs on the user's most relevant proven work;
  - one paragraph stating any gap plainly, when the posting asks for something no fact covers;
  - "Sincerely," with the user's name under it.

  240 to 330 words, with no clichés ("excited to apply", "passionate").

- **How:**
  - The letter's schema gains `greeting` and `closing`. Paragraphs stay lines with citations.
  - The prompt takes v1's rules:
    - address the posting's must-haves the facts support;
    - say a gap plainly, in the user's voice;
    - the closing is only the sign-off.
  - The why-this-company paragraph may quote the posting. The claim check is told the posting and treats a line
    about the company that only restates it as claiming nothing. The job's title and company are already exempt
    as the job applied for.
  - The PDF draws the date, the company, the Re line, the greeting and the closing with the name. The model
    never writes the user's name; the PDF puts it in, as it does in the header.
- **Files:** `lib/skills/write.ts` (the letter prompt and schema), `lib/skills/check-claims.ts` (a line taken from
  the posting about the company), `lib/applications/document.ts` (the letter's greeting and closing, in the shared
  first commit), `lib/applications/pdf.tsx`, `evals/write.eval.ts`.
- **Test first:**
  - `test/write.test.ts`: a written letter has a greeting naming the company, a closing, and the name in the PDF's
    text (read back with unpdf, as the resume test does).
  - `evals/write.eval.ts`: the letter names the company and the role, is 240 to 330 words, and holds none of a
    short list of clichés.
- **In the app:** write a letter for a strong match and for a weak match. Read each as the user would and say
  whether they'd send it.

### 2. The writer aims at the posting's keywords before the check (v1 change 2, adapt)

- **User sees:** a resume whose bullets lead with what the posting asks for. A Go backend job gets the
  distributed-systems and queue work first, not front-end lines.
- **How:**
  - Before drafting, `cutFromBase` builds the posting's terms. These come from `lib/jobs/technologies.ts` and the
    map's spellings, as `ats_check` already does.
  - For each term it finds the facts that state it, and the entry each sits under.
  - The prompt gets "Terms this posting asks for, each with the facts that show it", and the terms no fact shows
    as "never claim".
  - The floor and the order of lines under an entry prefer facts that name a posting term.
  - **Adapted from v1:** no separate Improve step (it changed nothing in either v1 run), and no keyword is ever
    written without its fact.
- **Files:** `lib/skills/write.ts`, `lib/skills/ats-check.ts` (exports the term finder it already has),
  `evals/write.eval.ts`.
- **Test first:** `test/write.test.ts`: for a posting that asks for Redis and BullMQ, with a role holding a fact
  naming both and others that don't, the writer's prompt lists the terms with that fact. The floor's first line
  under the role is that fact.
- **In the app:** Canonical "Golang Engineer" and Search Atlas, as in the comparison.
  - Expected: Canonical leads with backend work.
  - Expected: Search Atlas names testing, PostgreSQL and Redis where facts show them.

### 3. Resume voice and bullet shape (v1 change 3, build)

- **User sees:**
  - bullets that start with a verb: present tense for a current role, past tense for an earlier one;
  - no "Leads…", "Serves as…", "Works with…";
  - every number a fact gives is kept.
- **How:**
  - The prompt takes v1's `VOICE` and `BULLETS` rules.
  - The floor's verbatim facts are put into the right person by rule: a third-person present verb at the start
    becomes the base form for a current role and the past tense for an earlier one ("Leads" → "Lead" / "Led").
  - The rule-changed line keeps its fact as evidence, and grounding still runs on it.
- **Files:** `lib/skills/writing-rules.ts` (new, in the shared first commit, so worker 2's revise uses the same
  rules), `lib/skills/write.ts`.
- **Test first:** `test/write.test.ts`: a floor line from "Leads cross-functional delivery…" under a current role
  reads "Lead cross-functional delivery…", and under a past role "Led…".
- **In the app:** read every bullet of the two resumes; none starts with a third-person verb.

### 4. A headline aimed at the job (v1 change 4, build)

- **User sees:** under the name, a line such as "Full-Stack Engineer | React, Next.js, TypeScript, PostgreSQL",
  aimed at this job and true to the facts, in place of the stored title.
- **How:** a `headline` field in the writer's schema and in `WrittenDocument`. It is checked like the summary, and
  falls back to `contact.title` when it is removed.
- **Files:** `lib/applications/document.ts` (shared first commit), `lib/skills/write.ts`,
  `lib/applications/pdf.tsx`.
- **Test first:** `test/write.test.ts`: a written headline is drawn; one the check removes falls back to the
  stored title.
- **In the app:** both resumes show a headline that fits their job.

### 5. The contact line (#136, point 3; v1 change 5, build)

- **User sees:** `phone | email | place | linkedin.com/in/… | github.com/… | site`, never the email twice.
- **How:**
  - Find how `contact.address` got the email. `location()` in `import-document.ts` guards the import, but not the
    Profile form or `save_settings`.
  - One guard, in `lib/settings/` where contact is written, refuses an address equal to the email or phone,
    whatever wrote it.
  - A migration clears a stored address equal to the email.
  - The rollout backs up first.
  - Links marked "on the resume" already print. The user has none saved, so the walkthrough adds them on Profile.
- **Files:** `lib/settings/` (the contact write), `lib/db/migrations/00NN-contact-address.ts`, `test/settings.test.ts`,
  `test/migrate.test.ts`.
- **Test first:** saving contact through each path with `address` equal to the email stores no address; the
  migration clears one already stored.
- **In the app:** after the migration on the copy, the PDFs' contact line, once links are added on Profile.

### 6. Choose projects by what the posting asks (#136, point 5; v1 change 6, build)

- **User sees:** for a backend job, the user's backend projects (Adventist Inbox), not three front-end apps.
- **How:** `rankProjects` scores each project by the posting terms (item 2) its facts name, then by search order.
  Text likeness alone surfaced the wrong projects.
- **Files:** `lib/skills/write.ts`.
- **Test first:** `test/write.test.ts`: for a posting naming Redis, PostgreSQL and Node.js, a project whose facts
  name them ranks above a project whose facts are closer in wording but name none.
- **In the app:** the Canonical resume shows Adventist Inbox.

### 7. The CV picks its projects (#136, point 2)

- **User sees:**
  - a CV of at most six projects;
  - the resume's own projects first, then the repositories that say most for this posting;
  - never a template or a near copy;
  - each project's first line says what it is.
- **How:**
  - `limits.cv.projects` goes from `Infinity` to 6, ranked as in item 6.
  - A repository is left out when one of its facts says it was generated from a template ("bootstrapped with").
  - A repository is left out when its name is another project's name plus a suffix (`provenfit-private` beside
    `provenfit`), keeping the one the resume links.
  - Each project's lines open with its gist: the fact that names the most terms, as the map's gist does.
  - Projects left out are listed on the card.
- **Files:** `lib/skills/write.ts`.
- **Test first:** `test/write.test.ts`: with nine repositories, one bootstrapped from a template and two that are
  copies, the CV has at most six, none of those three, and each opens with its gist.
- **In the app:** write a CV for a strong match. It should fit two pages and read as one the user would send.

### 8. Revise a flagged line once before removing it (v1 change 7, adapt)

- **User sees:** fewer lines removed, and the ones kept are the right ones. A line with one overreaching word comes
  back without it, not as a raw fact.
- **How:**
  - After `checkClaims`, the removed lines go back to the writer once, with their reasons ("rewrite each so it
    says only what its facts say, or drop it").
  - The revised lines go through the check again.
  - What still fails is listed as removed. Only then does the floor fill.
  - One mid-tier call, recorded under the writing skill's name.
  - **Adapted from v1:** it keeps whichever result has fewer removals, and never loops.
- **Files:** `lib/skills/write.ts`.
- **Test first:** `test/write.test.ts`: a line flagged for "specializes" is revised to drop the word and kept, and a
  line that still fails is listed with the second reason.
- **In the app:** the two resumes' removed lists are shorter than today's, and each removed line's reason is
  still right.

### 9. Skill groups keep the user's grouping, and only skills (#136, point 5; v1 change 8, build)

- **User sees:** the user's own groups in their own order, the posting's terms first within a group, and nothing
  that isn't a skill ("Time management", "Meeting project deadlines").
- **How:**
  - `intoOwnGroups` keeps the base groups' order.
  - Within a group, items that name posting terms go first.
  - An item no term of `technologies.ts` names joins no group; it is listed as removed.
  - A group's own items are never moved out of it.
- **Files:** `lib/skills/write.ts`.
- **Test first:** `test/write.test.ts`:
  - the groups' order matches the base;
  - "Time management" from a gap answer joins no group;
  - "SEO" stays in "Architecture & Quality".
- **In the app:** the Canonical resume's skills read as the user's own groups, reordered within.

### 10. Interview prep answers what role facts can (#136, point 4)

- **User sees:** questions such as "a production feature you owned end to end" answered from Adventist Inbox and
  the Team Lead role, and no model notes ("…not evidenced in the provided facts") in a point.
- **How:**
  - Prep is offered the base entries' facts, labelled by entry, as the writer is, beside `route`'s facts.
  - A point that talks about the facts or the evidence rather than the user is removed with its reason.
- **Files:** `lib/skills/interview-prep.ts`, `evals/interview-prep.eval.ts`.
- **Test first:** `test/applications.test.ts`: prep is given the role's facts; a point "this requirement is not
  evidenced in the provided facts" is removed.
- **In the app:** prep for a strong match; read every question and point.

### 11. A gap question closes once a fact states it (#136, point 6)

- **User sees:** after a chat turn saves "Has used Terraform", the Terraform question leaves Needs you.
- **How:** `afterFactsChanged` answers yes any open question whose term a live fact names as a whole spelling.
- **Files:** `lib/learning/questions.ts`, `test/questions.test.ts`.
- **Test first:** a question about Terraform is answered after a fact naming Terraform is saved.
- **In the app:** say "I've used Terraform at work" in a chat; the question goes.

### 12. A budget can be cleared (#136, point 7)

- **User sees:** emptying the budget field and saving reads "Not set" again.
- **Files:** `app/forms.ts`, the settings action, `lib/settings/`.
- **Test first:** `test/settings.test.ts` and the form's schema test: an empty budget is accepted and stored as
  none.
- **In the app:** clear the budget on Settings.

### 13. A page's roles join the resume's; a chat fact is not a resume (#131)

- **User sees:** reading the user's website adds no role, degree or project a second time. Its facts appear under
  the resume's own entries. Its headings ("lately", "journal", "Hi, I'm …") become nothing. A fact said in chat is
  filed under the role it names, or as one of the user's own facts, and its card never mentions a resume that
  couldn't be read.
- **How:**
  - Only an uploaded resume adds entries.
  - Any other document's entries are matched to existing ones:
    - a role by title and organisation, spelling set aside;
    - a degree by school;
    - a project by link core or title.
  - A match files the document's facts under that entry.
  - A role, degree or project with no match is kept as loose facts, not as a new entry. The base is the uploaded
    resume's.
  - A chat answer goes to `other`, never `resume`.
  - The import card's "could not be read" line shows only for an upload.
  - A migration joins the duplicates already stored from s0vers.com: their facts move under the resume's entries,
    and the duplicate entries are hidden. Nothing the user typed is changed.
  - ARCHITECTURE.md says which rule was picked.
- **Files:** `lib/skills/import-document.ts`, `lib/knowledge/entries.ts` (a `joinEntries` beside
  `joinRepositories`), `lib/knowledge/ingest.ts`, `components/results/import-document.tsx`,
  `lib/db/migrations/00NN-joined-entries.ts`.
- **Test first (from #131):**
  - an `import_document` of a page naming a role the resume has leaves `readBase()` with one entry for it, the
    page's facts filed under it;
  - "lately" makes no entry;
  - a chat fact lands in `other`.
- **In the app:** read s0vers.com from Profile on a copy that holds the duplicates, then write a resume. Each role
  and the degree appear once.

### 14. The data gap: the user brings in their v1 knowledge (one click)

- **User sees:** a way to bring in what v1 knew. The user starts it, sees every fact it would add with its source,
  and keeps or removes any.
- **How (recommended):**
  - The user attaches `Sovers_Tonmoy_Pandey_Job_Search_RAG_Knowledge_Base.md` (or the JSON) in a chat, as any
    document. After item 13, `import_document` files its role and project facts under the resume's entries and
    the rest as the user's own facts. Each keeps the document as its source.
  - The import card lists every fact, as a resume read does, with "Remove" on each and "Keep all".
  - Nothing is retired or replaced, and nothing is copied from v1's database behind the user's back.
- **Choices put to the user (question C below):**
  - a one-click "Bring in what Provenfit v1 knew" offer when a v1 database is found;
  - or only the file.
- **Files:** worker 1's item 13 files; `components/results/import-document.tsx` (Remove per fact on a non-resume
  import).
- **Test first:** `test/knowledge.test.ts`: importing a document holding the Team Lead role's facts (made up, not
  the user's) files them under the resume's role, adds no entry, and each fact's source is the document.
- **In the app:** on the copy, attach the knowledge-base file, keep all, and write the two resumes again. Expected:
  the 3-member team, Jest/Vitest and incident response appear where the jobs ask for them.

## Part 2: editing documents beside the chat (worker 2, #125)

The user's own words, from `CLAUDE.local.md` and #125:

- every document (resume, CV, cover letter, interview prep) opens beside the job's chat;
- it can be edited by hand or by asking;
- the user's own lines are kept as typed and survive a rewrite;
- the chat does exactly what it is told, or says plainly that it can't and why.

### 15. Where a document is stored and how an edit is kept

- `WrittenDocument` lines gain `yours: true` for a line the user typed or asked for in their own words. Its
  evidence is empty, and it is never sent to the claim check.
- A document gains `pages` (1 or 2 for a resume, as the user sets it; the CV unchanged). `fitOnePage` becomes
  `fitPages(document, contact, pages)`.
- Every change is saved at once through `saveDocument`, which keeps the history of the last versions so an edit can
  be undone. Writing the document again carries the user's lines across: `saveDocument` finds the previous
  version's `yours` lines and puts each back under the same entry, or the same section, of the new one, before the
  fit.
- **Files:** `lib/applications/document.ts` (`yours`, `pages`; after worker 1's first commit),
  `lib/applications/index.ts`, `lib/applications/fit.ts`, `lib/applications/edit.ts` (new: the edits below as pure
  functions), a migration for the version history if it needs a column.
- **Test first:** `test/applications.test.ts`: a document with a user line written again keeps that line under its
  entry; `fitPages(…, 2)` keeps what one page dropped.

### 16. Editing by asking: one tool for exact edits, one skill for rewrites

The chat model gets the document in the job's note:

- every section, entry and line with a short label (`S2`, `E3`, `E3.L2`);
- which lines are the user's;
- the lines removed and left out to fit, each with its reason.

Then "why is X not on my resume?" is answered from those reasons, never invented.

- **`edit_document` (tool, free, runs at once):** exact edits that need no model, applied by
  `lib/applications/edit.ts`:
  - add or remove an entry from the user's resume, by name ("add my Provenfit project", where the project's facts
    fill it as the floor does);
  - remove or restore a section ("remove the summary");
  - add a line in the user's own words (`yours`), remove a line, move a line;
  - put back a line left out to fit;
  - set pages ("make it two pages" / "cut it to one page");
  - for prep, remove a question.

  It answers with what changed, and the card updates in place.

- **`revise_document` (skill, calls the model):** rewrites that need writing, following `writing-rules.ts`:
  - "rewrite the second role's lines around the API work";
  - "make the cover letter shorter and less formal";
  - "add a question about system design to the interview prep".

  It sends only the named part, with that part's facts. The new lines go through the claim check as any written
  line does. The user's lines are left alone unless the request names them.

- **What the chat may not do:** write a whole new document when asked to change one. The prompt says so, and
  `revise_document` refuses a request that names no part. A request it can't do (add a skill no fact shows, change
  a role's dates, which come from Profile) is answered plainly with why.
- **The claim check and an edited line:**
  - a line the user typed by hand or asked for word for word is `yours`, kept and never checked;
  - a line the model wrote for a request is checked, and removed with its reason if unsupported, the same as any
    written line;
  - a model line the user then edits by hand becomes `yours`.
- **Files:** `lib/tools/edit-document.ts` and the registry, `lib/skills/revise-document.ts` and the registry,
  `lib/skills/results.ts` (its card), `lib/jobs/job.ts` (`jobNote` with the document), `lib/threads/reply.ts` (a
  sentence on editing; within `test/prompt-size.test.ts`), `evals/chat.eval.ts`, `evals/revise-document.eval.ts`.
- **Test first:**
  - `test/tools.test.ts`: `edit_document` adds a project by name with its facts, removes the summary, sets two
    pages; each changes only what it names.
  - `test/write.test.ts`, or a new `test/revise.test.ts`: `revise_document` on one role leaves every other line as
    it was, and its lines are checked.
  - `evals/chat.eval.ts` (real model): one case per sentence #125 lists, each calling the right tool with the right
    part; "why is X not on my resume?" quotes the stored reason.

### 17. The document screen (the screen rules are the user's to confirm; see questions A and B)

Proposed, following DESIGN.md:

- **Layout:** pressing a written document (its card's title, or "Resume" on a written job) opens it in the main
  pane as a page:
  - the document on the left, in the app's own type, as the card shows it;
  - the job's chat on the right, on a wide screen;
  - two tabs, Document and Chat, below 768px.

  The PDF stays a link at the top of the document.

- **Editing by hand:**
  - each line is a field that saves when it loses focus;
  - under each entry, "Add a line";
  - each line has Remove, and a drag handle to reorder;
  - "Add from your resume" adds a role or project whole;
  - titles, employers, places and dates are not editable here (Profile changes them), as #125 says;
  - "Left out to fit" lists lines with Put back.
- **The user's own lines:** marked on the page and never in the PDF. The PDF is drawn from the text alone.
- **Files:** `app/jobs/[id]/documents/[kind]/page.tsx`, `components/results/document.tsx` (read-only parts stay
  shared with the card, rule 6), `components/documents/` (the editor), `e2e/documents.spec.ts`, DESIGN.md once the
  user answers.
- **Test first:** `e2e/documents.spec.ts`:
  - edit a line, add a project, remove the summary, all by hand;
  - ask in the chat beside it;
  - the PDF's text reflects both;
  - light and dark, wide and narrow.
- **In the app:** the 30 Nov resume fixed without writing it again, each #125 sentence asked in the chat, and the
  PDF opened after each, recorded.

## The two workers

|       | Worker 1: document quality                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Worker 2: editing (#125)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Items | 1 to 14                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 15 to 17                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Owns  | `lib/skills/write.ts`, `lib/skills/check-claims.ts`, `lib/skills/interview-prep.ts`, `lib/skills/import-document.ts`, `lib/skills/ats-check.ts`, `lib/skills/writing-rules.ts` (new), `lib/applications/pdf.tsx`, `lib/knowledge/entries.ts`, `lib/knowledge/ingest.ts`, `lib/learning/questions.ts`, `lib/settings/` (contact, budget), `app/forms.ts`, `components/results/import-document.tsx`, its migrations, `evals/write.eval.ts`, `evals/interview-prep.eval.ts`, and its tests | `lib/applications/index.ts`, `lib/applications/fit.ts`, `lib/applications/edit.ts` (new), `lib/tools/edit-document.ts` (new), `lib/skills/revise-document.ts` (new), `lib/skills/results.ts`, `lib/skills/index.ts` and `lib/tools/index.ts` (registries), `lib/jobs/job.ts`, `lib/threads/reply.ts`, `components/results/document.tsx`, `components/documents/` (new), `app/jobs/[id]/documents/`, its migration, `evals/chat.eval.ts`, `evals/revise-document.eval.ts`, `e2e/documents.spec.ts`, and its tests |

**Shared, in this order:**

1. **Worker 1's first commit** holds only:
   - the `WrittenDocument` additions (`headline`; the letter's `greeting` and `closing`) in
     `lib/applications/document.ts`;
   - the new `lib/skills/writing-rules.ts`, holding `VOICE` and `BULLETS`.

   The orchestrator merges this commit alone.

2. **Worker 2 starts from it.** It adds `yours` and `pages` to `document.ts` in its own commit and touches nothing
   else of worker 1's.
3. **Test files:**
   - Worker 1 adds to `test/write.test.ts`.
   - Worker 2 puts its writer tests in a new `test/revise.test.ts`.
   - Both add cases to `test/applications.test.ts`: worker 1 for prep, worker 2 for storage. These are separate
     `test(...)` blocks at the end of the file, merged as one.
4. **Migrations:** worker 1's take the next free numbers. Worker 2's takes the one after. The orchestrator renumbers
   at merge if wave B used them.
5. **ARCHITECTURE.md:** each worker edits its own paragraphs:
   - worker 1: "The honesty line", "A resume is cut from the user's own" and "The user's links";
   - worker 2: a new "Editing a document" paragraph.

   DESIGN.md changes only after the user answers.

## Questions for the user, before worker 2 builds the screen

These are interaction rules, which the user decides. Each has a recommended answer that the workers build only once
the user agrees.

- **A. Where a written document opens.**
  - Recommended: pressing it opens a page with the document on the left and the job's chat on the right, and tabs
    on a narrow screen. That is #125's wording.
  - Alternative: the document in a side sheet over the chat.
- **B. How the user's own lines are marked on the page.**
  - Recommended: a small "Yours" plain tag at the line's end, in muted text, shown on the page only.
  - Alternative: a thin evergreen rule at the line's left.

  Either way, nothing in the PDF.

- **C. How the v1 knowledge comes in.**
  - Recommended: the user attaches the knowledge-base file in a chat, and the card lists every fact with Remove and
    Keep all.
  - Alternative: a one-click offer on Profile, "Bring in what Provenfit v1 knew", when a v1 database is found on
    this machine.
- **D. Does a chat rewrite wait for Go?**
  - Today every paid step waits for Go with its cost. Recommended: exact edits (`edit_document`) run at once, and a
    rewrite (`revise_document`) shows its cost and waits for Go, as writing does.
  - Alternative: a rewrite runs at once, since the user asked for it in words.
- **E. Rewriting keeps the user's lines** where they were (CLAUDE.local.md says so). Confirm that "write a new one"
  from scratch should keep them too, or offer to drop them.
