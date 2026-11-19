# Provenfit architecture

The interface is described in [DESIGN.md](DESIGN.md).

## Goal

Provenfit is a private job-search agent that runs on the user's own machine. It knows their background as facts they
control, searches and reviews jobs every day within a budget they set, proves each fit with evidence from those facts,
writes applications where every line is traceable, helps them through to the interview, and improves only from
learnings they approve.

It is built for any job seeker, and first for tech workers. It works in English.

## Rules

1. Every file, export, table, column, setting and dependency has one named purpose. If you cannot say what breaks when
   it is removed, remove it.
2. One way to do each thing: one database client, one AI client, one tool registry, one skill registry, one settings
   store.
3. Dependencies point one way: `app` → `skills` → `tools` → domain modules → `db`, `settings`, `ai`. Nothing imports
   upward. Only domain modules touch the database.
4. The user never edits a file. Every input is collected in onboarding or settings and stored in the database.
5. Types and the schema are written before the logic that uses them.
6. Every result card has one typed shape and one component that renders it. Chat and pages both use that component.
7. Nothing is learned without the user's approval, and everything learned can be switched off, edited or deleted.

## Domain

| Term        | Meaning                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------- |
| Fact        | One statement about the user, with its source and collection                                                    |
| Entry       | One part of the user's background as a resume shows it: the summary, a skill group, a role, a project           |
|             | or a qualification, with its header and the facts listed under it                                               |
| Node        | A thing facts are about: a skill, tool, project, role, certification or personal detail, with its spellings     |
| Search      | A named target such as "Frontend engineer", with its own criteria and schedule; a user has several              |
| Posting     | One job from one source                                                                                         |
| Match       | That a search found a posting. The posting is ranked cheaply and reviewed once, whichever searches found it     |
| Requirement | One thing a posting asks for. It is proven (a fact supports it), open (no evidence yet) or missing              |
| Application | What the user makes for a chosen job, one per job: resume, CV, cover letter, claim check, ATS result, stage     |
| Stage       | Reviewed, written, applied, interview, offer or rejected                                                        |
| Question    | A gap question: an open requirement many matches share, asked of the user                                       |
| Feedback    | The user's verdict on a job, a fact or a written line, with a reason; one verdict on a job holds everywhere     |
| Learning    | Something proposed from feedback. Used only once approved; can be switched off, edited, deleted                 |
| Thread      | A conversation with the agent: a chat (general, a morning report or one job's), or about a question or learning |
| Task        | One run of a skill, with its progress and cost                                                                  |
| Budget      | The daily cap on unattended spending                                                                            |

## Behaviour

- **Unattended, every day:** each search the user has not paused finds postings, ranks them all, and reviews the
  top few until the budget is reached. A run that found or reviewed something then writes its report into a chat
  of its own, titled "Morning report, 14 Nov" with the day where the user is, and sends a push notification that
  opens it if the user set one up. A run with nothing new makes no chat.
- **On the user's say:** writing a resume, CV or cover letter, the ATS check, and interview prep. In a reply,
  each waits for Go with its estimated cost first; a button that names one is the go itself. A reply that
  reaches one that would spend stops after that round, with the step stored as waiting, so it holds no task
  and a restart loses nothing. Its estimate is the median of the skill's last five runs priced at today's
  models, or the skill's usual size before it has run. Go runs the step with the input it was held with and
  lets the agent finish the turn; Cancel runs nothing. A step the user's next words ask for again with the
  same input runs without waiting again, since they have seen its cost. One that would come back from
  storage, such as a resume already written, never waits. One that cannot run yet, such as an ATS check
  before a resume is written, is known by the skill's `ready` before any estimate, and waits behind the
  step that makes it ready, on the same card: Go writes the resume, with its claim check, then runs the
  check on it; Cancel runs neither; and if the first fails, the second does not run. Its job button holds
  them the same way, since together they cost more than the button named.
- **Replies:** a reply and an import each run as a task in the app, not inside the request that asked for it.
  A task may report into no chat, as adding a job from the Jobs page does: it keeps the job it made in
  `tasks.result` and says so as a `result` event, and its card reads the last such task, with its cost, on load.
  The conversation follows the task as events: the reply as it is written, the tool or skill running, and each
  card as it is stored. Leaving the page does not stop the task, and opening it again picks the task back up.
  Stop ends it and keeps what was written and stored so far, and Continue goes on from there as from here does. A task that fails says why under the message it
  was answering and offers to try again from there or whole, and a page opened after the failure says the same until something more
  is said. One task runs per thread at a time, and tasks in several chats run at once. Each step
  says what it is working on, such as the page being read or the titles searched for, and the conversation
  shows every step of the turn as it happens, with how long each took. The task keeps that list, so a page
  opened in the middle of a turn shows the same steps and times.
- **Following a task:** the conversation follows a task at `/api/tasks/<id>` as server-sent events, sent with
  `Cache-Control: no-transform` so a proxy in front of the app does not hold them back until the task ends. A
  task a restart cut off is closed the next time its chat is used, or it would hold the chat busy for good. A chat
  made for a request whose task could not start is deleted, so a chat exists only once something is said in it.
- **Naming a chat:** while a chat has no name, each turn also asks the fast tier to name it in a few words from
  the user's last three messages. It runs beside the turn's task, so the turn never waits on it, and it is
  recorded with no task. A name the user chose is never replaced, and a failure is tried again next turn.
- **Taking a turn again:** the user can edit a message they sent, or ask for the last answer again. Editing
  removes that message and everything said after it, and the new words are answered in its place. Asking
  again removes only the answer. What a skill stored on the way, such as facts or a written resume, is kept,
  and so is the card of what was read from a document the message carried. A turn that failed can also be taken again
  from here: only what the agent said goes, and every tool and skill it ran stays and is shown to the model
  with what it was given and what it found, so nothing that finished is read or paid for twice. A turn a
  button started asked no model, and is taken again the same way: its skill runs again with what it was given.
  A failed turn taken again from here first finishes a Go the failure cut off, so the user is not asked for it twice.
- **Jobs, a shelf at a time:** every job found is on the Jobs page, once, whichever searches found it. Each
  sits on one shelf, worked out when it is read (`shelfOf` in `lib/jobs/list.ts`): Not a fit when the user said
  so; listed when pinned or applied for in any stage but rejected; Closed when its board closed it; Older when
  it was first seen longer ago than the age limit in Settings, 21 days unless changed; listed otherwise. Today's
  cards and the daily run's reviews take only listed jobs that are open. A job the user adds is pinned.
- **In the conversation first:** everything about a job is reachable where it is shown. A job in a list opens in
  place with what matches, what is written for it and buttons for every next step. A button that names a job and
  a skill runs that skill at once as a task, with no model asked what was meant, and shows in the conversation
  as the user's message and the agent's card. A button that only saves what the user clicked, such as Add to
  links on a card that read a page or a resume, saves it at once and sends no message, since no model is needed;
  any other button is the user's next message. A job also has a
  page of its own, as another way in, never the only one. Under a reply the
  usual next steps are offered as one click.
  A message a button sent names its job by id, so the agent knows exactly which is meant, and the conversation
  shows the user the words without it.
- **One chat per job:** each job has a chat of its own, made the first time the user presses Discuss, which is
  the one job button that leaves the page. It is named "Title at Company" and never renamed, since its header
  shows the job; deleted, it is made again on the next Discuss. Every reply in it is told the job's id, rank,
  review, documents and stage, and the start of its posting fenced off as someone else's text (`jobNote`),
  beside the facts, so the instructions and tool list stay the same and cached. A button pressed on a page
  that asks a model runs in the job's chat and the page stays, its row following the task. "Not a fit", "I
  applied", Pin and Move back ask no model and are written straight to the job, with no chat made.
- **Many things, a few at a time:** work over many items, such as a user's repositories, asks the model about
  a few items per call, a few calls at once. Each is saved as its call is answered and the step shown names
  the ones being read. A call that fails is tried again one item at a time, and an item that still fails is
  named on the card and read again next time.
- **Thinking time:** a call says how hard the model should think. Chat replies and copying facts out of a
  document think little; a review thinks more. Thinking is time the user waits and tokens they pay for.
- **Reading pages:** a page is downloaded first, which is quick and works for most. When the site refuses the
  download, or serves a shell with nothing to read, the page is loaded in the renderer and read from there. The
  renderer is Lightpanda, a headless browser engine, running as its own service and always on, so there is
  nothing to switch. A page that is gone, or a link to this machine, is never tried there. A site that puts a
  challenge in front of every visitor still cannot be read, and the user is asked to paste the posting. A
  LinkedIn profile is never fetched or loaded there, whether given or reached through a redirect, which is
  followed one hop at a time so each address is checked before it is asked for: LinkedIn shows a profile only
  to people signed in. The renderer follows redirects on its own, so a page that leads it to a profile is refused
  and nothing it read is kept. The user attaches the PDF its "Save to PDF" makes instead.
- **The user's links:** each is read on request, by its kind: a website as a page, a GitHub account through
  `import_github`, a LinkedIn profile from its PDF. A read opens a chat named for the link, so no model names it,
  and a page or PDF is stored under the link's address, so its facts are listed there however it was reached.
- **What is read from a page:** the text a person would read, with headings and list items marked and the
  site's furniture (menus, footers, cookie notices, pop-ups, side columns) left out; if that leaves almost
  nothing, the page is read whole. A page is decoded with the encoding it states. A PDF is recognised by how it
  starts and read as text, and a Google Docs or Drive share link is read from the address that serves its
  content. These follow what Firecrawl's open-source scraper does, written here from scratch.
- **Finding a company's jobs:** the address is read for the hosted board the company uses, wherever the page
  writes it: a link, an embedded frame, or the script that draws the board. Failing that, the links most likely
  to be its careers page are followed, two at most, taken from the page or else from the site's sitemap.
  Failing that, a careers page that declares its jobs as `JobPosting` data, as careers pages do for search
  engines, becomes a board of its own, read again each day: up to forty job pages, four at a time, each stored
  once whatever tracking its link carries. No model is asked. A page Provenfit picks for itself is read only if
  the site's `robots.txt` allows it; an address the user gives is read because they asked.
- **A gateway's notice:** a gateway in trouble can answer with a notice of its own where the model's words
  should be, with a status that says all is well. It is known by its phrases, in each language it has been
  seen in, since its shape is that of any short answer. It is never stored as what the agent said, and the call
  is tried again; if that fails too, the user is told the provider had a temporary problem.
- **Other people's text:** a posting's text goes into a prompt inside a tag whose name is random each time,
  with a line telling the model that nothing inside is an instruction, so a posting cannot tell the model what
  to conclude.
- **Forms:** every form has one Zod schema in `app/forms.ts`. The browser checks it before sending and shows
  what is wrong under each field; the server action checks the same schema again.
  `app/forms.ts` holds only the rules and how a form is read, so the browser and the server can both import it.
  A form on a page is keyed by what is stored, so it starts again when that changes elsewhere, such as a budget
  agreed in the conversation. Profile's links are saved a row at a time, the moment each changes, so the contact
  form leaves them as they are. On the provider form a key left blank keeps the key already saved, since the
  browser is never sent it. A search may have no boards: it then holds only the jobs the user adds by hand.
  After a failed try the first wrong field is focused, once for each new set of problems and not as each is
  cleared, and a field's message goes as soon as it changes. The browser's own validation bubbles are off, so
  there is one way a mistake shows. A saved search keeps its name, since the name is what the conversation calls
  it by.
- **Job intake:** the daily search, a search on demand, a pasted link and pasted text all go through `read_posting`.
  A link or text the user adds, in a chat or with the Add a job card on the Jobs page, is first looked for among
  the stored jobs: a link as given, without its tracking, and for a hosted board's posting by the key its board
  stores it under; text by its hash. A job found that way is pinned and shown with when and by what it was
  found, and nothing is read or spent. A new one is stored pinned, filed under no search, and ranked at once.
  The Add card's task reads the posting and then reviews it, one at a time.
- **Sources:** five remote job boards with public feeds (Remotive, Himalayas, Jobicy, Remote OK, Arbeitnow) and
  company job boards on Greenhouse, Lever and Ashby. The user can connect a company by giving any address of
  it: its website, its careers page or one of its postings.
  Every posting shows a link to the board it came from, as the boards ask.
  A Greenhouse, Lever or Ashby board lists every job it has, so a read that succeeds and lists something
  closes the board's jobs it no longer lists and opens again those it lists once more; a failed or empty read
  closes nothing. A careers page is read a few pages a day, so its job closes only when its own page says so,
  as any job does when `read_posting` reads that from its page. A job seen again is open again.
- **The honesty line:** the writer may reword, reorder and emphasise facts. A line the claim check cannot trace to a
  fact is removed and becomes a question.
- **A resume is cut from the user's own:** an uploaded resume is read into entries, its summary, skill groups,
  roles, projects and education in its order, each fact filed under the entry it was listed under; GitHub adds a
  project per repository, joined to the resume's project that links to it. That is the base, and the newest
  uploaded resume replaces it. Each job's resume shows every role and qualification, the two or three projects
  whose facts the posting brings back first, and the skills and summary, with the writer choosing and wording
  the lines; titles, employers, places and dates are copied from the entries and never written by a model. Before
  the claim check asks a model, a line under a role or project may rest only on that entry's own facts. A resume
  is fitted to one page by leaving lines out in a fixed order, the last project while more than two show, then
  the last line of the longest entry, never a role's only line, then the summary's last line, and says what was
  left out; a CV is not fitted. Older facts a new resume says again are offered for retiring, never retired
  without the user's press.
- **Written PDFs:** a written document opens as a PDF from `/api/documents`, with the user's contact details added
  at the top. A link made before a job had one application also names a search, which is ignored so the link
  still opens.
  Links to them are made from the address the browser used, so they work however the app is reached.
- **Grounding:** what a model writes is checked against what it was given, without a model, in `lib/ai/grounding`.
  A fact taken from a document or a repository is saved only if every number and name in it appears in that
  source, and so is each field of an entry's header; the rest are shown to the user as left out. A posting's title and company are copied from the posting
  or left empty. A requirement that names what the posting does not is not reviewed. A written line that passed
  the claim check is still removed when it states a number or name its cited facts do not.
- **The profile map:** the facts are grouped into nodes with no model: each term of `lib/jobs/technologies.ts`
  a fact names, each role and project entry holding the facts that belong to it, so a repository and a project
  on the resume are nodes too, and each personal detail fixed patterns find. A term that is also a common word, such as Go, names its node only with its capital and not as a
  sentence's first word, or in a spelling that is not a word, such as "golang". The map is built again when what
  it is built from has changed since the last build, checked where every job is ranked and when the app starts;
  everything else reads what was stored. A build that fails keeps the last map.
  Memory checks it too when it opens, so facts written outside the app, such as seeded ones, reach the map; a
  map that is current costs one query.
- **Spending once:** a document already read, a repository that has not changed, a review whose facts have not
  changed and a document already written are returned from what is stored, not run again, unless the user asks
  for a new one. In a conversation the model is told a skill's outcome in a few fields, not its whole result;
  the facts closest to the user's message are put in front of it; a long message is carried into later turns
  shortened; a tool call repeated with the same input is answered from the first; and the instructions and tool
  list are marked for the provider's prompt cache, except through a gateway, which was measured to charge for
  writing the cache and never read it back. The tool list itself is kept short, since without a cache it is
  read again on every round. The conversation runs on the middle tier.
- **Cost:** every model call goes through `generate` in `lib/ai`, which records it with its cost. A task's cost is
  the sum of its calls, and today's spend is the sum of today's. Only unattended work is held to the budget, and it
  does not run until a budget is set. The budget is checked before each review, not in the middle of one, so a
  review that starts is always finished.
- **Privacy:** name, email, phone, address and links are replaced with placeholders inside `lib/ai` before every model
  call and restored when a document is rendered. A link is found however it is written, with or without its scheme
  and `www.`, and never inside a longer word or address, so `you.dev` stays in `jobs@you.dev`.
- **Local models** are selectable in onboarding. A skill that is reduced on a local model says so where it runs.

## The learning loop

1. **A job doesn't fit.** The verdict and reason are stored as feedback. `learn_from_feedback` proposes a learning,
   such as "Avoid on-call roles". With no reason given, similar postings rank lower and the list says why.
2. **Something is wrong.** A corrected fact keeps its old version as history. A wrong review line or written line
   stores a correcting fact. Everything that relied on the wrong thing is marked stale. A wrong node on the
   profile map is hidden, renamed, re-spelled or merged on Memory, and the change outlasts every rebuild.
3. **New input.** New facts are checked against existing ones, and conflicts go to the user. Affected matches are
   marked stale.
4. **Questions.** `ask_gaps` collects the open requirements most matches share and asks a few a day. Each is asked
   as a question about the user, worked out from the requirement's wording by rule with no model
   (`lib/learning/gaps.ts`): "Project experience using AWS" is asked as "Have you used AWS in a project?". A yes
   becomes a fact with the user as its source, in the same words: "Has used AWS in a project". The question's row shows what was
   saved, with Undo, which deletes the fact and asks the question again. A no saves nothing. An instruction to applicants, such as "Submit a cover letter", is
   never asked. One that asks for a link, such as "Provide GitHub profile", asks the user to add that kind of link
   on Profile, once for the kind and only while they have none; No stops asking for it.
5. **Refresh.** `reevaluate` re-ranks stale matches automatically. A full review re-runs only for the top few or on
   request, because it costs money.
6. **Compounding.** Every correction also becomes a test case for the skill that got it wrong.

A learning acts through words: it carries a few terms, and a posting that mentions one ranks lower or higher.
That needs no model at ranking time and lets the list say exactly why a posting moved.

Learning lowers a posting's rank and says why. It never hides a posting unless the user confirmed a hard filter. One
rejection is not a rule: a learning is proposed when the user gives a reason or the same pattern repeats.

Accepting or declining a learning, answering a gap question and taking back "Not a fit" rank every job again:
what the user taught changes the order of every list, and ranking is free.

## Stack

- Next.js, built with standalone output. Read `node_modules/next/dist/docs/` before writing Next code.
- Postgres with pgvector: relational data, vectors and full-text search in one database.
- A worker process from the same image for scheduled and long-running work.
- Local embedding model. Anthropic has no embeddings API and an OpenAI-compatible server may not serve one, so
  provider embeddings would break for some users, and switching provider would force a full re-embed. The Linux
  runtime is about 45 MB; the model weights download into a volume, not the image.
- Oxc for lint and format: oxlint with its built-in Next, React, TypeScript, jsx-a11y and import rules, and oxfmt
  with its Tailwind class sorting. `site/` has its own of each.
- Docker Compose, local only. Services: `db`, `app`, `worker` and `renderer`.

## Layout

```
app/            routes and route handlers, no logic
components/     UI, including the one renderer per skill result
lib/
  db/           client, schema, migrations
  settings/     typed read and write of everything the user configures
  ai/           provider, model tiers, budget, contact-detail placeholders
  knowledge/    facts: collections, ingest, chunk, embed, retrieve; the profile map and routing through it
  web/          safe fetching of pages we did not choose, the browser renderer, robots.txt, HTML to text
  github/       reading a user's repositories, and the token that opens private ones
  jobs/         sources, postings, searches, matches
  applications/ documents, claim checks, ATS results, stages
  learning/     feedback, learnings, questions, stale marking
  threads/      threads and messages
  tools/        one file per tool, plus the registry
  skills/       one file per skill, plus the registry
  worker/       scheduler and task runner
test/           mirrors lib/
evals/          one file per skill, run against the real provider with `pnpm eval`
design/         mockups
site/           the public homepage, a separate Next.js project
```

A page drawn on the server cannot call into a client component's file, so what such a page needs from one, such
as `jobPath` and `dayOf`, lives in a plain file beside it (`components/results/job-path.ts`). A day a job row
shows is written in UTC, so the page drawn on the server and in the browser agree.

## Data

| Table            | Holds                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `settings`       | One row per key: provider, API keys, models, budget, time zone, how long jobs stay listed, push address, contact details,   |
|                  | the user's links, each with its kind (LinkedIn, GitHub or website) and whether it goes on the resume,                       |
|                  | GitHub access, its renewal and whose it is, a sign-in in progress, and the getting-started steps skipped and already raised |
| `documents`      | Each thing the user gave us: its collection, origin, content hash, time added, whether its entries were read                |
| `chunks`         | Facts: collection, text, embedding, full-text vector, the version they replace, and their entry                             |
| `entries`        | The user's background in their resume's order: kind, title, organisation, place, dates, link,                               |
|                  | the document it was read from, hidden                                                                                       |
| `map_names`      | The user's changes to the profile map: a node's name, its spellings, whether it is hidden                                   |
| `map_nodes`      | The profile map's nodes as last built: kind, name, cluster, spellings, gist, hidden                                         |
| `map_node_facts` | Which facts each node is about                                                                                              |
| `map_build`      | The hash of what the map was last built from, and when                                                                      |
| `searches`       | Named searches: criteria, schedule, resume template                                                                         |
| `boards`         | Company job boards, hosted or a company's own careers page: system, slug, name, last read                                   |
| `board_postings` | The jobs each board lists: title, place, link, and the description once a search fetched it                                 |
| `jobs`           | Postings, one shape for every source, with embedding, the date stated, rank and why it moved, review and stale marker, pin  |
| `matches`        | Which search found which posting                                                                                            |
| `applications`   | One per job: its documents, claim check and the lines left out to fit, ATS result, stage, stale marker                      |
| `questions`      | Gap questions: the requirement, how many matches ask it, the answer                                                         |
| `feedback`       | What it was about, the verdict, the reason, when                                                                            |
| `learnings`      | The proposal, its direction (avoid or prefer), the words that trigger it, its state, on or off                              |
| `threads`        | What the conversation is about: a job, a question, a learning, a report, or general; a chat's title, empty until named      |
| `messages`       | Each message in a thread, with what it carries: a skill result, a tool call, reasoning, a file                              |
| `tasks`          | Long-running work: kind, state, cost, the thread it reports into, or for one with none, what it made                        |
| `model_calls`    | Every model call: what it was for, the skill it ran in, tier, model, tokens, cost, the task it ran in                       |

Collections are a fixed, typed list. Every fact belongs to exactly one, and retrieval can filter by any set of them.

| Collection | Contents                                            |
| ---------- | --------------------------------------------------- |
| `profile`  | Who the user is: contact, preferences, eligibility  |
| `resume`   | Uploaded resumes and CVs                            |
| `github`   | Repositories, READMEs, commit history               |
| `other`    | Anything else the user adds, including chat answers |

API keys are write-only from the browser: settings pages show whether a key is set, never its value.

## Tools

A tool is one typed function with a name, a description, an input schema and an output schema. It does one thing and
knows nothing about the task it serves. Chat, skills, the worker and tests all call tools through the registry.
A tool is built in the step that first uses it, so the registry grows with the build order.

| Tool            | Does                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| `fetch_page`    | Fetch a URL and return its readable text, in the browser if needed                                              |
| `scrape`        | Extract structured fields from a page (job posting fields, JSON-LD)                                             |
| `web_search`    | Search the web through the provider                                                                             |
| `search_jobs`   | Query the job sources                                                                                           |
| `retrieve`      | Search the knowledge collections                                                                                |
| `ingest`        | Store a document and its facts in one collection                                                                |
| `read_github`   | Read a user's repositories, private too with a token, and READMEs                                               |
| `save_jobs`     | Store postings, skipping ones already seen                                                                      |
| `connect_board` | Find a company's jobs from any address of it and read them at once                                              |
| `make_pdf`      | Render a document to PDF from one of the built-in templates                                                     |
| `notify`        | Send a push notification through ntfy                                                                           |
| `save_settings` | Save the budget, job age limit, notification address, skipped steps or a change to the user's links from a chat |
| `edit_entry`    | Change, hide or show an entry of the user's resume, or move one of its facts to another entry, from a chat      |

## Skills

A skill is a named workflow with typed input and output that calls tools, domain modules and the model. It holds the
prompts and the steps for one user-facing job.

| Skill                 | Does                                                                           |
| --------------------- | ------------------------------------------------------------------------------ |
| `import_document`     | Turn an upload or a chat answer into facts in the right collection             |
| `import_github`       | Turn the user's repositories into facts in `github`                            |
| `connect_github`      | Start a sign-in to GitHub: a code the user enters on GitHub's own site         |
| `propose_search`      | Suggest positions to search for, as a list the user edits and confirms         |
| `find_jobs`           | Plan a search, run the sources, store new postings                             |
| `read_posting`        | Turn a pasted link or pasted text into a structured posting                    |
| `pick_jobs`           | Rank postings against the facts and approved learnings, cheaply                |
| `review_job`          | Check one posting requirement by requirement, with the evidence for each       |
| `build_resume`        | Cut a one-page resume for one job from the user's resume and facts             |
| `build_cv`            | Write a full CV from the user's resume and facts                               |
| `write_cover_letter`  | Write a cover letter for one job                                               |
| `check_claims`        | Trace every line of a written document to a fact; every writing skill runs it  |
| `ats_check`           | Score a document against a posting the way an ATS would, after the claim check |
| `track_application`   | Record where an application stands: applied, interview, offer or rejected      |
| `interview_prep`      | Likely questions for one job, each with the evidence to answer it              |
| `ask_gaps`            | Collect the open requirements most matches share into questions                |
| `learn_from_feedback` | Turn feedback into a proposed learning and a test case                         |
| `reevaluate`          | Find what is stale and refresh it within the budget                            |

## Onboarding

Getting started happens in the conversation, in the user's own words, with no form. A new chat opens on
the agent asking for a model. That greeting is worked out from what is stored (`greeting()` in
`lib/threads/setup.ts`) and never stored itself, so a chat holds only what was said in it, and the first
message makes the chat and gives it an address of its own. The user pastes an API key, or writes the address and model name of a model on
their computer. No model can read that message, since none is connected, so Provenfit reads it by rule
(`lib/ai/connect.ts`): the shape of a key says which provider it is for. The choice is tried with one real call
and saved when it is answered. The message is stored with the key shortened, so the key is in the settings and
nowhere in the conversation, and is never part of what a model is sent. The browser's time zone arrives with
the message, so it is never asked for.
The key is shown shortened from the moment the message is sent, as it will be stored.
A model on the user's computer serves one model, which stands in for all three tiers.

A gateway is someone else's server that passes requests on to a provider under its own model names. The user
sends its address with their key. Provenfit asks the gateway for its model list (`lib/ai/gateway.ts`); one
that serves Claude is spoken to in Anthropic's format, with its newest Opus, Sonnet and Haiku as the three
tiers, and its models are priced as the models behind their names. Any other gateway is spoken to in OpenAI's
format with the model the user names. Everything Provenfit sends a model then passes through the gateway.

From there the agent asks for the rest one step at a time, as part of ordinary replies: the user's background (a
resume, their own words or a GitHub username), a first search, the daily budget, and notifications. Which steps
are open is worked out from what is stored (`lib/threads/setup.ts`) and told to the model with the facts, so a
step done on a page is not asked for, and a step the user turns down is recorded and not raised again. Each open step is brought up in one reply, recorded once that reply is written, and then left alone unless the user returns to it. Every
step can be changed later on the Profile, Searches and Settings pages.

