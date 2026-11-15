# Resumes cut from the user's own resume

No GitHub issue yet. Asked for after the first resume the user generated came out poor. This is the plan only:
the orchestrator reviews it, the user approves it and the repair list, and only then is anything built.

## Why

The user's first generated resume, for "Senior Full Stack Engineer (Next.js/Node.js /Fully Remote)" at People
Profilers Vietnam, could not be sent. It ran to two pages with 35 lines. Personal GitHub projects sat under
"Full-Stack Developer, Typetech-IT" as if done in that job. It had no Projects or Education section, a filler line
("Applied AWS and Firebase in project work"), a project dated April 2024 under a role that began January 2026,
role lines written as sentences, no bullets, the email twice and no links.

The user already has a resume they trust: one page in the Jake's Resume layout, with a summary, four skill groups,
two roles, two projects and education. Each job's resume should be cut from that, in that layout, and not
rebuilt from loose facts. Every line must still trace to a fact.

## Today

- `import_document` turns a document into loose sentences (`chunks`). Where a line sat, under which role or
  project, is lost. The user's 17 resume facts carry no trace that "Adventist Inbox" was a project and not part of
  a role.
- `documents` keeps a document's hash, not its text, so the structure cannot be rebuilt from what is stored. The
  user has to give the PDF again.
- A PDF is read with `unpdf`'s `extractText`. The user's PDF says "LinkedIn | GitHub | Portfolio" with the
  addresses behind the words as links, so the addresses never reach Provenfit. The user has no links saved.
- The model's extraction returned the `[EMAIL]` placeholder as the address, which was restored as the email. The
  saved Location is the email, so the header printed it twice.
- `build_resume` takes the 40 facts `route` puts closest to the posting (`factsOffered`), asks for sections
  "Summary", "Experience", "Skills", "Education", and lets the model write each role's title, employer and dates
  as a line of text. The writer used nearly all 40.
- `checkClaims` asks whether each line is supported by the facts it cites. Every misplaced project line cited a
  true fact, so it passed. Nothing knows which role or project a fact belongs to.
