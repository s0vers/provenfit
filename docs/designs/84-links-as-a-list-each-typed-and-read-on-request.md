# Links as a list, each typed and read on request

GitHub issue: s0vers/provenfit#84. Part of the series #82 to #88.

Depends on:

- #82, for new chats. A Read started on the Profile page opens a chat of its own, the way a job page's buttons do after #82. `generalThread()` is gone by then, so nothing here uses it.
- s0vers/provenfit#97, "Links: three bug fixes before #84", which shipped first on the comma-separated list. It adds the scheme when a link is read, stops `rememberContact` saving every link it finds (and drops the eight-link cap), and replaces the email before the links.

## Why

Links are one text field separated by commas. Provenfit cannot tell a LinkedIn profile from a portfolio, so it cannot choose how to read one, and the user cannot say which go on a resume. Since #97, a link found in a chat or a document is hidden from the model for that one call and never saved, so the user has to type it into the field, and the facts a page gave are not grouped under its address.

The user wants each link as a row they can type, read on request, and put on their resume or not. A LinkedIn profile is read from the PDF LinkedIn's "Save to PDF" makes.

## What the user sees

### On the Profile page

- A Links card under Contact. Each link is a row with its address, its type, an "On resume" checkbox, a Read button and a remove button. A field at the end adds a link. There is no limit on how many.
- Each change saves at once, the way switching a learning on or off does. There is no Save button for links.
- There are three types, and the type chooses how the link is read.
  - **LinkedIn**, for `linkedin.com/in/<name>`. Its button reads "Upload PDF" and takes the PDF from LinkedIn's "Save to PDF". LinkedIn is never fetched.
  - **GitHub**, for `github.com/<user>`. Read imports that account's repositories.
  - **Website**, for anything else. Read reads the page.
- The type is guessed when a link is added and can be changed. GitHub can be chosen only for an address of the shape `github.com/<user>`.
- "On resume" is on for every new link. The resume header shows the links that have it on, written without `https://`, `www.` or a trailing slash.
- Read opens a new chat and runs there. The user sees their request ("Read you.dev.") and the agent's import card with the facts it saved and the ones it left out. A page that has not changed since it was last read says "Already saved" and costs nothing.
- The facts a page or a PDF gave are grouped under the link's address in the fact list below. GitHub's facts stay grouped by repository, as they are today.

### In a chat

- When the agent reads a page the user gave (`import_document` with an address), the import card offers **Add to links** for that address. A resume or page that names the user's own profiles adds one Add button for each of them. Nothing becomes a row until the user clicks. A clicked button turns into "Added".
- The GitHub import card offers Add to links for `github.com/<user>` in the same way.
- An address already in the list when the card was made gets no button.
- A pasted job posting goes to `read_posting` as it does today. Its card is a job, so it has no Add button and never becomes a row.
- The user can ask in words to add a link, change its type, switch "On resume" or remove it. The agent does it with `save_settings`.
- A LinkedIn PDF can be attached in the composer like any document.
- A LinkedIn profile address given in a chat is not fetched. The agent says that LinkedIn shows a profile only to people signed in, and asks for the PDF from "Save to PDF".

## Design

### Data

- The `contact` setting's `links` becomes a list of `{ url, kind, onResume }`, where `kind` is `"linkedin" | "github" | "site"`. The address is stored as the user gave it. Two entries never have the same address (see the same-address rule below).
- Entries have no id. Nothing refers to a link but its address, and the address is unique in the list.
- A stored list of plain addresses still reads. The schema's `links` is a `z.preprocess` that turns a string into `{ url, kind: linkKind(url), onResume: true }`, so every existing link stays on the resume. Without it `getSetting("contact")` would throw, and `prepare()` calls it before every model call. The next save writes the new shape. A SQL migration was the other choice, but it would have to repeat the type rules in SQL.
- `documents` does not change. A link's facts are found by the document name, which is the link's address.

### The link rules

One module, `lib/settings/links.ts`, holds the shape and every rule about an address. It imports nothing that touches the database, so the Profile form uses it in the browser.