A document sent alone is answered by its card, except a new user's first resume, which is answered to take them on
to the next step.
GitHub is read without a sign-in for public repositories. For private ones the user signs in to GitHub from
the conversation or the Settings page, with no token to make or paste. Provenfit shows a code; the user enters
it on GitHub's own site and picks the repositories Provenfit may read (`lib/github/app.ts`). This is GitHub's
device flow for a GitHub App. It needs no client secret, so the app's public client id ships with the code and
every user signs in with their own account. The app asks to read contents and metadata and nothing else, and
reaches only the repositories the user picked, wherever they live: their own account, an organisation, or
someone else's repository they work on.

The page showing the code asks the server on a timer whether it has been entered. What GitHub needs to finish
the sign-in is kept in the settings, so nothing waits in the background and a restart loses nothing. Access
from a sign-in lasts eight hours and is renewed when it is next needed, with a token GitHub gives for that.
Settings shows the account, links to where the repositories are chosen, and disconnects it.

GitHub not answering for a moment does not end the sign-in: the card asks again.
The card asks again a little later than GitHub named, so a slow clock never makes it ask too soon. Signed in with
nothing picked yet, the user is on GitHub choosing, so it keeps asking whether they have. In the conversation the
answer that finishes the sign-in also reads the repositories at once, with no second click. A short message that
only asks to connect GitHub, however it is put, starts the sign-in as the button does, with no model asked;
anything longer, or asking to disconnect, goes to the agent.
A user who would sooner make a token can still paste a GitHub personal access token into the conversation.
Like the model key it is read by rule (`lib/github/token.ts`), checked with GitHub, saved in settings, and
stored in the conversation shortened, so it never reaches a model. With either, `import_github` for the user's
own account reads their private repositories too.