- `renderPdf` draws one column of Helvetica on A4: a name, a contact line, bold headings, plain lines.
- The profile map (#86) makes role nodes from "Title at Company" found in a `resume` fact by `rolePattern`. Of the
  user's 24 resume facts, only 7 match it, all from their website or the one Full-Stack header fact. The PDF's own
  bullets ("Leads cross-functional delivery ... at Typetech-IT") make no role node. Adventist Inbox has no node at
  all, since project nodes come only from GitHub repositories.

## What the user sees

### Uploading a resume

The import card lists what was read as the resume reads: the summary, the skill groups, each role with its company,
place and dates and its bullets, each project, and education. Under it, when older facts say the same thing or
disagree:

```
Already known: 8 older facts say what this resume says        [Retire them]
  Served as Team Lead / Software Engineer at Typetech-IT ... (s0vers.com)
  ...
Disagrees: your site says Full-Stack Developer began Oct 2024; this resume says October 2023.
```

Retire them retires every fact listed (they stay as history, as a corrected fact does), and the user can untick a
row first. Nothing is retired until it is pressed. The links behind the PDF's words are offered as rows of the
user's own, as page links are today: Add to links.

Giving the same PDF again, after this ships, reads its structure once (one mid-tier call) and keeps every fact
whose words are unchanged. That is how the user's data is repaired (see [The user's data](#the-users-data)).

### A resume for a job

The resume card and its PDF follow the user's own layout, one page:

- The name centred and large, the title in italics under it, then one line: phone | email | location | each link
  on the resume, each written out (`linkedin.com/in/you`) and linked.
- Summary; Technical Skills, as labelled groups; Experience, each role as a bold title with dates on the right,
  then the company in italics with the place on the right, then up to three bullets; Projects, each as name | tech
  or link with dates on the right, then up to three bullets; Education.
- Small-capital section headings with a rule under each, a serif face, real bullets.

What changes per job: the order of the skills, which projects are shown (two or three), the bullets chosen and
their wording, and proven facts added to the role or project they belong to. A bullet is only ever under the role
or project it came from. Role titles, companies, places and dates are copied from the stored resume, never
written by the model.

If the result runs over a page, the least relevant bullets are left out until it fits, and the card says "3 lines
left out to fit one page". The CV has the same layout and no page limit.

## Words used here

| Term  | Meaning                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------- |
| Entry | One part of the user's background as a resume shows it: the summary, a skill group, a role, a project or a |
|       | qualification, with its header (title, organisation, place, dates, link) and the facts that belong to it   |
| Base  | All entries together, in the user's order. Each job's resume is cut from it                                |

## Data

| Change                     | Holds                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `entries` (migration 0021) | `id`, `kind` (summary, skills, role, project, education), `position`, `title`, `organisation`, `place`,       |
|                            | `starts`, `ends`, `link`, `document_id` (the document it was read from, null when the user made it), `hidden` |
| `chunks.entry_id` (0021)   | The entry a fact belongs to, or null. A corrected fact keeps its old version's entry                          |
| `settings.contact.title`   | The title under the name, read from the resume and edited on Profile                                          |
| `applications.claim_check` | Gains `trimmed`: the lines left out to fit one page, beside `removed`. No migration: it is jsonb              |

Dates are stored as the resume writes them ("October 2023", "Present", "Open Source"), so they are grounded by the
same rule as a fact: every number and name in an entry's header must appear in the document it was read from.
Order comes from `position`, which is the resume's own order.

**Facts stay the evidence.** An entry's header is evidence of itself, checked against its source on the way in,
and the writer never writes it. Every bullet still cites facts, and the claim check still decides it. The base adds
only which entry each fact belongs to.

**Why a table and not a document kept with its source.** A fact is corrected, retired and cited by its id, and
reviews and documents are marked stale through it. A JSON document holding fact ids would go out of step with
every correction. A column on the fact cannot, and the profile map, the writer and the claim check all ask the same
question of it: which entry is this fact in.

## Design

### 1. Reading the links behind a PDF's words

`documentText` returns `{ text, links }`, where `links` are the addresses of the PDF's link annotations (`unpdf`
exposes pdf.js's `getAnnotations`). They are added under the text as "Links in this document:" followed by one per
line, so `ownLinks` offers them and the extraction can give a project its link. `mailto:` and `tel:` are dropped.
The user's PDF gives LinkedIn, GitHub, the portfolio and the i18n starter's repository.

### 2. One extraction call that keeps the structure

`extractFacts` keeps its one mid-tier call and gains `entries` and `contact.title` in its schema:

```ts
entries: z.array(
  z.object({
    kind: z.enum(["summary", "skills", "role", "project", "education"]),
    title: z.string(), // the role, the project's name, the skill group's label, the school
    organisation: z.string(), // the company, a project's tech line, a degree; "" when none
    place: z.string(),
    starts: z.string(),
    ends: z.string(),
    link: z.string(),
    facts: z.array(z.string()),
  }),
)
```

`facts` at the top level stays, for what belongs to no entry. The prompt adds: keep the document's own sections and
order; put each bullet's fact under the entry it is listed under; give each role one more fact that states its
title, company, place and dates, so reviews can prove years of experience as they do today; a skill group is one
fact, "Languages & Frontend: TypeScript, ...". The same call reads any document, so a chat answer such as "I was a
backend engineer at Acme from 2019 to 2022" makes a role entry too.

Grounding, in `import-document.ts` with no model: each fact as today, and each entry's header fields joined and
checked with `ungrounded` against the text. A field that fails is emptied and listed in `leftOut`. An address that
is a placeholder or equals the email or phone is not saved as the location (the bug that put the email there).

Storing: `ingest` takes the entries and writes them with their facts in its one transaction. An entry read from a
document whose hash is already stored is matched to that document's existing chunks by exact text, so an unchanged
fact keeps its id, its citations and its history.

**Older facts that say the same.** After storing, every live fact in `resume` and `other` with no entry, and every
fact of an entry this upload replaces, is compared with the new entries' facts. A fact restates another when at
least 70% of the shorter one's words (lower case, without small words, with -s, -ed, -ing taken off) appear in the
other. On the user's data that finds all 7 website duplicates (0.75 to 1.0) and pairs no two different resume facts
(highest 0.58); see [Prototype evidence](#prototype-evidence). Embedding similarity cannot do this: each website fact
is closest to the role's header fact, not to the bullet it repeats. Restating facts are listed on the card as
"Already known" with Retire them. A date in an older fact that differs from the new entry's is listed as
"Disagrees". The card's button calls `retireFacts(ids)`, which sets `retired_at` and runs `afterFactsChanged`, so
documents citing them go stale.

**A second resume.** A new upload in `resume` replaces the base: its entries are the user's roles, projects and
education from then on. Entries of the previous upload are hidden, not deleted, and their facts that the new resume
does not restate are listed as "No longer on your resume" with the same button. Facts from GitHub, the user's site
and chat answers keep their entries.

**No resume at all.** The base is whatever entries the user's documents and answers made, plus GitHub. Facts with no
entry can support the Summary and Skills only. With no role entries, the resume has no Experience section and the
card says "Add a resume or tell me about your roles to fill Experience." With no skill entries, the writer forms up
to four groups and names them; a label claims nothing.

### 3. GitHub repositories are project entries

`import_github` makes one `project` entry per repository it reads, with no model: title the repository's name, link
its address, `document_id` its document, and its facts. A repository whose address matches an uploaded project's
link (`linkCore`, so `S0vers` and `s0vers` match) joins that entry instead: the user's "Next.js 16
Internationalization & SEO Starter" gains the repository's facts under its own name.

### 4. The profile map reads roles and projects from entries

`candidates()` in `lib/knowledge/map.ts` makes a role node per role entry ("Title at Organisation") and a project
node per project entry, each holding the facts whose `entry_id` is that entry. `rolePattern` and the project-by-
document grouping are deleted. Adventist Inbox gets a node; both roles get all their bullets. The build hash
includes the entries, so an edit to one rebuilds the map. Hidden, renamed and merged nodes keep working through
`map_names`, whose keys stay `role:<name>` and `project:<name>`.

### 5. The template

`lib/applications/pdf.tsx` is rewritten from scratch after Jake's Resume (Jake Gutierrez, CC BY 4.0, after
sb2nov/resume). The PDF's creator field and a comment at the top of the file credit it, as CC BY asks; nothing is
printed on the page.

- US Letter, margins of about half an inch, one column, nothing in the page header or footer.
- Times-Roman, Times-Bold and Times-Italic, the PDF's built-in serif: nothing to ship, and the prototype's text
  pastes cleanly. Name 24pt bold, title 11pt italic, body 10.5pt, bullets and skills 10pt.
- Section headings in small capitals drawn as LaTeX's `\scshape` draws them, the first letter of each word at 13pt
  and the rest at 10pt, with a 0.6pt rule under; the text extracts as "EXPERIENCE".
- A role: bold title left, dates right; the organisation in italics left, place right; bullets with "•".
- A project: bold name | tech line in italics, or the link written out; dates right.
- Each entry is drawn unbroken (`wrap={false}`), so a role never splits across pages.
- The contact line writes each link as its address via `shownLink`, linked. An ATS reads text, not link
  annotations; the user's own PDF lost its links to Provenfit for that reason.
- The cover letter uses the same header and face, so the two match.

`WrittenDocument` gains, per section, a `kind` and `entries` (each with its entry's header and lines), both with
defaults so stored documents still parse. A helper `documentLines(document)` in `document.ts` flattens a document to
its lines in order. `ats_check`, `brief.ts`, `interview_prep` and the claim check read through it, so the ATS check
sees the role headers too.

### 6. The role rule in the claim check

Before the model is asked, with no model: a line under an entry may cite only facts whose `entry_id` is that entry.
A line under a role that cites a project's fact, or a fact with no entry, is removed with "It rests on a fact about
Adventist Inbox, not Full-Stack Developer at Typetech-IT." Summary and Skills lines may cite any fact.

The model check's listing also names where each line sits ("under: Full-Stack Developer at Typetech-IT, October 2023
to December 2025"), and its system prompt gains one sentence: a line that describes work done somewhere other than
where it is listed is unsupported. That costs no extra call and catches a fact filed under the wrong entry on the
way in, which the code rule cannot see.

### 7. The resume writer

`writeDocument` for a resume or CV offers the base, not the 40 closest facts:

- every visible role, education and summary entry, with all their facts;
- the project entries ranked by the posting: `route` is run as today, and each project scores by how many of its
  facts come back and how high. The top five are offered for a resume, every project for a CV;
- the skill entries, plus the routed facts with no entry, up to ten, for the summary and skills.

Facts are labelled by entry (`E2: Full-Stack Developer at Typetech-IT, October 2023 to December 2025` then `F5: ...`).
The draft schema becomes:

```ts
z.object({
  summary: z.array(line), // two or three lines
  skills: z.array(
    z.object({ group: z.string(), items: z.array(z.string()), facts: z.array(z.string()) }),
  ),
  entries: z.array(z.object({ entry: z.string(), lines: z.array(line) })), // roles, then chosen projects
})
```

For a resume: every role, two or three projects, up to three bullets each, each bullet under 30 words, most
relevant first; the posting's words where a fact supports them. For a CV: every role and project, up to five
bullets each. The prompt forbids a bullet that only restates its entry's header. Assembly, in code: headers from the
entries, education copied whole, sections in the base's order, roles in `position` order. A skill group's items
pass `ungrounded` against its cited facts. Then `checkClaims`, then the fit.

`factsOffered` goes. The cover letter keeps its draft and prompt, and its facts are labelled with their entry, so it
too knows Adventist Inbox is a project.

### 8. One page, enforced

`fitOnePage(document, contact)` in `lib/applications/fit.ts` renders the document with `renderPdf` and reads the page
count from a fixed element's `render({ totalPages })`. While it is over one page:

1. drop the last project while there are more than two;
2. else drop the last bullet of the entry with the most bullets, projects before roles on a tie, later entries
   before earlier, never taking a role below one bullet;
3. else drop the summary's last line;
4. else stop and save it as it is, and the card says it runs to two pages.

Each render takes about 90 ms on the prototype, and a typical overflow needs a few. What was dropped is stored in
`claim_check.trimmed` and counted on the card. A CV is not fitted.

### 9. Profile

The Profile page gains a Title field beside Name, and a Resume section listing the entries in order. Each entry's
header fields are editable, an entry can be hidden, and a fact can be moved to another entry or to none. The same
three changes are callable from a chat through one new tool, `edit_entry`, since "anything a page can do, a reply
can do". Moving a fact marks what cites it stale.

## The user's data

Read on 15 Nov 2026 from `provenfit` on localhost:7587, in a read-only transaction. Nothing was written.

Their 24 `resume` facts are 17 from `Sovers_Tonmoy_Pandey.pdf` and 7 from "Portfolio website s0vers.com". After this
ships, the user gives the PDF again. What that should do, which the user approves now as the list of changes:

**Kept, filed under entries (16 facts):**

| Entry                                                                                               | Facts                                                                 |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Summary                                                                                             | `ac2c3ad2`, `2b0803db`                                                |
| Team Lead / Software Engineer, Typetech-IT, Dhaka, Bangladesh, January 2026 – Present               | `55614737`, `db7113f9`, `b05b0a15`                                    |
| Full-Stack Developer, Typetech-IT, Dhaka, Bangladesh, October 2023 – December 2025                  | `b4d2dca2` (its header), `984133e5`, `b51e0662`, `db20c163`           |
| Next.js 16 Internationalization & SEO Starter, github.com/S0vers/next-app-i18n-starter, Open Source | `2b5de6aa`, `9e3460b8`, `0ec20a3a`, and the repository's GitHub facts |
| Adventist Inbox, Next.js, TypeScript, Node.js, Redis, PostgreSQL, MongoDB, April 2024 – Present     | `25650b74`, `a7862154`, `3d63e762`                                    |
| BRAC University, Bachelor of Science, Computer Science Engineering, Dhaka, 2016 – 2022              | `79df94aa`                                                            |

**New (5 facts):** four skill groups as the PDF writes them (Languages & Frontend; Backend & Data; Architecture &
Quality; Delivery & Tools), and the Team Lead role's header fact.

**Retired, as already known (8 facts):**

| Fact       | Says the same as   | Note                                                  |
| ---------- | ------------------ | ----------------------------------------------------- |
| `9c0eae60` | the 4 skill groups | One flat list of every skill; the groups replace it   |
| `f401e248` | `79df94aa`         | Education, from the site                              |
| `f52f43e5` | `55614737`         | Team Lead, from the site                              |
| `ecd953ca` | `b05b0a15`         | Team Lead, from the site                              |
| `d25ea522` | `db7113f9`         | Team Lead, from the site                              |
| `bbe8b87e` | `984133e5`         | Full-Stack, from the site, says it began **Oct 2024** |
| `b1dd8607` | `b51e0662`         | Full-Stack, from the site, says it began **Oct 2024** |
| `8442db6a` | `db20c163`         | Full-Stack, from the site, says it began **Oct 2024** |

**Settings:**

- Location holds the email. Provenfit does not change it. The user clears it or writes their city on Profile.
- Title becomes "Team Lead / Software Engineer", from the PDF.
- Links: none are saved. The card offers `https://www.linkedin.com/in/s0vers/`, `https://github.com/s0vers` and
  `https://www.s0vers.com/`, each on the resume.

**Flagged, not changed here.** Five `other` facts came from gap answers, written as "Has Project experience using
AWS, as the user confirmed when asked." Three say nothing a resume can use ("Has Provide GitHub profile", "Has
Removing unnecessary coding, creating innovation", "Has Proactively growing and expanding role"). They are where
"Applied AWS and Firebase in project work" came from. Under the role rule none can sit under a role again. How a gap
answer becomes a fact is the gap-questions worker's change; the user can delete these on Memory.

The People Profilers resume already stored goes stale when its facts are retired, and is written again on the next
Write a resume.

## Prototype evidence

Kept in the scratchpad, not the repository: `scratchpad/sample/sample.mjs`, `resume-sample.pdf`, `overlap.py`.

- **The template fits the user's resume on one page.** `sample.mjs` draws the user's own content, tailored by hand
  for the People Profilers posting (Frontend group first, Redis added from Adventist Inbox's fact), on Letter in
  Times. One page, 7 KB, 91 ms. It holds about four more one-line bullets before it turns to two pages (at 6 extra:
  2 pages).
- **The page count can be read while laying out.** A fixed `Text` with `render={({ totalPages }) => ...}` reported
  1 and 2 correctly in every run. No PDF parsing is needed.
- **The text is clean.** `pypdf` reads the sample back in order: name, title, contact line, "SUMMARY", the skills,
  each role, each "•" bullet. A first run drew the title 3pt below the name's baseline, over it, with the line
  height set only on the page; setting `lineHeight` on the name and title fixed it. The build sets it per style.
- **Duplicates are found by words, not meaning.** pgvector on the stored embeddings: each website fact's nearest PDF
  fact is the Full-Stack header fact (0.88 to 0.91), not its twin, and two different PDF facts reach 0.87. Word
  containment (`overlap.py`): every website fact finds its twin at 0.75 to 1.0; the highest score between two
  different facts is 0.67 (a site fact against the summary), and between two PDF facts 0.58. Hence 0.70.
- **The PDF's links are annotations.** `pypdf` finds `linkedin.com/in/s0vers`, `github.com/s0vers`, `s0vers.com`
  and the i18n starter's repository behind the words. Its fonts are Computer Modern (CMR10, CMBX12, CMCSC10), Letter
  size.

Unproven until built: that `unpdf` returns the same annotations as `pypdf`; the extraction's entry quality, which
the eval measures.

## ARCHITECTURE.md and DESIGN.md

- Domain: **Entry**.
- Data: `entries`; `chunks` "and the entry it belongs to"; `settings` gains the title; `applications` "the lines
  left out to fit".
- Behaviour: a new paragraph, **A resume is cut from the user's own**: the base, the role rule, one page.
- Behaviour, **Grounding**: an entry's header is checked against its document like a fact.
- Behaviour, **The profile map**: roles and projects come from entries.
- Tools: `edit_entry`. Skills: `build_resume` and `build_cv` "from the user's resume".
- DESIGN.md: the resume's printed layout, and the import card's Already known and Disagrees rows.
- A `NOTICE` line crediting Jake's Resume under CC BY 4.0.

## Done when

1. The links behind a PDF's words are read and offered.
2. The location is never saved as a placeholder, the email or the phone.
3. An upload stores its entries, each fact under the entry it was listed under, and each header grounded.
4. The same PDF given again keeps every unchanged fact's id and files it under its entry.
5. Older facts that say the same are listed and retired only on the user's press; a disagreeing date is named.
6. A second resume replaces the base and lists what is no longer on it.
7. A GitHub repository is a project entry, and joins an uploaded project with its address.
8. The profile map's role and project nodes come from entries.
9. A resume follows the template: sections, headers on the right, bullets, links written out.
10. A line under a role that cites another entry's fact is removed, with the reason.
11. A resume shows every role, two or three projects, at most three bullets each, headers copied, never written.
12. A resume is one page; what was left out to fit is stored and counted.
13. The user can edit an entry, hide it, and move a fact, on Profile and from a chat.
14. The eval from the user's resume and the People Profilers posting passes.
15. typecheck, lint, test, e2e (light and dark) and the Docker image pass.

## Implementation plan

### Files

| File                                                       | Change                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `lib/knowledge/document.ts`                                | `documentText` returns the links behind the text                         |
| `lib/db/migrations/0021-entries.ts`                        | `entries`, `chunks.entry_id`                                             |
| `lib/knowledge/entries.ts`                                 | Read the base, store entries, restatements, retire, edit, move a fact    |
| `lib/knowledge/ingest.ts`, `retrieve.ts`                   | Entries in the transaction; a fact carries its entry                     |
| `lib/skills/import-document.ts`, `results.ts`              | Entries in the extraction, grounding, the location rule, the card's rows |
| `lib/skills/import-github.ts`                              | A project entry per repository                                           |
| `lib/knowledge/map.ts`                                     | Roles and projects from entries; `rolePattern` deleted                   |
| `lib/settings/index.ts`, `app/forms.ts`                    | `contact.title`                                                          |
| `lib/applications/document.ts`, `pdf.tsx`, `fit.ts`        | Sections with entries, `documentLines`; the template; the fit            |
| `lib/skills/check-claims.ts`                               | The role rule                                                            |
| `lib/skills/write.ts`                                      | The base offered, the new draft, assembly, the fit                       |
| `lib/skills/ats-check.ts`, `brief.ts`, `interview-prep.ts` | Read through `documentLines`                                             |
| `lib/tools/edit-entry.ts`, `index.ts`                      | `edit_entry`                                                             |
| `app/actions.ts`, `app/profile/*`                          | `retireFacts`; Title; the Resume section                                 |
| `components/results/document.tsx`, `import.tsx`            | Entries drawn; trimmed count; Already known, Disagrees, Retire them      |
| `evals/import-document.eval.ts`, `evals/write.eval.ts`     | Entries; the user's case                                                 |
| `e2e/seed.sql`, `e2e/screens.spec.ts`                      | A base, a written resume, an import card with retirements; their shots   |
| `ARCHITECTURE.md`, `DESIGN.md`, `NOTICE`                   | As above                                                                 |

### Commit order

Each passes `pnpm typecheck`, `pnpm lint` and `pnpm test`. A bug fix starts with its failing test.

1. Never save a placeholder or the email as the location. Test first.
2. Read the links behind a PDF's words.
3. Store entries and the entry each fact belongs to. Migration 0021, `entries.ts`, `ingest`, `retrieve`,
   ARCHITECTURE.md's Domain and Data.
4. Read a resume's structure in its one extraction call. Schema, prompt, grounding of headers, `contact.title`, the
   card listing entries, the import eval.
5. Read the structure of a resume already stored, keeping its unchanged facts.
6. Offer to retire older facts a resume restates, and name dates that disagree. `retireFacts`, the card's rows.
7. Replace the base when a second resume is uploaded.
8. Make each GitHub repository a project entry.
9. Build the map's roles and projects from entries. Deletes `rolePattern`.
10. Draw documents in the new template. `pdf.tsx`, `WrittenDocument`'s sections, `documentLines` and its readers,
    the card, NOTICE, DESIGN.md, e2e shots.
11. Remove a line that cites a fact from another entry.
12. Cut each job's resume and CV from the base. The draft, the offer, assembly, ARCHITECTURE.md's paragraph.
13. Fit a resume on one page.
14. Edit, hide and move entries on Profile and from a chat. `edit_entry`, the Profile section, Title.
15. The eval from the user's resume and the People Profilers posting.

Commits 1 and 2 stand alone. 10 and 11 need 3. 12 needs 4, 10 and 11. 13 needs 10.

### Tests, one for each Done-when line

All run on `provenfit_test` with `MockLanguageModelV4`; none calls a provider.

| Done when            | Test                                                                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Links              | `documents.test.ts`: a PDF built in the test with react-pdf, words "GitHub" linked to `https://github.com/you`, reads back with that link and without `mailto:`; `ownLinks` offers it                                 |
| 2 Location           | `skills.test.ts`: the mock returns `[EMAIL]` as the address; the saved contact has no address (fails before commit 1)                                                                                                 |
| 3 Entries stored     | `knowledge.test.ts`: an extraction with two roles and a project stores three entries in order, each fact with its `entry_id`; a role whose dates the text lacks is stored with them empty and listed in `leftOut`     |
| 4 Same PDF again     | `knowledge.test.ts`: facts stored before entries existed; the same text structured keeps their ids, files them, and stores only what is new                                                                           |
| 5 Already known      | `knowledge.test.ts`: the user's site facts (from the fixture) are listed against their twins at ≥ 0.70 and nothing pairs below; nothing is retired until `retireFacts`; an "Oct 2024" against "October 2023" is named |
| 6 Second resume      | `knowledge.test.ts`: a second upload hides the first's entries and lists its facts it does not restate; GitHub facts keep their entries                                                                               |
| 7 GitHub             | `github.test.ts`: a repository makes a project entry; one whose address matches an uploaded project's link, in other case, joins it                                                                                   |
| 8 Map                | `map.test.ts`: a project entry with no repository and a role whose facts never say "at" each make a node holding their facts; a hidden node stays hidden after the rebuild                                            |
| 9 Template           | `documents.test.ts`: a rendered resume's text, read back with `unpdf`, has the sections in order, "linkedin.com/in/you", "•" bullets, and each role's dates on its title's line                                       |
| 10 Role rule         | `write.test.ts`: a line under a role citing a project's fact is removed with the reason naming both, and the checker is not asked about it (fails before commit 11)                                                   |
| 11 Cut from the base | `write.test.ts`: the mock writes a role's dates in a bullet header; the stored headers are the entry's; every role appears; at most three projects and three bullets each                                             |
| 12 One page          | `write.test.ts`: a draft of ten bullets per role is fitted to one page, drops projects first, keeps a bullet per role, and stores what it dropped in `trimmed`                                                        |
| 13 Edit              | `actions.test.ts` and `tools.test.ts`: moving a fact changes its entry and marks the resume citing it stale; a hidden entry is not offered to the writer                                                              |
| 14 The eval          | `evals/write.eval.ts`, against the real provider, below                                                                                                                                                               |
| 15 Screens           | e2e: the resume card, its PDF's first page drawn in the browser, the import card with Already known, in light and dark, with no axe violation                                                                         |

### The eval

`evals/write.eval.ts` gains a case built from the user's resume as entries and the People Profilers posting, with the
user's GitHub facts for the i18n starter and three other repositories as distractor projects, and the five gap-answer
facts as distractors with no entry. It passes when:

- the PDF is one page, with Summary, Technical Skills, Experience, Projects and Education in that order;
- both roles appear with their stored headers, and no bullet under either cites a project's fact;
- Next.js, React and Node.js appear in the first skill group;
- no bullet says "AWS" or "Firebase" under a role;
- no two bullets start with the same three words;
- at most 20% of lines are removed by the claim check.

`evals/import-document.eval.ts` gains the user's resume text: six entries with the PDF's headers, and the i18n
starter's link.

Whether these fixtures carry the user's real resume is a decision below: the evals are committed, and the repository
is on GitHub.

### Edge cases

- A resume with two columns or a table: the extraction reads what `unpdf` gives; entries that fail grounding are
  left out and listed. The card says so.
- A role with no bullets: its header shows with none, and the writer may add proven facts that belong to it.
- A project the user hid: never offered.
- Two roles at one company: two entries, kept apart by title and dates.
- A gateway or local model that returns no `entries`: the facts are stored with none, as today, and the card says
  the structure could not be read.
- A posting that matches no project: the two highest by `position` are offered.
- A document written before this ships: it parses with empty `entries`, and is drawn in the new template as plain
  sections.
- Moving the only fact of a role: the role keeps its header and shows no bullets.

## Not doing

- An embedded Computer Modern face (see Decisions).
- More than one template, or choosing one per search. `searches.template` stays as it is.
- Detecting restatements across all collections and every import. Only a resume upload compares.
- The role rule for the cover letter. Its sentences are prose, not bullets under a header; it gets entry labels only.
- Rewriting gap answers into usable facts. The gap-questions worker owns that.
- Reading a resume's layout from its fonts or positions. The model reads the text.

## Risks

- **The extraction misfiles a bullet.** The claim check's code rule then trusts a wrong entry. The model check's
  "where it is listed" sentence is the second gate, the import card shows every entry to the user, and Profile can
  move a fact. The import eval measures it.
- **0.70 is measured on one user's 16 pairs.** The gap is thin: 0.75 for the lowest twin, 0.67 for the closest
  non-twin. A wrong pairing only lists a fact; nothing is retired without the user's press.
- **One page drops something the user wanted.** The trimmed lines are listed, and the order is fixed and predictable.
  An overflow the drops cannot fix is saved and said.
- **Times does not look like Computer Modern.** It reads close at a glance. The embedded face is the user's call.
- **Overlap with the ATS worker.** Its branch changes `lib/knowledge/document.ts` and `lib/skills/ats-check.ts`.
  Commits 2 and 10 here touch both. This branch rebases onto theirs once it merges; the edits are a few lines each.
- **Overlap with the gap-questions worker.** Its answers become `other` facts. Here they can only reach Summary and
  Skills. If that worker files an answer under an entry, the role rule applies to it unchanged.
- **One more mid-tier call per upload of an already-stored resume.** About the size of today's import.

## Decisions for the user

1. **The face.** Recommended: built-in Times, which needs no files and whose text the prototype read back cleanly.
   The other way is CMU Serif, Computer Modern under the SIL Open Font License, embedded: closest to their PDF, four
   font files in the image, and a text-extraction test before it ships.
2. **Page size.** Recommended: US Letter, as their PDF and Jake's template use. The other way is A4, today's size and
   the size in Bangladesh and Vietnam.
3. **Links in the header.** Recommended: write each address out (`linkedin.com/in/s0vers`), linked, since an ATS
   reads text. The other way is their PDF's "LinkedIn | GitHub | Portfolio", linked, which an ATS reads as three
   words.
4. **Location in the header.** Recommended: show it when set, after the email, since recruiters filter by place.
   Their PDF has none. Their saved Location is the email and must be cleared or replaced either way.
5. **Full-Stack Developer's start.** Their PDF says October 2023, their site October 2024. Recommended: keep the
   PDF's and retire the site's three facts. Their site may need the same fix.
6. **The repair list above.** Approve it as listed, or name rows to keep.
7. **The eval fixtures.** Recommended: commit an anonymised copy of their resume with the same shape (two roles at
   one company, a project with a link, a project dated inside a role, the site's duplicates), and read the real one
   from a git-ignored `evals/private/` when present. The other way is to commit their real resume, which publishes it
   on GitHub.
8. **Projects shown.** Recommended: two or three, chosen per posting. The other way is always their PDF's two.

## Follow-ups

- `searches.template` holds "classic" and nothing reads it. By rule 1 it goes, or becomes the choice of template
  when there are two.
- Restatement checks for every import, not only resumes: the user's site added 7 duplicates through a link read.