- `linkKinds` and the entry's zod schema.
- `linkKind(url)` guesses the type.
  - `linkedin` when the host is `linkedin.com` or one of its subdomains and the path starts with `/in/`.
  - `github` when the host is `github.com` or `www.github.com` and the path is one segment of GitHub's username shape, with an optional trailing slash. `usernameShape` moves here from `lib/github/read.ts`, which imports it, so the rule is written once.
  - `site` for everything else, including `linkedin.com/company/…`, `github.com/<user>/<repo>`, `x.com/<user>` and `twitter.com/<user>`.
- `linkCore(url)` is the address in lower case without its scheme, `www.`, a trailing slash, a query or a fragment. Two addresses are the same link when their cores are equal.
- `shownLink(url)` is the address without its scheme, `www.` and a trailing slash, as the resume header writes it.
- `ownLinks(text, contact)` is the profile-shaped links in a document, the ones the import card offers. That is a `linkedin.com/in/…` or `github.com/<user>` address, or a bare domain (no path) that is the email's domain or whose host holds the user's first or last name of three or more letters. Links already in the list are left out.
- `reader(link)` says how a link is read, as a table keyed by `kind`.
  - `github` runs `import_github` with `{ username }` from the address.
  - `site` runs `import_document` with `{ name: url, url, origin: "chat" }`.
  - `linkedin` needs a file, then runs `import_document` with `{ name: url, text, origin: "upload" }`.

### Reading a link

A new server action `readLink(url, form)` in `app/actions.ts`, built like `importMyGithub` and the job buttons.

1. Parse `url` with zod and find the row with that address. A missing row, or no model connected, is an error on the Profile page.
2. For a LinkedIn row, read the file with `documentText` before anything is stored, as `uploadDocument` does. A file that cannot be read is an error on the page.
3. Open a new chat with #82's `newThread`. Add the user's message, "Read <shown address>.", with the file attached for LinkedIn.
4. `startTask("import", chat, …)` runs the skill `reader(link)` names, with `task.step` and `progress` as `importMyGithub` passes them, and stores the result card as the agent's message.
5. Redirect to the chat. A new chat has no running task, so the one-task-per-chat check never refuses this.

A read that fails ends the task with its reason under the user's message, as every task does. That covers a page that is gone, a site with a challenge in front of it, a refused download and GitHub's rate limit.

`import_document` changes in two places.

- When it is given `url`, the document is named by that address, whatever name the model chose, so a page read from a chat and from a row group under one name.
- Its result gains `links: string[]`, the addresses its card offers. That is the page's own address when it read one, plus `ownLinks` of the text, minus the links already in the list when it ran.

`import_github`'s result gains the same `links`, holding `github.com/<user>` unless that is already in the list.

The robots.txt rule does not change. An address the user gives is read because they asked ([ARCHITECTURE.md](../../ARCHITECTURE.md), Behaviour, "Finding a company's jobs"). A link to this machine is still refused by `publicFetch`.

### LinkedIn

- `readPage` in `lib/web/read.ts` refuses a `linkedin.com/in/…` address before downloading, with a `PageError` that says to use LinkedIn's "Save to PDF" and attach it. This one guard covers `fetch_page`, `import_document` and any address typed in a chat. LinkedIn job postings (`linkedin.com/jobs/…`) are not affected.
- A LinkedIn row's Read is the upload. The PDF is read by `documentText` and saved by `import_document` under the row's address.
- Never fetching LinkedIn means its sign-in wall needs no detection, and its public teaser pages, which list other people, are never read into the user's facts.

### Adding from a card

- A shared `AddLinkButton` in `components/results/` calls a new server action `addLink(url)`. The import card and the GitHub import card both render it, one per address in the result's `links`.
- `addLink` saves the row with `linkKind(url)` and "On resume" on, and answers whether it was added. It saves nothing when the address is already a row, and the button shows "Added" in both cases.
- The button saves at once and sends no message, like answering a Needs-you card. Saving what the user clicked needs no model. ARCHITECTURE.md's "In the conversation first" gains that case beside job buttons and next-step chips.
- A card is stored with the conversation, so after a reload its button shows again. Clicking it then changes nothing and shows "Added".

### Changing links from the conversation