## Docker

- `output: "standalone"`, so the final stage copies the traced server, not `node_modules`.
- No `.next/cache` in the final stage.
- The embedding runtime is copied in by hand with the native library for the platform of the image only. Next does
  not trace it, and the package ships libraries for five platforms.
- The worker is the same image started with `ROLE=worker`. It runs the schedule and publishes no port, so there
  is no second build and no TypeScript to ship.
- Compose needs no `.env`: every value has a default, and user settings come from the database.
- Target: under 400 MB for the app image. Measured in CI on every build. It is 308 MB with the embedding runtime.

- `/api/health` answers whether the server is up and can reach its database. Docker's health check and CI call it.
- A page that reads the database calls `connection()`, so nothing is rendered when the image is built, where there
  is no database to read.

## Success

Two numbers, shown in the Today panel:

- **Kept rate:** of the jobs Provenfit reviewed, the share the user did not reject. A job in two searches counts once.
- **Response rate:** of the applications the user sent, the share that reached an interview.

Tracked without being shown: claim-check pass rate, share of requirements proven, cost per reviewed match, and
corrected mistakes that came back, which must stay at zero.

## Build order

1. Scaffold: Next.js app, lint, typecheck, tests, CI, Dockerfile, Compose, image size check.
2. `db` and `settings`: the full schema above, migrations, typed settings.
3. `ai`: provider built from settings, budget, placeholders.
4. `knowledge`: collections, ingest, retrieve.
5. `tools`, then `jobs`.
6. The shell and threads: rail, conversation, Today panel, onboarding.
7. Skills, each with its result component and an eval: import, find, pick, review, then the writers and checks.
8. `learning`: feedback, questions, learnings, the Memory page, `reevaluate`.
9. Worker, the daily search and notifications.
10. Applications by stage and `interview_prep`.

Each step lands with its tests before the next begins.

## Later

Not part of the build order. Each is added to the tables above when its turn comes.

- A browser extension that sends the posting on screen to `read_posting`. The endpoint it calls ships in step 7.
- Skills: `gap_report` (requirements missed most often across reviewed jobs), `answer_questions` (application form
  answers), `research_company`.
- A sample profile in onboarding, export and import of all data, other languages.
- A published image, and the tool registry exposed over MCP.