`save_settings` gains one optional input, `links`, a list of `{ url, kind?, onResume?, remove? }`. Each entry changes the row with that address, or adds one when there is none. Its description grows by one clause, "or a change to the user's own links", and stays under the limits in `test/prompt-size.test.ts`. No tool or skill is added, so the 22-callable cap holds.

### Placeholders

A placeholder is the token (`[LINK_1]`, `[EMAIL]`) that `lib/ai/placeholders.ts` puts in place of a contact detail before text goes to a model, and swaps back in what the model returns.

- `placeholders` reads each row's `url`. Its token is still numbered by position. Tokens live only inside one model call, so an older chat never holds one.
- A link is matched by its core, with an optional scheme and `www.` before it and an optional `/` after it, in any case. So a row `https://www.you.dev/` also replaces `you.dev` and `www.you.dev/` in text, and a row `github.com/you` replaces `https://github.com/you`.
- A match must not follow a letter, a digit, `@`, `.` or `-`. So `you.dev` is not replaced inside `sub.you.dev` or `jobs@you.dev`.
- Restoring writes the address as it is stored.

### Resume header

`renderPdf` in `lib/applications/pdf.tsx` lists the rows with `onResume` on, in list order, as `shownLink(url)`.

## Alternatives considered

- **Fix the bugs and keep one list of addresses.** It solves the bugs, which ship first as their own follow-up. It does not let the user say which links go on a resume, choose how each is read, or add a link from a chat without typing it.
- **Eight types guessed from the host.** Portfolio, blog, project and personal site are all read the same way, so the extra types decided nothing. Three types each choose a reader.
- **No type, reader chosen from the host when Read runs.** It works for the hosts the rules know. The user asked to say which kind each link is, so the type stays, and it is what they change when the guess is wrong.
- **A read log on `documents.source_url`, and retiring a link's facts when it is read again.** Documents are unique by their text, so an unchanged page stores nothing, a GitHub profile has one document per repository, and a read with no surviving fact stores none. "Last read" would never move, and retiring would wipe facts with nothing to replace them. Cut. See Not doing.
- **Fetch LinkedIn and detect its sign-in wall.** LinkedIn refuses most anonymous downloads, a redirect is not visible on the render path, and its teaser pages list other people. Cut in favour of the PDF.
- **Read every link given in a chat and add it as a row.** A posting or an article would become a row and be read into facts about the user. The Add button keeps the user in charge.

## Done when

1. Links are rows. Adding, changing the type, switching "On resume" and removing each save at once and survive a reload.
2. `linkKind` gives the type listed under The link rules for each shape named there, and the same-address rule stops a second row for `https://www.you.dev/` when `you.dev` is there.
3. A stored list of plain addresses reads as rows of the guessed type with "On resume" on, and every model call still runs.
4. Read on a Website row opens a new chat and stores the page's facts under its address. Reading it again unchanged says "Already saved" and calls no model.
5. Read on a GitHub row imports that account's repositories.
6. "Upload PDF" on a LinkedIn row stores the PDF's facts under the row's address. A LinkedIn profile address is never downloaded, from a row or from a chat.
7. A page read in a chat offers Add to links. Clicking it adds one row, and clicking again adds nothing. Nothing becomes a row without a click.
8. A pasted job posting becomes a job and leaves the links unchanged.
9. An imported resume with a GitHub profile, a LinkedIn profile, a project repository and someone else's site offers Add for the first two only.
10. Asked in a chat, the agent adds, retypes, takes off the resume and removes a link.
11. A row `https://www.you.dev/` replaces `you.dev` and `www.you.dev` in text sent to a model, and leaves `jobs@you.dev` and `sub.you.dev` alone.
12. The resume header lists only the rows with "On resume" on, written as `you.dev`.
13. [ARCHITECTURE.md](../../ARCHITECTURE.md) is updated in the same commits: the `settings` Data row, Behaviour "Privacy", "Reading pages" and "In the conversation first", and the `save_settings` row in Tools. [DESIGN.md](../../DESIGN.md) does not change. It describes no Profile page layout, and the Links card is built from `Card`, `Input`, `Checkbox`, a select and `Button`.
14. e2e covers adding, retyping, the "On resume" box, removing, and a Read that opens its chat. Shots checked in light and dark.

## Implementation plan

### Files

- `lib/settings/links.ts` is new and holds the shape and the rules above.
- `lib/settings/index.ts` gives `contact.links` the entry schema with the preprocess.
- `lib/ai/placeholders.ts` takes its `Contact` type from settings and matches links by core with the boundary rule.
- `lib/applications/pdf.tsx` filters the header and writes the display form.
- `app/forms.ts` drops `links` from `contactForm`. A new `linkForm` checks one address and refuses GitHub for an address that is not a GitHub profile.
- `app/actions.ts` keeps the stored links in `saveContact` and gains `addLink`, `changeLink`, `removeLink` and `readLink`.
- `app/profile/page.tsx` and `components/profile/forms.tsx` draw the Links card. The duplicated `Contact` type goes.
- `lib/skills/import-document.ts`, `lib/skills/import-github.ts` and `lib/skills/results.ts` gain the `links` field and naming by address.
- `components/results/import-document.tsx` and `components/results/github.tsx` render the new `components/results/add-link.tsx`.
- `lib/tools/save-settings.ts` gains the `links` input.
- `lib/web/read.ts` gains the LinkedIn guard.
- `lib/github/read.ts` imports `usernameShape` from `lib/settings/links.ts`.
- The tests that change are `test/settings.test.ts`, `test/ai.test.ts` (its `links` fixture becomes rows), `test/skills.test.ts`, `test/web.test.ts`, `test/threads.test.ts`, `test/documents.test.ts` and `test/read-posting.test.ts`. `e2e/screens.spec.ts` loses the comma field from its form test. `e2e/seed.sql` gains a `contact` row with two links in the old plain form, so the upgrade runs in e2e too.
- `ARCHITECTURE.md` changes as Done when 13 lists.

### Commits

Each commit ends with `pnpm test`, `pnpm lint`, `pnpm typecheck` passing, and the ones that touch a screen with `pnpm e2e` and the shots.

1. **Store links as typed rows.** `lib/settings/links.ts` with the schema, `linkKind`, `shownLink` and `usernameShape` moved from `lib/github/read.ts`, the preprocess in settings, and the readers moved to the new shape (placeholders by `url`, the PDF header filter, the profile form's type). The comma field keeps working until commit 3, because `setSetting` parses through the same preprocess. Checks the type table of Done when 2, and Done when 3 and 12.
2. **Match a link by its address, not inside other words.** `linkCore`, and the core match and boundary rule in `placeholders`. Checks Done when 11.
3. **Show links as rows on the Profile page.** The Links card, `linkForm`, `addLink`, `changeLink`, `removeLink`, the comma field removed, e2e and the seed. Checks Done when 1 and the same-address half of 2.
4. **Refuse to fetch LinkedIn profiles.** The guard in `readPage`. Checks the "never downloaded" half of Done when 6.
5. **Read a link from its row.** `reader`, `readLink`, naming by address in `import_document`. Checks Done when 4, 5 and the upload half of 6, plus the e2e Read.
6. **Offer Add to links on import cards.** `ownLinks`, the `links` result field, `AddLinkButton`. Checks Done when 7, 8 and 9.
7. **Change links from the conversation.** `save_settings` `links`. Checks Done when 10 and the prompt-size test.

### Tests

| Done when | Test                                                                                                                                                                                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1         | e2e: add `you.dev`, change its type, untick "On resume", reload, see the same; remove it, reload, it is gone                                                                                                                                                |
| 2         | `test/settings.test.ts`: a table of addresses to types, covering each shape named under The link rules; `addLink` twice with `you.dev` and `https://www.you.dev/` leaves one row                                                                            |
| 3         | `test/settings.test.ts`: write `["github.com/me", "you.dev"]` straight to the table; `getSetting("contact")` returns two rows with kinds `github` and `site`, both on the resume; `test/ai.test.ts`: `generate` runs with that stored value                 |
| 4         | `test/skills.test.ts`: `import_document` with a `url` answered from a fixture page stores facts in a document named by the address; a second run returns `duplicate` and the mock model has one call                                                        |
| 5         | `test/settings.test.ts`: `reader` for a GitHub row is `import_github` with the username, and for `github.com/me/` too; `test/github.test.ts` already covers the import itself                                                                               |
| 6         | `test/web.test.ts`: `readPage("https://www.linkedin.com/in/someone")` throws the PDF message and the stub download is never called; `test/skills.test.ts`: `import_document` with the PDF's text and `name` set to the row's address stores under that name |
| 7         | `test/skills.test.ts`: the result's `links` holds the page's address, and leaves it out once it is a row; `addLink` adds once                                                                                                                               |
| 8         | `test/read-posting.test.ts`: reading a posting leaves `contact.links` as it was                                                                                                                                                                             |
| 9         | `test/settings.test.ts`: `ownLinks` on `test/fixtures/resume.txt` extended with a repository and another person's site                                                                                                                                      |
| 10        | `test/threads.test.ts`, beside the other `save_settings` tests: each of add, `kind`, `onResume: false` and `remove`                                                                                                                                         |
| 11        | `test/ai.test.ts`: the cases in Done when 11, and `restore` writes the stored address                                                                                                                                                                       |
| 12        | `test/documents.test.ts`, beside the PDF test: a PDF from a contact with one row off the resume does not contain that address, and writes `you.dev` for `https://www.you.dev/`                                                                              |
| 13        | Read the ARCHITECTURE.md diff in each commit                                                                                                                                                                                                                |
| 14        | `pnpm e2e` and the shots in `e2e/shots/`. The Read test uses a row pointing at this machine, so it opens its chat and shows why the read failed with no outside call                                                                                        |

### Edge cases

- An address is not edited in place. The user removes the row and adds the new one, which loses nothing because a row holds no history.
- Removing a row keeps the facts it gave. They are removed one by one in the fact list, as any fact is.
- A Read with no model connected, or on an address that is not a row any more, is an error on the Profile page and opens no chat.
- A GitHub row whose account has no public repositories and no sign-in gives an empty card, as `import_github` does today.
- A file attached for a LinkedIn row that is not a PDF is read if it is text or Markdown, as any upload is.
- A garbage entry in an old stored list becomes a Website row. Its Read fails with "That is not a link."
- Many links make the resume header wrap. Nothing truncates it.

## Not doing

- A read log on a link ("read 3 Nov, 14 facts") or `documents.source_url`.
- Retiring or replacing a link's facts when it is read again. Changed text adds facts, and conflicts go to the user as new input does ([ARCHITECTURE.md](../../ARCHITECTURE.md), the learning loop, step 3).
- Fetching LinkedIn, or signing in to it.
- Reading a single GitHub repository through the GitHub reader. A repository address is a Website row read as a page until s0vers/provenfit#98, "Read one GitHub repository from its address".
- Reading links again on a schedule.
- Reordering rows. The header follows the order the links were added.
- Telling the user's links from other people's in an old list.

## Risks

- **Links the user has not added are not replaced after the import call.** #97 hides every link a document holds during its own extraction call. A profile link the user does not add is not in the list, so a later call that quotes it sends it as it is. Facts leave contact details out by the import prompt, which keeps this rare.
- **Old lists hold other people's links.** Installs that imported pages before the follow-up have them stored, and the upgrade turns them into rows on the resume. The user removes them on the Profile page. Nothing can tell them apart from the user's own.
- **A removed fact can come back** when a changed page or PDF is read again and the model writes it again. That is how every import behaves today.
- **The preprocess stays.** Any install may still hold the old shape, so it cannot be dropped later without a migration.
- **The tool description budget.** `save_settings` grows by one clause. If `test/prompt-size.test.ts` fails, another description is shortened in the same commit.
- **`ownLinks` guesses.** A company's bare domain that holds the user's name is offered too. It is only a button, and nothing is added without a click.

## Before building

This plan went through two Elephant-Goldfish review rounds, the last one by agreement. Round 2's blockers are fixed in this text. Its majors, in `docs/designs/reviews/84/round2/consolidated_review_report.md`, were settled before the first commit as follows. Where this section and the text above disagree, this section holds.

- **C1, the type check and old cards.** `setSetting` stays typed by the schema's output. In commit 1, `saveContact` turns each typed address into a row, keeping the type and "On resume" of a row already there with the same address, and the comma field shows `links.map((link) => link.url)`. Both results' `links` is `z.array(z.string()).default([])`, so a card stored before #84 still parses.
- **C2, one writer.** `changeLinks(edits)` in `lib/settings/index.ts` is the one function that writes links. It takes `{ url, kind?, onResume?, remove? }[]`, finds a row by `linkCore`, adds a row when there is none, refuses `github` for an address that is not `github.com/<user>` (`kindFits` in `lib/settings/links.ts`, which the Profile select also uses), accepts any stored address when changing or removing one, does one read and one write, and answers `{ added, changed, removed, refused }` as lists of addresses. `addLink(url)`, `changeLink(url, change)`, `removeLink(url)` and `save_settings` call it. The card and the Profile add field share `addLink`. Tests call `changeLinks`. `saveContact` leaves `links` as stored from commit 3 on.
- **C3, grouping under the address.** When `import_document` is given `url`, or a `name` with the same core as a row, the document is named by the row's stored address, or by `url` when there is no row. When that text is already stored, its document is renamed to that address with one `update`, and no model is called. The Profile page groups facts that are not from the user by `document.name`, not `document.id`, so two documents with one name share a group. `links` is worked out on every path that returns, the "Already saved" one too.
- **C4, `readLink` and #82's helper.** `startInChat` takes an optional title for the chat it makes. `readLink` names the new chat "Read <shown address>" and goes through `startInChat`, so no naming call is made. Its failures read as `importMyGithub`'s do: a GitHub error in its own words, anything else through `reasonFor`. "Calls no model" in Done when 4 holds when the first read kept at least one fact, since a read that kept none stores no document.
- **C5, redirects.** `fetchHtml` follows redirects itself, at most five, and refuses a hop whose address is a LinkedIn profile before it is requested. `readPage` refuses a LinkedIn profile before downloading and never hands that refusal to the browser engine. One rule decides both: `linkKind(url) === "linkedin"`.
- **C6, changing links from a chat.** Kept, as settled with the user. `linksNote()` beside `githubNote()` tells every reply the rows, each with its type and whether it is on the resume, so the model can name the row it changes. The addresses reach the model as placeholders like any contact detail, and the tool's input is restored before it runs. Done when 10 tests the tool and the note, not the model's choice.
- **C7, old lists.** The schema drops a later entry whose core matches an earlier one, so an old list with `https://github.com/x` and `github.com/x` reads as one row. #97's `alsoHide` addresses get the same core match and boundary rule as rows, numbered after them.
- **C8, the trailing boundary.** A match must not be followed by a letter, a digit, `-`, `_`, or a `.` and a letter or digit. A trailing `/` is taken only when no more of the address follows it, so `you.dev/blog` keeps its slash.
- **C9, tests.** Done when 12 reads the PDF's text with `unpdf`. Done when 8 holds by structure: only `changeLinks` writes links and `read_posting` never calls it, so its test is dropped as one that could not fail. Done when 9 joins its extra lines inside the test, gives the contact, and names the expected output. "Added" is covered in e2e on the seeded import card. The e2e Read uses a row for `127.0.0.1`, which the seed's connected model never reaches.
- **C10, wording.** The Why says what #97 left. LinkedIn is read from its PDF. Links save like a learning's switch. The follow-ups are #97 and #98. Junk in an old list fails to read with the download's own reason.
- **C11, layers.** `reader` is a `switch` beside `readLink` in `app/actions.ts`, not in `lib/settings`. `ownLinks` lives in `lib/skills/import-document.ts` and filters the links #97 already finds, so what is hidden and what is offered come from one scan. The name-in-host rule stays, since a personal site under a mail-provider address has no other way to be offered, and Risks already says it guesses.

## Follow-ups

Split out during the Elephant-Goldfish review, each its own issue:

- s0vers/provenfit#97: Links: three bug fixes before #84
- s0vers/provenfit#98: Read one GitHub repository from its address
