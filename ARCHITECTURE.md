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
3. Dependencies point one way: `app` → `threads` and `worker` → `skills` → `tools` → domain modules → `db`,
   `settings`, `ai`. Nothing imports upward. Only domain modules, `settings` and `ai`'s cost records touch the
   database. The health route asks `lib/db` only whether the database answers, which belongs to no domain, and
   `test/layers.test.ts` holds the rest above the domain modules to no query of their own.
4. The user never edits a file. Every input is collected in onboarding or settings and stored in the database.
5. Types and the schema are written before the logic that uses them.
6. Every result card has one typed shape and one component that renders it. Chat and pages both use that component.
7. Nothing is learned without the user's approval, and everything learned can be switched off, edited or deleted.
8. A file under `lib/` the browser loads too, such as `lib/ai/connect.ts` or `lib/skills/results.ts`, holds only
   rules about text and shapes, and imports nothing that reaches the server or the database, so the components
   that use it never pull server code into the browser.

## Domain

| Term        | Meaning                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| Fact        | One statement about the user, with its source and collection                                                |
| Entry       | One part of the user's background as a resume shows it: the summary, a skill group, a role, a project       |
|             | or a qualification, with its header and the facts listed under it                                           |
| Node        | A thing facts are about: a skill, tool, project, role, certification or personal detail, with its spellings |
| Search      | A named target such as "Frontend engineer", with its own criteria and schedule; a user has several          |
| Posting     | One job from one source                                                                                     |
| Match       | That a search found a posting. The posting is ranked cheaply and reviewed once, whichever searches found it |
| Requirement | One thing a posting asks for. It is proven (a fact supports it), open (no evidence yet) or missing          |
| Application | What the user makes for a chosen job, one per job: resume, CV, cover letter, claim check, ATS result, stage |
| Stage       | Reviewed, written, applied, interview, offer or rejected                                                    |
| Question    | A gap question: an open requirement the reviews of many jobs share, asked of the user                       |
| Feedback    | The user's verdict on a job, with a reason; one verdict on a job holds everywhere                           |
| Learning    | A rule proposed from feedback, which moves the rank of the postings that mention its words                  |
| Thread      | A conversation with the agent: a general chat, a morning report or one job's chat                           |
| Task        | One run of a reply, an import or a skill, with its steps; its cost is the sum of its model calls            |
| Budget      | The daily cap on unattended spending                                                                        |

## Behaviour

- **Unattended, every day:** each search the user has not paused finds postings, ranks them all, and reviews the
  top few until the budget is reached. Finding and ranking cost nothing, so they run with no budget set and after
  it runs out; only the reviews stop. A search with no boards holds only jobs the user added and gives the run
  nothing to do, and a run the user asks for includes the searches they paused. A run that found or reviewed
  something then writes its report into a chat of its own, titled "Morning report, 14 Nov" with the day where
  the user is, and a run that found new postings sends a push notification that opens it if the user set one up.
  A run with nothing new makes no chat.
  The run starts once seven o'clock has passed where the user is, so its report is fresh when they look. A run
  that fails is recorded and not tried again until the next day, so a broken provider is not asked over and over.
  Whether a run is due is read from the tasks, and the run's task is never linked to its report chat, so
  deleting the chat never starts a second run that day.
- **The worker's schedule:** it starts once migrations and the profile map's build are done, makes its first
  check half a minute later, and then checks once a minute. The daily search runs once a day, the company
  boards are read every six hours, and the feed jobs that matter are checked once a day, after which old jobs
  are trimmed. A board is
  due when it was never read, read over a day ago with jobs on it, or a week ago when it was empty or failed, so
  every six hours keeps a quarter of the boards with jobs moving. A round stops starting boards after twenty
  minutes, so the first read of twelve thousand boards is spread over a few rounds, and it is not awaited, so it
  never holds the daily search back; nor is the page check, whose last run is read from the tasks like the daily
  search's, so a restart does not run it again that day. Each kind of work runs one at a time, and a failure is
  logged and waits for its next turn, so one bad run never stops the schedule.
- **Push notifications:** a notification opens a page of Provenfit at its address on this machine, the only place
  it listens. ntfy takes the title as a header, which must be plain ASCII, so a title with an accent or a dash is
  sent encoded for ntfy to decode, and a company named Zoë keeps its name. Saving a notification address sends one
  test notification at once, so the user sees on their phone that the address works. The address is an ntfy
  topic, which anyone who knows it can read.
- **On the user's say:** writing a resume, CV or cover letter, the ATS check, and interview prep. In a reply,
  each waits for Go with its estimated cost first; a button that names one is the go itself. A reply that
  reaches one that would spend stops after that round, with the step stored as waiting, so it holds no task
  and a restart loses nothing. Every paid step one round asks for is held together, once for each input, listed
  in the order the model asked, and the reply ends with that round. Its estimate is the median of the skill's
  last five runs, or the skill's usual size before it has run, priced at the models each tier uses now, and is
  stored with the step, so its card shows the same figure after a reload; a model with no known price still
  holds the step, as "Cost not known". Go runs the step itself with the input it was held with, so no round is
  paid to ask the model again, and lets the agent finish the turn; Cancel runs nothing. A step the user's next words ask for again with the
  same input runs without waiting again, since they have seen its cost. A held step is known again however its
  input's keys are ordered, since input read back from storage has its keys sorted. One that would come back from
  storage, such as a resume already written, never waits. One that cannot run yet, such as an ATS check
  before a resume is written, is known by the skill's `ready` before any estimate, and waits behind the
  step that makes it ready, on the same card: Go writes the resume, with its claim check, then runs the
  check on it; Cancel runs neither; and if the first fails, the second does not run. Its job button holds
  them the same way, since together they cost more than the button named.
- **Replies:** a reply and an import each run as a task in the app, not inside the request that asked for it.
  A task may report into no chat, as adding several jobs from the Jobs page does: it keeps what it made in
  `tasks.result` at once, so a page opened in the middle shows it, and says so as a `result` event, and its card
  reads the last such task, with its cost, on load.
  The conversation follows the task as events: the reply as it is written, the tool or skill running, and each
  card as it is stored. Leaving the page does not stop the task, and opening it again picks the task back up.
  The conversation is keyed by its chat, so a task, its steps and a failure never carry into another chat.
  Stop ends it and keeps what was written and stored so far; a skill it cut off is kept as a failed step that
  reads "Stopped". Continue goes on from there as from here does, which runs that skill again with what it
  already stored coming back from storage, since a "carry on" message cost twice as much, read pages again and
  once wrote a resume for a different job. A step the user said Go to that Stop cuts off keeps its Go and reads
  "Stopped" on its card, and so does every step held behind it on the same Go, such as the ATS check after its
  resume, and Continue runs it again without asking for Go a second time, since the user has seen
  its cost; until then it stayed "Needs you" with no buttons.
  A task that fails says why under the message it was answering and offers to try again from there or whole,
  and a page opened after the failure says the same until something more is said. One task runs per thread at a time, a rule the database holds, since checking for a running task and
  then starting one let two sends that arrived together both pass; tasks in several chats run at once. Each step
  says what it is working on, such as the page being read or the titles searched for, and the conversation
  shows every step of the turn as it happens, with how long each took. The running task keeps that list in
  memory, so a page opened in the middle of a turn shows the same steps and times.
  A tool call is kept with the conversation, so the user can open it and see what was asked and what came back,
  but cut to two thousand characters, since a fetched page can be twenty thousand. A skill's card keeps its input
  cut the same way, since one input can be a whole document, and a skill that fails is kept with its reason, so
  the next turn knows what failed and why. A card an older version
  stored that no longer fits its shape is left off, and its message still shows. The conversation's window is
  counted back from the user's last message, so work a stopped turn left after it never pushes that message out.
  A task the database calls running that this process does not hold was cut off by a restart, so it is closed
  as failed when its chat is opened, and the chat is free again; the list of chats only reads and closes
  nothing. A task is claimed before anything is stored, and the work then stores what it answers, such as the
  user's message, or gives the claim back, so of two requests that arrive together the one that finds the chat
  busy stores nothing. A chat made for a request whose task could not start is deleted, so a chat exists only
  once something is said in it. A task whose end cannot be saved still leaves memory, or its chat stays busy. In
  development Next can load
  a module once per route, so the running tasks, like the seeding of the board lists, are kept once per process.
- **Record lines:** the conversation the model is given marks past work with a line in square brackets, such as
  `[ran find_jobs: ...]`. A model sometimes writes that mark in place of calling the tool, so a reply that is
  only a record line is never shown, not even while it is written, and is left out of the history, where it
  would read as work done and the model would tell the user it was. The model is asked once more, told what
  went wrong; if it does the same again, the turn fails and says so.
- **Following a task:** the conversation follows a task at `/api/tasks/<id>` as server-sent events, sent with
  `Cache-Control: no-transform` so a proxy in front of the app does not hold them back until the task ends.
- **Naming a chat:** while a chat has no name, each turn also asks the fast tier to name it in a few words from
  the user's last three messages. It runs beside the turn's task, so the turn never waits on it, and it is
  recorded with no task. A name the user chose is never replaced, and a failure is tried again next turn.
  The last three messages are used, not the first, so a chat that opened with "hi" is named once it says
  something, and the model may answer that there is nothing to name yet. Users paste postings and pages into a
  chat, so what they said goes in fenced off, to be read and never obeyed.
- **Taking a turn again:** the user can edit a message they sent, or ask for the last answer again. Editing
  removes that message and everything said after it, and the new words are answered in its place. Asking
  again removes only the answer. What a skill stored on the way, such as facts or a written resume, is kept,
  and so is the card of what was read from a document the message carried. A turn that failed can also be taken again
  from here: only what the agent said goes, and every tool and skill it ran stays and is shown to the model
  with what it was given and what it found, so nothing that finished is read or paid for twice. A turn a
  button started that failed or was stopped asked no model, and is taken again the same way: its skill runs
  again with what it was given.
  The morning report stays when an answer is taken again: the daily search put it there, not in answer to
  anything.
  A failed turn taken again from here first finishes a Go the failure cut off, so the user is not asked for it twice.
- **Long chats, a page at a time:** a chat opens on its last twenty turns, and Load earlier messages adds the
  twenty before them. A page starts at one of the user's messages, so a turn is never split. Its cursor is a
  message's time, kept as Postgres writes it, and its id, with an index on the three, since `ctid` changes when a
  row is rewritten. A page leaves out a tool row's output, which is read when the row is opened: a fetched page
  is most of a row's size, and the row's label is built from its input, which stays. The spend under each answer
  counts only the turns of the pages shown. A save refreshes only the newest page. The earlier pages the user
  loaded stay while the newest one starts where it did; a turn that moves its start drops them, since keeping
  them would leave a gap or show messages an edit removed. The model's history reads the newest messages whole,
  as before. Measured in #90 on `test/fixtures/long-chat.sql`, 2,000 messages, on a production build: the whole
  chat took 1.5 s on the server, sent 7.4 MB (414 KB compressed) and painted its last message after 2.2 s; its
  first page takes 79 ms, sends 289 KB (29 KB compressed) and paints in 0.2 s, against budgets of 300 ms and
  500 KB. `test/threads.test.ts` holds that page under 150,000 characters.
- **Jobs, a shelf at a time:** every job found is on the Jobs page, once, whichever searches found it. Each
  sits on one shelf, worked out when it is read (`shelfOf` in `lib/jobs/list.ts`): Not a fit when the user said
  so; listed when pinned or with an application at any stage but rejected; Closed when its board, feed or own page closed it;
  Can't apply when the rules say the user cannot apply to it from where they work and they have not moved it back;
  Older when it was first seen longer ago than the age limit in Settings, 21 days unless changed; listed
  otherwise. Today's cards and the daily run's reviews take only listed jobs that are open. A job first seen since
  the user last opened the Jobs page is marked New. The page reads that time as it is drawn and writes the time it
  was drawn once it is on screen, never while drawing, so the mark shows on that load and is gone on the next, and
  a job found while the page was drawn is New the next time. More and a change of filter keep the time the visit
  started with, so the marks stay right on every page of it. Before the first visit nothing is New, or every job
  would be. A time is only ever moved forward, so a slow load cannot bring old jobs back as New. A day a job row
  shows is written in UTC, so the page drawn on the server and in the browser agree.
  The list pages by keyset, with a date cursor kept as Postgres writes the time, since a JavaScript date drops
  its microseconds, and "More" leaves out a job already shown, since a rank can change between two loads. A job
  is never deleted, since old chats, its rank and its vector point at it: deleting a search keeps its jobs, with
  their reviews, applications and chats, and only the record that it found them goes. A job's old address, under
  a search, leads to the job's own page through a redirect in `next.config.ts`, so a link in a chat or a bookmark
  still works; the old route is gone, since two dynamic segments with different names cannot share a level.
- **One role, one row:** a role posted on a company board and on a feed is one row, with one review, application
  and chat. Two jobs are one role when their company, title and place are equal once spelling is set aside, and
  nine tenths of the shorter description's runs of five words are in the other. Company drops case, accents,
  punctuation and suffixes such as GmbH; title keeps its qualifiers, such as "(Kansas)" or "(Fleet)", and drops
  only gender marks and "remote"; place is the location's first part, without "remote" or "hybrid", with USA and
  United States as one, and a location that names no place matches only another that names none. Each job
  stores its role's key, `group_key` (company, title, place and a number for roles at one company, title and place
  whose text differs), not a pointer to another job, so no chain forms; a new job joins a group only by matching
  the text of the group's oldest job that is not trimmed, and never a group whose jobs are all trimmed, since an
  empty description would match nothing or anything. The oldest open job in a group owns it, or the oldest when all are closed, read
  in SQL by `isOwner` and never stored, so a role closes only when every source has closed it. Lists, ranks, New
  and the Older shelf are the owner's, a source filter finds a role any of its jobs came from, and the owner's row
  and page credit each other source with a link, "Also on Remotive". Every path that takes a job id reads and
  writes the owner's, through `ownerOf` in `lib/jobs/group.ts`; `/jobs/<id>` of another job in the group
  redirects to the owner's page, so a link in an older chat still lands on the row.
  Measured in #93 on 3,073 stored jobs: within one company, embedding likeness is 0.94 to 1 for nearly every pair,
  so it tells nothing apart. One title in another place, such as one role in forty countries, would merge 2,208
  of 2,215 pairs at the 0.95 `matches.ts` uses, and Senior and Staff at one place 118 of 139. Of 129 pairs labelled by
  reading, the rule merges 108 and none of the eleven that are different roles, whose overlap reaches 0.82; it
  misses eight copies at 0.87, since hiding a role costs more than showing one twice. It folds 84 rows into 68.
  Places a source writes differently, "Taipei, Taiwan" against "Taiwan", or a feed that drops the place, stay
  apart, since an empty place matching any would join one copy to each of a company's per-country posts.
- **Grouping later:** jobs are grouped as `savePostings` stores them, and at start for any job with no key yet,
  such as those stored before groups. Start does not wait for it, since a job with no key is its own row until it is
  grouped: measured in #93, the first grouping took 2.6 s for 3,073 jobs and 39 s for 49,168, and every start after
  that 2 ms and 22 ms. When a job joins a group, or the owner closes while another job is open, `settleGroupsOf` moves everything
  to the owner in one transaction: the best review (not stale, then newest), so none is paid for twice; the
  application with its stage history; the chat; the Not a fit verdict, one per role, keeping the later reason or
  the earlier when the later has none, with its learning; the pin; and which searches found it. Two jobs that
  both have an application are never grouped, so no written document or stage is merged away; when both have a
  chat, the owner's stays the job's chat and the other becomes a general chat with its title and messages. Moving
  again what is already moved changes nothing, so a role whose owner closes and reopens moves there and back.
  Ranking takes only owners on the listed shelf. A job that is not its role's owner holds nothing of the user's
  after the moves, so it is trimmed like any other once old, and the owner still credits it, since its row and
  link stay.
- **Trimming old jobs:** a job nobody will look at again is trimmed: it loses its description and its vector,
  which are most of its size, and keeps its row, so a source that lists it again finds it and it never comes back
  as New. It stays trimmed when it is listed again. A job is trimmed once it has sat under Older or Closed for 90
  days, counted from whichever came first, and has no application, no chat and no pin and is not Not a fit, since a
  rejected job's vector is what makes postings like it rank lower. The page check trims once a day after it reads
  the feeds' pages. Ranking and likeness skip a trimmed job, which keeps the rank it had. A review, a document or
  interview prep asked for a trimmed job says it was trimmed and asks no model, a chat about it is told so in
  place of the posting, and its page and its opened row say so beside a link to the posting. Measured in #94 on a copy
  of the user's database: a job takes 12.3 KB with its indexes, 4.1 KB of it the vector index and about 7 KB its
  posting and vector, so 50,000 jobs made a database of 723 MB. The user's install found 3,073 jobs in its first 17
  days, 66,000 a year at that rate and twice that on a machine that never sleeps, so without trimming a year
  passes 1 GB. With it, the jobs of the last four months stay whole and the rest keep about 1.5 KB each.
- **Ranking:** a job's base rank is its mean likeness to the user's three closest facts, so one strong role outweighs
  a thin likeness spread across many. A job much like one the user rejected ranks lower, and only a rejection at
  another company counts, since one company's postings share its boilerplate whatever the role. Measured on real
  postings, a likeness below 0.80 says nothing, since 99% of postings from different companies sit below it, and from
  0.95 a posting is a repost of the same job; at full strength a rejection halves the rank. When a learning and a
  rejection both move a job, the learning is the reason shown, since it is the user's own rule. A job whose rank and
  note are unchanged is not written, since rewriting its row rewrites the vector index too. "Not a fit", and taking
  it back, rank again only the jobs alike enough to it to move. Likeness is then weighed by how much of what a
  posting asks for the user has: of the skills and tools from `lib/jobs/technologies.ts` it names, the share that are
  nodes on the user's map, so a third of the rank rides on it. The list's practices, such as "stakeholders" or
  "mentoring", are left out on both sides, since they name no skill a posting can check and a sales posting that says
  "stakeholders" took the user's whole share. A user with no skill or tool node left, such as a nurse, whose field
  the list does not cover, keeps the rank of likeness alone, even when a fact of theirs mentions stakeholders. A
  posting that names none of the counted terms has a share of none; counting it as neutral instead lost on the
  held-out set below, from 55% to 47%. Measured by how often a fit job ranks above a not-fit one: the user's own 50
  marks rose from 72% to 77%, the 30 of them it was chosen on from 79% to 85%, and the 20 held out from choosing it,
  with three fits, stayed at 55%. Five made-up users went from 87% to 92% (a designer) and 68% to 93% (a senior
  engineer with a long CV), and stayed at 94% (a nurse, and the same nurse with a fact that mentions stakeholders)
  and 90% (a graduate with eight facts). Counting the nodes a posting names, without the share, ranked worse than
  likeness.
- **What ranking costs:** every job is ranked again after each learning and gap answer, so ranking every job is held
  to 10 seconds. Which skills a posting names is read by matchers built once per ranking from the map's spellings
  and the term list, never once per job, and a job's text is lowered and split into words once for all of them: a
  term of one word is looked up among those words, a longer one only after its first word is found, and a pattern
  is run only when the text holds the spelling. Measured in #94 on a copy of the user's database, 3,073 jobs and
  111 facts: building a matcher for every spelling of every job took 7 to 9 seconds of the 8.8-second median, and
  now the whole ranking takes 3.6; on a synthetic year of 50,000 jobs it took 209 seconds and now 30. Which jobs
  are named is the same for every job of both, and `test/namer.test.ts` holds it to the old rules.
  Only the listed shelf is ranked: a job Older, Closed or Not a fit keeps its last rank, since ranking a year of
  jobs to sort ones the user rarely opens took a minute. A job is ranked again as it comes back to the shelf: when
  it is pinned, moved back, given an application or a document, or the age limit is changed, and the daily run
  ranks every listed job first, so one a board reopened is ranked within a day. The Older, Closed and Not a fit
  shelves sort by that last rank, and a learning or answer since does not move them; their date sort is current.
  Stale reviews are run again only for listed jobs, so a frozen rank never spends money. On the same 50,000 jobs
  spread over a year, about 5,200 of them listed, ranking takes 6.5 seconds, and 7.5 when every rank changes; on
  today's 3,073, 2.9. The time follows how many jobs are listed, so an age limit three times the default would go over
  the budget; storing each job's likeness to the facts would then be the next step.
- **In the conversation first:** a job's work happens in its chat. Every button on a job that asks a model, Review,
  Resume, Cover letter, CV, ATS check and Interview prep, takes the user to that job's chat and runs there,
  wherever it was pressed: a row on the Jobs page, a job's page, or a card in another chat. It shows there as the
  user's message and the agent's card, with the step running in view, and a paid step's Go waits there. Pressed in
  the job's own chat, it runs where it is. A button that names a job and a skill runs that skill at once as a task,
  with no model asked what was meant. A button that asks no model stays where it is and saves at once: Not a fit,
  I applied, Pin, Move back and the stage menu; in the job's own chat, Not a fit and I applied are the user's next
  message there, so the agent can ask why. Add to links on a card that read a page or a resume also saves at once
  and sends no message. Any other button is the user's next message. A job on the Jobs page opens in place with what
  matches, what is written for it and its buttons, since that page is where the user sorts through jobs; a job
  anywhere else, the Today panel, Applications, a card in a chat or the morning report, opens its chat, since the
  user expects a job named outside that list to lead to its conversation. A job also has
  a page of its own, as another way in, never the only one. Under a reply the usual next steps are offered as one
  click. A next step that names the job of the card above it, such as "Write a resume for it" or "Rewrite the
  resume to cover what is absent", runs in that job's chat and takes the user there when this chat is not the
  job's own: one a button also offers runs as that button does, and the rest are said to the agent there.
- **One chat per job:** each job has a chat of its own, made the first time it is needed: by Discuss, by a button
  that asks a model, or by opening the job from the Today panel or Applications. It is named "Title at Company"
  and never renamed, since its header shows the job; deleted, it is made again when next needed. The chat is made
  and the step started before the browser moves there, so the press is never lost and the chat opens on the step
  running. A press while that chat is busy with earlier work starts nothing and opens the chat, where the
  running work is, since one task runs per chat and the work the user is waiting on is there. Every reply in it is told the job's id, rank, review, documents and stage, and the start of its posting
  fenced off as someone else's text (`jobNote`), beside the facts, so the instructions and tool list stay the same
  and cached.
- **Many things, a few at a time:** work over many items, such as a user's repositories, asks the model about
  a few items per call, a few calls at once. Each is saved as its call is answered and the step shown names
  the ones being read. A call that fails is tried again one item at a time, and an item that still fails is
  named on the card and read again next time.
  For repositories that size was measured on a real gateway: twelve in one call took 26 seconds but lost all
  twelve when it failed, and one to a call took four minutes for eighteen, since every call waits ten seconds or
  so before it is answered. More than a few calls at once and a shared provider starts refusing. A repository is
  stored even when it gives no facts, so one with nothing to say is not sent to the model again.
- **Thinking time:** a call to an Anthropic model says how hard it should think; other providers are sent no
  such setting. Chat replies and copying facts out of a
  document think little; a review thinks more. Thinking is time the user waits and tokens they pay for.
- **Waiting on a model:** every answer is read as a stream, even where only the whole of it is used, because
  gateways and proxies drop or never finish a connection that stays silent until the end. A call is given up on
  when the model has sent nothing for the call's time, not when a long answer is still arriving. A gateway that
  serves Claude is given four times as long, since it can queue a request behind others: the same small request
  was measured answered in 3 seconds and in 88. A call for a value is tried once more after a timeout, a busy
  provider or an answer that is not the value asked for, and every try is recorded. A reply is not simply tried
  again, since a tool it ran may have changed something: one turned down for too many requests is asked once
  more after twenty seconds, with what the turn already did answered from the first time. A request turned down
  for too many requests is known by its words as well as its status, since providers say so under other
  statuses as often as under the one that means it. A reply ends after six rounds, since one that needs more is
  going in circles.
- **Reading pages:** a page is downloaded first, which is quick and works for most. When the site refuses the
  download, or serves a shell with nothing to read, the page is loaded in the renderer and read from there. The
  renderer is Lightpanda, a headless browser engine, running as its own service and always on, so there is
  nothing to switch. A page that is gone, or a link to this machine, is never tried there. A site that puts a
  challenge in front of every visitor still cannot be read, and the user is asked to paste the posting. A
  LinkedIn profile is never fetched or loaded there, whether given or reached through a redirect, which is
  followed one hop at a time so each address is checked before it is asked for: LinkedIn shows a profile only
  to people signed in, and its public pages list other people, whose details would be read in as the user's. The renderer follows redirects on its own, so a page that leads it to a profile is refused
  and nothing it read is kept. The user attaches the PDF its "Save to PDF" makes instead. A GitHub account or
  repository is read through GitHub's API, not as a page.
  A page's text is cut at twenty thousand characters: enough for a long posting, and small enough that one page
  cannot fill a prompt. Structured data is often added by script, so a page that declares none as served is read
  in the renderer before `scrape` gives up on it.
- **The user's links:** each is read on request, by its kind, since each kind picks a reader: a website as a
  page, a GitHub account or repository through `import_github`, a LinkedIn profile from its PDF. An address is
  GitHub as `github.com/<user>` or `github.com/<owner>/<name>`, with or without `/tree/<branch>`, a trailing
  `.git` or a query, since GitHub's reader gives a repository's description, language, topics and README, reads
  a private one once GitHub is connected, and skips one that has not changed. Any row may be set to GitHub, and
  Read on one that is neither says why in plain words: an organisation's page is not read whole, and a gist is
  read as a website. Removing a
  link keeps the facts it gave, which the user removes one at a time like any fact. A read opens a chat named for the link, so no model names it,
  and a page or PDF is stored under the link's address, so its facts are listed there however it was reached.
  A page given by its address is read by Provenfit, never copied in by the model: copying costs a second pass
  through the model, and the facts would then be checked against the model's copy and not against the page. A
  document is cut at forty thousand characters, so one upload cannot fill the model's context. After it is read,
  its card offers as the user's own links the page's own address and the links in it that look like their
  profiles: a LinkedIn profile, a GitHub account but not a repository, which may be anyone's, or a site with no path on the email's domain or named for the
  user. That is a guess, so nothing is added until the user clicks. A page's profile links are read from its
  links' addresses too, since an icon or a word such as "GitHub" holds the address only in its `href`, and only
  the LinkedIn and GitHub ones go beside its text, as a PDF's links do, so a site's menu never reaches the model.
  A link is known by its core: lower case, without its scheme, `www.`, query, fragment or trailing slash. Two
  addresses with one core are one link, so a link is never kept twice and a profile with a tracking query is the
  profile. A stored row is changed or removed whatever its address looks like, so an odd one from an old list can
  still go. A list saved before links had kinds holds plain addresses, and each reads as a row on the resume; it
  is turned into rows when read, not by a migration, which would have to repeat the kind rules in SQL.
- **What is read from a page:** the text a person would read, with headings and list items marked and the
  site's furniture (menus, footers, cookie notices, pop-ups, side columns) left out; if that leaves almost
  nothing, the page is read whole. A page is decoded with the encoding it states. A PDF is recognised by how it
  starts and read as text, and a Google Docs or Drive share link is read from the address that serves its
  content. These follow what Firecrawl's open-source scraper does, written here from scratch.
- **Fetching safely:** every link from a job board or from what the user pastes is fetched through `publicFetch`,
  and none may reach this machine, its Docker network, the local network or a cloud metadata address. The
  notification address and a gateway's model list are fetched as they are, since the user named those services
  and either may run on their own network. The address is checked when the socket connects, on the address it
  connects to, so a name that resolves to a public address for a check and a private one a moment later cannot
  slip through. The renderer fetches a page and its scripts itself, so its own `--block-private-networks` and
  `--block-cidrs` flags keep it off the same addresses: the private ranges, which hold Docker's address pools and
  so the Compose networks, and 100.64.0.0/10. Its `--load-resources none` stops it fetching frames, images,
  stylesheets and workers; scripts, inline or linked, still run, as tried on Lightpanda 1.0.2. A download asks
  for HTML with a browser's style of user agent that still names Provenfit, since many career sites answer an
  unknown client with an empty shell, and one over 10 MB is not a page. A page still
  fetching after eight seconds in the renderer is read as it stands.
- **Reading HTML without stalling:** every pattern that reads HTML stops at the next "<" as well as at ">", so a
  page full of unclosed "<" is read once: a pattern that restarts at each one took 12 seconds on 160,000 of
  them. A `robots.txt` rule is matched piece by piece, not as a regular expression, for the same reason. The
  longest rule that covers a page decides, and a tie allows. A site's rules are kept for an hour, and a site with
  no `robots.txt`, or one that cannot be read, forbids nothing.
- **Finding a company's jobs:** the address is read for the hosted board the company uses, wherever the page
  writes it: a link, an embedded frame, or the script that draws the board. Failing that, the links most likely
  to be its careers page are followed, two at most, taken from the page or else from the site's sitemap.
  Failing that, a careers page that declares its jobs as `JobPosting` data, as careers pages do for search
  engines, becomes a board of its own, read again each day: up to forty job pages, four at a time, each stored
  once whatever tracking its link carries. No model is asked. A page Provenfit picks for itself is read only if
  the site's `robots.txt` allows it; an address the user gives is read because they asked.
  A careers site on another subdomain of the company's own name counts as its own. Two careers pages are
  followed because the first is nearly always the one, and a second covers a site whose "Careers" link is a page
  about working there with the list a link further on. A site whose first pages declare no job is not read
  further, since it declares none on the rest either.
- **A gateway's notice:** a gateway in trouble can answer with a notice of its own where the model's words
  should be, with a status that says all is well. It is known by its phrases, in each language it has been
  seen in, since its shape is that of any short answer. It is never stored as what the agent said: a reply that
  gets one fails and tells the user the provider had a temporary problem, and a call for a value tries once more,
  as for any answer that is not the value asked for.
- **Errors in plain words:** a reason Provenfit gives itself, such as a resume not written yet, is a `PlainError`
  in `lib/ai/plain.ts`, shown as it is and never blamed on the provider. That module imports nothing, so the
  lowest modules can raise one.
- **Other people's text:** a posting's text goes into a prompt inside a tag whose name is random each time,
  with a line telling the model that nothing inside is an instruction, so a posting cannot tell the model what
  to conclude.
- **Forms:** every form of fields has one Zod schema in `app/forms.ts`. The browser checks it before sending and
  shows what is wrong under each field; the server action checks the same schema again. The Add a job card and a
  chat's name are single boxes, checked only in their server actions.
  `app/forms.ts` holds only the rules and how a form is read, so the browser and the server can both import it.
  A form on a page is keyed by what is stored, so it starts again when that changes elsewhere, such as a budget
  agreed in the conversation. Profile's links are saved a row at a time, the moment each changes, so the contact
  form leaves them as they are. On the provider form a key left blank keeps the key already saved, since the
  browser is never sent it.
  After a failed try the first wrong field is focused, once for each new set of problems and not as each is
  cleared, and a field's message goes as soon as it changes. The browser's own validation bubbles are off, so
  there is one way a mistake shows. A saved search keeps its name, since the name is what the conversation calls
  it by.
- **Job intake:** the daily search, a search on demand, a pasted link and pasted text all store their postings
  through `savePostings` in `lib/jobs/save.ts`; a link or text the user adds is read first by `read_posting`.
  Such a link or text, in a chat or with the Add a job card on the Jobs page, is first looked for among
  the stored jobs: a link as given, without its tracking, and for a hosted board's posting by the key its board
  stores it under; text by its hash. A job found that way is pinned and shown with when and by what it was
  found, and nothing is read or spent. Pasted text that is nearly, not exactly, a stored posting is read for its
  header and then found by the rule of One role, one row, and shown the same way. A new one is stored pinned,
  filed under no search, and ranked at once. Every job the user adds, new or found, has `jobs.added_at` set to
  when they last added it, so adding it again moves it to the top of what they added; a job grouped with another
  takes the later of the two. Migration 0036-added-jobs set it for the jobs added before it: those stored from a
  paste and those an add task kept as its result, on the role's owner, so a role shows once in what was added.
  One link or one pasted posting on the Add card takes the user to a chat where it is read, as they watch, and the
  chat becomes the job's chat once the job is stored; the review then runs there. A link already stored, or pasted text
  already stored word for word, opens the job's chat at once, reading and spending nothing. A job the read finds
  already stored, by the rule of One role, one row, may already have a chat: that chat's messages and tasks move
  into the one the user is watching, which becomes the job's chat, so the user never has a second chat about one
  job, and an old link to the moved chat no longer opens. A job chat that is busy is left as it is. Each such add
  runs in its own chat, so two can run at once.
  The card also takes up to ten links, one per line, in `lib/worker/add-jobs.ts`; an eleventh is refused, and two
  lines that are one posting without their tracking are read once. Text where any line is not a link is a pasted
  posting. Before anything is read, the links already stored are found and shown, and the rest wait for Go with
  their estimate, as a paid step on the user's say does: per link, the median of the last five adds divided by
  the links each read, or the usual size before any, priced at the models each tier uses now, or "Cost not
  known". Cancel reads nothing, and links that are all stored need no Go. One task of the same kind runs the
  batch, and the user stays on the Jobs page to follow it, so one batch runs at a time: the stored links first, pinned and costing nothing, then the rest
  three at a time, each read and reviewed and kept in `tasks.result` as it finishes, so a page opened in the
  middle shows how far it got. A link that fails keeps its reason on the card and the others carry on. Stop
  ends the task as cancelled: what finished stays, a link cut off reads "Stopped.", and one never started reads
  "Not read". A batch's task reports into no chat; the card reads the last such task on load.
  Pasted text is kept as the description, up to twenty thousand characters as a page is, and the model returns
  only a few short header fields, so it cannot shorten or rewrite what the posting asks for. A page that states
  its posting as `JobPosting` data is read without a model, which cannot misread it.
  A posting is embedded from its title, company and tags followed by its description, cut at two thousand
  characters: the start says what the job is, and the rest is mostly benefits and boilerplate every posting from
  one company shares. A date a posting states that has not
  come yet is taken as the day it was first seen, so its age and the date sort never run ahead. A description
  shorter than three hundred characters is a teaser or a page shell, not the posting.
- **Where the user can apply:** every job is judged by rule, with no model, against where the user can work
  (`lib/jobs/eligibility.ts`): their country and city, whether they take remote work open to anywhere or to the
  regions they chose, such as Asia or APAC, onsite work at home, and onsite work abroad that sponsors a visa or
  helps with relocation. A job is Can apply when its location names their home, or is anywhere or one of their
  regions, or its text says it is globally remote, "remote, any location", open to candidates anywhere and the
  like, or it is onsite abroad and offers sponsorship or relocation without saying it does not. "Anywhere in the world"
  alone does not count, since a posting says it of its product's users as often as of the role: on the user's
  copy it opened a Europe-only role about tools technicians use from anywhere. A place named with "and", such as
  Bosnia and Herzegovina, is one place. It is Can't apply,
  with a reason such as "Remote, United States only" or "In Berlin, with no visa sponsorship", when its location
  names only other places, or its text limits it to a place the rules know, "must be located in the United
  States", "authorized to work in the US" and the like. A location is read however a board writes it: emoji,
  brackets, "100%", "Fully", "Remote" and "Hybrid" are set aside, so "Remote (Worldwide)" and "🌏 Worldwide" are
  anywhere, and plain "Remote" or "Hybrid" names no place. A remote posting's `applicantLocationRequirements`
  stand for its location in place of its office's address. Known places are every country name the runtime's
  `Intl.DisplayNames` gives, the usual regions, and US, UK, EU, EMEA, LATAM and the like written in capitals, so
  "us" in "join us" is not a place. A limit is read from its own words onward, so "APAC coverage" earlier in a
  sentence never answers it, and a limit to the user's home or a region they chose lets them apply. A time zone
  is never a limit: a window that holds the user's offset, read from their time zone, such as "UTC+5 to UTC+8"
  for Dhaka, lets them apply, and any other says nothing. Visa sponsorship offered is enough, whatever is said of
  relocation. It is Unclear when it names no place, when its limit names no place the rules know, and when a
  remote job's location names other places but its text says the team works from anywhere and nothing limits
  it: when a rule is unsure the job stays listed, since hiding a job the user could apply to costs more than
  showing one they cannot. Measured in #128 on 100 of the user's stored
  jobs labelled by hand, three they can apply to, three that do not say and 94 they cannot: the rules got 95
  right, hid one the user might apply to (a London role whose posting says nothing more), and showed four they
  cannot. Without the team-works-from-anywhere rule they got 97 right but hid two. A second 60 were then picked
  for naming worldwide, anywhere, APAC, Asia or Bangladesh in their location, or anywhere, sponsorship or
  relocation in their text, and labelled by reading: 32 Can apply, three Unclear and 25 Can't apply. The rules got
  49 right, hid none the user can apply to, and showed ten they cannot, most of them a remote job in one country
  whose text says the team works from anywhere; one Unclear they called Can apply. Over all 160: one wrongly
  hidden, fourteen wrongly shown. "Anywhere in Brazil" or "anywhere within the EU" is that place, not anywhere.
  A job is judged as it is stored, and every job again when the user changes where they can work, and the
  verdict and its reason are kept on the job. A Can't apply job sits on a shelf of its own, Can't apply, beside
  Older and Closed, and is never deleted; since only the listed shelf is ranked and reviewed, it is never ranked
  into Today, reviewed by the daily run or paid for. The user can move one back, which keeps it listed whatever
  later judging says. A role is judged by all its sources, and the most open answer wins: one source that can
  be applied to, or one the user moved back, keeps the role listed, since a feed and a company board often say
  where differently. Move back marks the role's owner, and grouping carries the mark to the owner as a pin is
  carried. An Unclear job stays listed, marked "Doesn't say where". Until the user says where they can
  work nothing is judged and every job stays listed. A trimmed job keeps the verdict it had, since its posting is
  gone.
- **Sources:** five remote job boards with public feeds (Remotive, Himalayas, Jobicy, Remote OK, Arbeitnow) and
  company job boards on Greenhouse, Lever and Ashby. The user can connect a company by giving any address of
  it: its website, its careers page or one of its postings.
  Every posting shows a link to the board it came from, as the boards ask, and a role on several shows each.
  A search sends where the user can work to every source that takes it: Himalayas their country, which it reads
  as jobs that take applicants from there, and Jobicy `geo=apac` when they take Asia or APAC and `geo=anywhere`
  when they take anywhere, both when they take both, merged, since Jobicy has no Bangladesh: for "react" on 1
  December `apac` returned 16 of the 50 jobs, the 34 it left out nearly all in the US or Europe, but it stops at a
  page of 50, and for "engineer" 46 of the 50 Anywhere jobs were not on it.
  The other feeds take no place, so the rules above judge what they return.
  A Greenhouse, Lever or Ashby board lists every job it has, so a read that succeeds and lists something
  closes the board's stored jobs it no longer lists, so one dropped while the board was failing still closes,
  and opens again those it lists once more; a failed or empty read closes nothing. A careers page's read stops at
  forty job pages, so a job missing from it has not closed: its job closes only when its own page says so, as any
  job does when `read_posting` reads that from its page. A job seen again is open again.
  Each source declares its `listing` in `lib/jobs/sources`, which says how its jobs close. Every feed is
  queried: Remotive by its one public list, which since late November holds only its fifteen newest jobs, with a
  paid API for the rest, so it once closed every Remotive job past those fifteen while its page still showed it,
  and migration 0033 opened those again for their pages to decide, leaving closed only one grouped with another
  source's job, whose owner a reopening would change without moving its review. One reopened under Older is never
  asked about, since only the jobs that matter are, so it stays open there until it is trimmed; that leaves it on
  Older instead of Closed, both shelves the user rarely opens, and asking for every old page would ask a site for
  hundreds of pages nobody will read;
  Remote OK and Jobicy by tag, Himalayas by title, and Arbeitnow by its three newest pages of a feed that runs past thirty, so a job missing from a read may only be
  older, or belong to a search that is paused, changed or deleted, or to days the machine was off. So a queried
  feed's job closes only when its page is gone: a source that names `pageOf` has the pages of its jobs that
  matter, listed, pinned or with an application, asked for once a day, two at a time per site, where
  `robots.txt` allows, and a job whose page answers 404 or 410 itself, before any redirect, is closed. Any other
  answer, a redirect, a refusal, a page without its posting data or no answer, leaves it open, since a challenge
  page, a new layout or a bad moment look the same. Measured on five stored jobs of each feed and older closed
  ones: no feed says a job closed in its `JobPosting` data, whose `validThrough` is a date the board sets weeks
  ahead. A closed Arbeitnow job answers 410, so its stored address is asked, and so does a gone Remotive job, 404
  or 410, while an open one answers 200 with its posting data. A closed Remote OK job answers 200
  at its stored address, with its data gone and a line saying so, but 404 at `remoteok.com/remote-jobs/<id>`,
  which redirects while the job is open, so that address is asked. Jobicy and Himalayas put a Cloudflare
  challenge in front of every page, a browser's user agent too, so their jobs are not asked for, and no feed's
  page goes to the renderer. The company boards' source closes nothing itself, since its boards close their jobs.
  The company boards known from the start are committed files, `data/boards/<system>.csv`, one per system, so
  they ship with the app and each change shows as a diff; the ones the database lacks are added once per process.
  A board the user connected before it was listed is stored with its slug as its name, and takes the list's name.
  A board the user connected is read before the listed ones, and a board that cannot be read keeps no listings,
  since nothing vouches that they are still open. A company board's description is fetched only once a search
  keeps the job, one request each, so a broad title is held to the newest postings, and it is asked for twice,
  since a board under load usually answers the second time.
  Each feed is asked no harder than it asks: Arbeitnow three pages, Remotive once whatever the search,
  since it returns the same list, and keyword boards a few queries at once, since Jobicy refuses at ten. Remote
  OK matches one tag, so each word is tried in turn and only matching titles are kept. A title matches when every
  word of a searched title, seniority aside, is in it in any order, so "Software Engineer, Frontend" matches
  "Frontend Engineer". A time a board gives with no zone is read as UTC, so a posting has the same date on every
  machine. A board that fails is reported beside what the others found, so one board down never empties a search.
- **The honesty line:** the writer may reword, reorder and emphasise facts. A line the claim check cannot trace to a
  fact is removed, and the document's card lists it with the reason.
  So is every other line the writer wrote that is not drawn: a line past an entry's limit, a project past the
  number shown, a line under education, a skill no cited fact states or none of the resume's groups holds, and a
  line under an entry the resume lacks. The writer may give an entry by its label or by the name the prompt
  printed for it, a name only when no other entry shares it: from 30 Nov the real model named entries, and every role and project line went with no word.
  The claim check is a second model call, not the one that wrote the line. A skill group's label claims nothing,
  but each skill in it must be stated by a fact it cites. A written resume's groups are the resume's own: a
  group the writer names that the resume lacks is not drawn, and each of its skills joins the resume's group
  holding the most skills of its category in `lib/jobs/technologies.ts`, or is left out when none holds one.
  A label copied from the resume's own groups is left out when a skill line is checked for names its facts do
  not state, since a label such as "Data and APIs" names words no skill in it claims; a label the writer names,
  for a user with no groups of their own, is checked like the rest of the line, unless every word of it is one
  of the kinds of skill `lib/jobs/technologies.ts` sorts its terms into, such as "Frontend" or "Data and
  Tools", which say nothing about the user, and it holds no number.
  Only a user with no groups of their own has the writer name them. A line may name the job's company, and its title as the
  job applied for ("applying for the Senior Engineer role", "your Senior Engineer position", "bring this to
  the Senior Engineer role"), without a fact behind them; each is matched as a whole word, and a title in a
  sentence that says the user held it ("I held the Senior Engineer role", "worked as") is checked. The checker is told the
  job, and every line, one it says claims nothing too, is still checked for any other name or number, so "As a
  Senior Engineer at heart" is removed. The ATS check suggests adding a missing term only when a fact states it, since otherwise
  adding it would be a lie. A fact states it in the posting's own words or under another spelling of the same
  node on the profile map, so a fact about Postgres backs "PostgreSQL"; whether the document already holds the
  term is still matched only in the posting's words, since a tracking system does not know the spellings are
  one thing. A term counts only as a whole spelling of a node, so React does not back "React Native". On 177
  terms from 15 of the user's postings, labelled by hand, the map's spellings raised the share of supported
  terms found from 85% to 89% and kept 96% of those it named right. Interview prep puts its points through the same claim check, each with the question it answers, and a
  point that is true but answers something else is unsupported: translating an interface into Spanish says nothing
  of speaking it. A question left with no points is kept, to show the user where they have nothing proven to say.
  A term is matched the way an applicant tracking system matches it: by whole words, in any case, plural or not,
  and never by meaning.
- **A resume is cut from the user's own:** an uploaded resume is read into entries, its summary, skill groups,
  roles, projects and education in its order, each fact filed under the entry it was listed under, with one more
  fact per role giving its title, company, place and dates, so a review can prove years of experience, and each
  skill group read as one fact. GitHub adds a
  project per repository, joined to the resume's project that links to it. That is the base, and the newest
  uploaded resume replaces it. A repository's project is placed after the resume's last project, or after its
  last summary, skill group or role when it lists none. Which of the two was read first makes no difference:
  entries were once numbered in the order they were stored, and a resume read after the repositories opened
  every written resume with Projects.
  Migration 0031-repository-places moved the repositories stored before this. Each store of entries places them again under a
  database lock taken before any entry is touched, so stores run one at a time: two that each renumber every
  entry, such as a GitHub import and a resume upload, could otherwise deadlock. Each job's resume shows every role and qualification, the two or three projects
  whose facts the posting brings back first, and the skills and summary, with the writer choosing and wording
  the lines; titles, employers, places and dates are copied from the entries and never written by a model. A resume is
  never thinner than the user's own, however little a job matches: every role keeps as many lines as the
  uploaded resume gives it, up to its limit, at least two projects show, every skill group and the summary are
  there, and where the writer wrote less the entry's own facts fill in as they were read. They are added
  before the claim check, which judges them like any line, so a fact it finds under the wrong entry is listed
  as removed and never printed. It is tailored only where the job matches,
  so a weak match never makes a weak resume. Its sections follow the uploaded resume's own
  order, read from the resume's entries and not the repositories', and a section the resume lacks goes where the
  usual order puts it: summary, skills, experience, projects, education. Before
  the claim check asks a model, a line under a role or project may rest only on that entry's own facts; the model
  is then told where each line sits, and a line about work done elsewhere is unsupported, which catches a fact
  filed under the wrong entry when it was read. The entry's title, employer, place and dates are printed from
  the resume, so a line need not state them; the checker once removed every line under a role whose facts did not
  repeat its title and dates. A cover letter is prose, so the rule by entry does not apply to
  it, but its facts are still labelled with their entry, so it knows a project from a role. A resume
  is fitted to one page by leaving lines out in a fixed order, the last project while more than two show, then
  the last line of the longest entry, never a role's only line, then the summary's last line, and says what was
  left out; a CV is not fitted. One still over a page when nothing more may go is saved as it is, and its card
  says how many pages it runs to. Older facts a new resume says again are offered for retiring, never retired
  without the user's press.
  On a tie for the longest entry, a project goes before a role and a later entry before an earlier one, so the
  user can predict what goes.
- **Stages:** writing any document moves a reviewed application on to written, and never moves a later stage
  back. Interview prep is kept on the job's application, and a job with none is given one at the interview
  stage, since someone preparing has applied even if they wrote their documents elsewhere.
- **Stage history:** each stage an application reaches is kept in `stage_changes` with when, so a rejection after
  an interview still shows the interview. The database records it, with a trigger on `applications`, since a
  stage is set from several places, a document, a button, a skill and interview prep, and a writer added later
  could forget to. Setting the stage it already has records nothing. Applications stored before the history are
  given only what their stage proves, with no date, since when they got there is not known: one at interview has
  passed applied, one at offer has passed interview and applied, and one rejected or at any other stage has only
  that stage, since a rejection does not say how far it got.
- **The PDF:** the layout follows Jake's Resume by Jake Gutierrez (github.com/jakegut/resume), itself after
  sb2nov/resume, used under CC BY 4.0. It is drawn here from scratch, and the PDF's creator field credits it. It
  is set in Times, which every PDF reader has built in, so nothing is shipped and an applicant tracking system
  reads the text as written. Words are never hyphenated, since "back-end" split at the line's end reads as a
  typo; each link is written out, since a tracking system reads text and not where a word links to; and a
  heading is never left at the foot of a page without what it heads.
- **Written PDFs:** a link made before a job had one application also names a search, which is ignored so the link
  still opens. Links to them are made from the address the browser used, so they work however the app is reached.
  A downloaded document is named for its job, `Resume - Software Engineer at Vaero.pdf`, or `Resume - Software
  Engineer.pdf` when the posting names no company, `Resume - Vaero.pdf` when it names no title and `Resume.pdf` when it
  names neither, so the user can tell their files apart; the characters Windows, macOS or Linux refuse in a name, and
  the controls that reverse text direction, are left out. A name is held to 255 bytes, the most Linux takes, by
  shortening the title a whole character at a time, so it always ends with the company and never splits an emoji,
  which made the address unencodable. A browser that cannot take the name as written is sent it in plain ASCII
  beside it.
- **Grounding:** what a model writes is checked against what it was given, without a model, in `lib/ai/grounding.ts`.
  A fact taken from a document or a repository is saved only if every number and name in it appears in that
  source, and so is each field of an entry's header; the rest are shown to the user as left out. A posting's
  title and company are copied from the posting or left empty. A requirement that names what the posting does not is not reviewed. A written line that passed
  the claim check is still removed when it states a number or name its cited facts do not.
  A requirement is proven only by a fact that was offered for it; a verdict citing anything else is turned back
  to open. A review reads at most eight of a posting's requirements, the most decisive first, from the first
  twelve thousand characters of its description, since a longer list mostly repeats them. Facts are shown to a model under short labels, which it copies more exactly than a
  database id, and a fact offered for several requirements or lines is listed once.
- **What grounding compares:** a number is compared as an amount, so "10k" is "10,000", and a name loosely, so
  "Node.js" is "NodeJS"; what is reported is absent, not merely written differently. A month's name is never a
  claim, so "Sept" for "September" passes. A date rewritten with a month name is checked by its year. A sentence's first word counts as a name only when
  it is an unusual word, and a placeholder such as `[EMAIL]` is not a claim.
- **The profile map:** the facts are grouped into nodes with no model, since a fast-tier build found barely more
  of the nodes a person would draw (66.7% against 63.5%) and took about ten minutes through a gateway: each
  term of `lib/jobs/technologies.ts`
  a fact names, each role and project entry holding the facts that belong to it, so a repository and a project
  on the resume are nodes too, and each personal detail fixed patterns find. A term that is also a common word,
  such as Go, names its node only as the list writes it, with its capital, and not as a sentence's first word;
  so do its other spellings made only of letters, such as "golang". The map is built again when what it is built
  from has changed since the last build, checked whenever jobs are ranked and when the app starts; everything
  else reads what was stored. A build that fails keeps the last map.
  Its terms are written by hand from common job-posting vocabulary, not from any user's facts, so the map finds
  the same nodes for everyone, and a change to the list counts as a change to what every map is built from. The
  title spellings in `lib/jobs/titles.ts` are kept out of it, or "dev" would name a node in chat. A node no fact
  names is left off the map, and the user's changes to it are kept, so it comes back with them. A node's gist is
  one of its own facts, copied as written, the one that names the most nodes and the shortest on a tie, so a gist
  never says what no fact says.
  Memory checks it too when it opens, so facts written outside the app, such as seeded ones, reach the map; a
  map that is current costs one query.
- **Building the map:** builds run one at a time under a database lock, each from one snapshot taken once the lock
  is held, and the hash stored is that snapshot's, so a fact that commits during a build is mapped by the next.
  A hash is used, not times or a flag, since a transaction that commits during a build carries an older time
  than the build, and a writer can forget a flag. A node's key is its kind and name, never a document's id,
  which changes when a document is read again and would lose the user's changes; so a repository named react
  and the React tool are two nodes. Whether a spelling is a common word belongs to the spelling, so one merged
  into another node keeps its rule.
  A spelling ending in "js" is matched as written, since the looser match drops a trailing "js" and would let
  "three" name Three.js. A repository's node keeps the key `project:owner/name`, so the user's renames and hides of it still apply. A
  repository, role or personal detail holds its facts by where they came from, so its own spellings link nothing
  more. A node's proof counts a job's latest review even when it is stale, so proof does not vanish when a new
  fact marks the review stale.
  Memory reads the nodes, their connections, proof and cards in one read-only transaction at repeatable read, since
  a build that commits between two separate reads left a node with no card, and the page failed to draw.
- **Finding the facts for a text:** `retrieve` merges a search by meaning with a search by words, forty candidates
  each, so an exact term like "GraphQL" is found even when the wording around it differs. The search by words
  matches any of the words, since a question rarely shares every word with the fact that answers it. A fact's
  score is the sum of 1 / (60 + rank) over the searches that found it. `route` fills a set number of facts: the
  facts of the map's nodes the text names first, one named by more of them before the rest, then the search's
  own. Without the search's facts the model made more claims it could not support, and neighbouring nodes added
  characters and proved nothing more. The limits are 6 facts for a chat turn, 4 per requirement and 40 for a
  writer: fewer left out facts an answer needed, and twice as many cost a quarter more input. The `retrieve`
  tool the model calls searches without the map, since only the facts put in front of the model were measured
  through it. Given a node's name or spelling, it recalls that node instead: the node's facts, closest to the
  question first, so the agent can open a skill or project it was not sent. This is an input of `retrieve`, not
  a tool of its own, since the tool list is held at its ceiling; a name no visible node has is searched as usual. A repository named something that says nothing about it, such as
  "app" or "portfolio", is named by a text only as a common word is. The search reads the first 2,000 characters
  and the map the whole text, and a map that cannot be read leaves the search's facts standing alone, so a reply
  is never left without facts. A lookup that fails does not stop a reply, since the model can ask for facts
  itself.
- **Recording what retrieval found and used:** every lookup of facts for a chat turn or a requirement is kept in
  `retrievals`: its text, cut to 1,000 characters, the facts sent and sixteen more it found, so the rank of a
  fact that just missed is known, and which of them were used. A writer's or interview prep's lookup is not
  kept, since its text is a whole posting whose words say nothing about which fact a line needed, so nothing
  learns from it. Used is what a review cites as evidence, and in a chat, where a reply cites nothing, the facts of a node the agent recalled after the facts it was sent, kept apart as
  `later`. A plain search the agent runs is not counted, since it says only what was looked at, not used.
  Only the newest 2,000 are kept, about 2.5 MB, and a lookup that cannot be recorded still sends its facts.
  A chat's retrievals go with the chat, and a turn taken again or edited away takes its own with it, since its
  text is the user's words and would keep proposing learnings after the user removed them.
  Opening a node on Memory is not recorded: its text would be
  the node's own name, which routing already matches, so nothing could be learned from it.
- **Embedding:** each text is embedded in a call of its own, since the quantized model's output for a text shifts
  with whatever else is in its batch, and with the document or query prefix nomic was trained with. Embedding takes
  seconds, so it runs before a transaction opens. The model is loaded once per process, and a failed download is not
  remembered, or every later call would fail too. Loading it holds the process's event loop, 3 seconds on two idle
  cores and 9 with a browser beside it, and every request waits that long, so the app and the worker start loading
  it once the profile map is built, not awaited, and never inside a user's first request. A load that fails is
  logged and never stops the process starting; the next use tries again. On two cores this made the first reply's
  task take 1.8 seconds instead of 5.1, and the longest wait for any other request 0.6 seconds instead of 3.4. It
  costs the model's memory from the start, about 180 MB, which the first use took anyway. `/api/health` says
  whether the model is loading, ready or failed, so CI starts its checks once it is ready; its status still says
  only whether the database answers, which is all Docker's healthcheck reads.
- **Why nomic, and no reranker:** measured in #99 on the user's hand labels and four made-up profiles (a nurse, a
  designer, a principal engineer with 329 facts, a graduate with 18). A change is taken only if it helps or holds on
  every profile. EmbeddingGemma and mxbai-embed-large each won on some profiles and lost on others by a fact or two,
  took twice as long per job and ranked jobs differently (Spearman 0.73 and 0.71 against nomic), so a switch would
  reorder every list for no steady gain. Four rerankers over the fused list (mxbai-rerank-base at q8 and fp32,
  MiniLM-L6, bge-reranker-base) each lowered the needed facts sent on at least one profile, so none runs; their
  scores also gave no cutoff that told "nothing matches" from "a few facts are enough". The fused list is hard to
  beat because the facts a turn needs usually share its words. A second round tried Qwen3-Embedding-0.6B,
  EmbeddingGemma 2, the MTEB leaders a CPU can run (harrier-oss-v1 270m and 0.6b, Octen-Embedding-0.6B),
  arctic-embed-m-v2.0 and gte-modernbert-base, screened on the GPU and decided on the CPU at q8. Qwen3,
  EmbeddingGemma 2 and Harrier 0.6b led nomic on the GPU by about a point, and the rest were already behind there. On
  the CPU, which users run, each of the three lost on at least one profile: Qwen3 11 points on the nurse's chat,
  EmbeddingGemma 2 the requirements of four profiles, Harrier 5.4 on the nurse's requirements. Harrier 0.6b was then
  dropped as well: it is about four times nomic's size, so it would make every user's embedding about four times
  slower for a gain within noise. Jina's v5 nano is licensed for non-commercial use only and Jasper needs code of its
  own to run, so neither was measured.
- **Reading a resume's structure:** a PDF's links are kept beside its text, since a resume that prints "GitHub"
  holds the address only in the link. A file with pages but no text, such as a scan, is refused, and so is one
  over 10 MB; a server action takes up to 11 MB to reach that check, since a resume is often over Next's 1 MB
  default. One fact restates another when at least 0.7 of the shorter one's words, small words left out, are
  in the longer: measured on a user's resume and site, restatements scored 0.75 to 1 and different facts at most
  0.67, which embeddings could not tell apart. Each fact is stamped as it is written, not with the transaction's
  time, so the lines under an entry keep the document's order, and a fact filed again with its words unchanged
  keeps its id, so what cites it still does.
- **Spending once:** a document already read, a repository that has not changed, a review whose facts have not
  changed and a document already written are returned from what is stored, not run again, unless the user asks
  for a new one. In a conversation the model is told a skill's outcome in a few fields, not its whole result;
  the facts closest to the user's message are put in front of it; an earlier message is carried into later turns
  cut to 1,200 characters, since keeping them whole cost 2.6 times as much over ten turns; a tool call repeated within a turn with the same input, as the model wrote it, is answered from the
  first; and the instructions and tool
  list are marked for the provider's prompt cache, except through a gateway, which was measured to charge for
  writing the cache and never read it back. The tool list itself is kept short, since without a cache it is
  read again on every round. The conversation runs on the middle tier. A turn has no plan tool: one cost 15% to
  31% of a turn and named steps the model never took.
  The tool list holds only what no skill already does: `ingest` and `save_jobs` are for skills, which check
  their input first; `scrape` and `search_jobs` are what `read_posting` and `find_jobs` do; and a written
  document's card already links its PDF.
- **The tool list as the model sees it:** a tool's input is shown without its validating patterns and the
  schema's own address, since an id's pattern is two hundred characters the model does not need to write one.
  What the model sends back is still checked against the full shape.
- **The prompt's ceiling:** what is sent before the conversation itself, the instructions and the descriptions of
  the tools and skills, is held under a size in `test/prompt-size.test.ts`. A new tool or a longer description
  fits under it or takes something else out.
- **Cost:** every model call that does the user's work goes through `generate` or `converse` in
  `lib/ai/generate.ts`, which record it with its cost; only the one-word call that tries a provider is not
  recorded. Only unattended work is held to the budget. The budget is checked before each review, not in the
  middle of one, so a review that starts is always finished.
- **Counting what a call cost:** a provider says what a round used only when the round ends, so a round cut short
  is counted at four characters a token, and stopping a reply does not make it look free. A model with no known
  price, such as one on the user's machine, counts as nothing.
- **Privacy:** name, email, phone, address and links are replaced with placeholders inside `lib/ai` before every
  model call, and put back in every answer as it comes back, so what is stored and shown holds the real details.
  A link is found however it is written, with or without its scheme
  and `www.`, and never inside a longer word or address, so `you.dev` stays in `jobs@you.dev`.
  Before a document is sent to a model, the email and phone in it are found by rule and saved as the user's
  contact details, so that call already hides them. Its links are hidden for that call alone and not saved, since
  a page names other people's links too.
- **Hiding contact details:** the email is replaced before any link, since a link on the same domain, such as
  `you.dev` beside `me@you.dev`, would otherwise be replaced inside it and the email never found whole. A name is
  replaced only in full, so a first name alone stays. A place read from a document is not saved when it is a
  placeholder or the email or phone, since a model may return the hidden email there and it would print twice. A reply read as it is written holds back text after an
  unclosed `[`, since a placeholder such as `[NAME]` can arrive in two pieces.

## The learning loop

1. **A job doesn't fit.** The verdict and reason are stored as feedback. With a reason, `learn_from_feedback`
   proposes a learning, such as "Avoid on-call roles"; with none, similar postings rank lower and the list says
   why, since one rejection is not a rule. A learning with no words to find it by could never act, so none is
   proposed. Saying "Not a fit" twice keeps one record, with the later reason, or the earlier one when the later
   gives none. Taking it back leaves a learning made from it, which the user approved or declined on its own.
2. **Something is wrong.** A corrected fact keeps its old version as history. A fact corrected or removed marks
   stale every review and written document that cites it. A wrong node on the profile map is hidden, renamed,
   re-spelled or merged on Memory, and the change outlasts every rebuild. A rename changes only the name shown,
   so routing is unchanged. A merge is undone by taking the merged name off the target's spellings, and the
   node comes back without its old rename or hide. A hidden node is not drawn or routed to, but its facts are
   still facts; to keep a fact from every model the user removes the fact. A name another node uses is refused,
   and so is an edit to a node no longer on the map, so a card stored before a merge cannot write to it.
   A fact cited as proof that does not prove its requirement is marked Not proof beside it, wherever the review
   is shown. It leaves that requirement's evidence, and a requirement left with none is open, saying the user
   said so, so it can come back as a gap question. The correction is kept in `retrieval_cases` as a case for the
   retrieval measure: the requirement's words and the fact that must not prove them, joined by the fact a yes to
   that question saves. The cases hold the user's facts, so they stay in their database, on their machine, and
   the measure reads them from a copy into the git-ignored `.retrieval/`. A retrieval learning that offers the
   fact for words the requirement mentions is switched off, since it offered a wrong proof. The review is read and
   written with its job's row locked, in one transaction with the case, since two facts marked at once each
   wrote back a review that still held the other. The review's cards in the chats are corrected the same way,
   found by an index on a card's job so a press reads only that role's cards, so a reload shows the correction
   and its button does not come back, and a fact marked not proof for a requirement is not offered for those
   words again, in this job's next review or any other job's.
3. **New input.** Saving a fact marks stale only the reviews that leave something open, since new facts can only
   help a review by proving what was open.
4. **Questions.** The open requirements the reviews of most jobs share become questions, shown five at a time
   and through `ask_gaps`. Each is asked as a question about the user, worked out from the requirement's wording
   by rule with no model (`lib/learning/gaps.ts`): "Project experience using AWS" is asked as "Have you used AWS
   in a project?". A yes becomes a fact with the user as its source, in the same words: "Has used AWS in a
   project". "Minimum 3 years of Ruby on Rails", "At least" and "Min." read as years, and a range such as
   "2-3 years" as one, so it asks "Do you have 3 years of experience with Ruby on Rails?". One that starts with an
   action, such as "Assume leadership of new projects", asks "Can you assume leadership of new projects?", from a
   fixed list of verbs that are rarely nouns. A word that is often a noun too, such as test, design, lead, support
   or use, is read as a verb only when an object follows it, "Lead a team" or "Review pull requests", and not when
   a noun ending or "of" does, so "Test automation", "Lead generation" and "Review of code" are asked about as
   things. "Use of Kubernetes" asks "Have you used Kubernetes?", "Work authorization in the US" "Are you authorized
   to work in the US?", "Own transportation" "Do you have your own transportation?", and "Design systems
   experience" asks about design systems. A language or a country keeps its capital, so "English proficiency" asks
   "Do you have English proficiency?". A quality, one that starts with a word such as Good, Strong or Excellent or
   ends in "skills", is asked as the user having it, "Do you have good spoken and written English communication
   skills?", and saved as "Has good spoken and written English communication skills". What no rule names is asked about by its kind: one that starts with a tool's name or
   an acronym, "Have you worked with Ruby on Rails?", and any other, in lower case, "Do you have experience with
   time management and meeting project deadlines?", so no question puts a verb after "worked with". A tool's
   name counts only when it is one word or holds a second capital, since "Responsive design" on the term list
   is a phrase, not a name. A term is asked once: while "Ruby on Rails" is unanswered, "Minimum 3 years of Ruby on
   Rails" waits, however the plain one is worded, since "Ruby on Rails experience" and "Experience with Ruby on
   Rails" are one term, and it is asked after a yes and never after a no, since years of a thing the user has not
   done are not worth asking. The question's row shows what was saved, with Undo, which deletes the fact and asks the question
   again. A no saves nothing. An instruction to applicants, such as "Submit a cover letter", is never asked. One
   that asks for a link, such as "Provide GitHub profile", asks the user to add that kind of link on Profile,
   once for the kind and only while they have none; No stops asking for it.
   Migration 0021-question-facts copied these rules into SQL to reword the facts saved before them, so a change to
   the rules rewords nothing already stored. Migration 0034-gap-facts did the same for the facts that read as
   nonsense under the old fallback, "Has worked with Assume leadership…" or "Has worked with Minimum 3 years…":
   verbs, years after "Minimum" or "At least", "Based in" and proficiency are reworded, keeping the old fact as
   history. It rewords a verb only from the list of verbs that are rarely nouns, with an object after it, so a fact
   that already reads as English, "Has worked with Test automation", stays, and none is made to claim more than
   the user said yes to: "Has worked with Design systems" never becomes "Can design systems". The new fact keeps
   the old one's vector, since a migration runs no model and the words it is found by, the term itself, are the
   same; only "Has worked with" becomes "Can" or "Has". A noun phrase saved as "Has worked with Algorithms and data structures" stays, since it reads as
   English and SQL cannot hold the term list that tells a tool's name from a phrase. The questions are rebuilt from the reviews as they stand, with no
   model, and one already answered, yes or no, stays answered, so it is never asked twice. A question counts the
   jobs whose review leaves it open, each once however many searches found it, since a review is stored once per
   job.
   A question at least two jobs leave open whose requirement names a spelling from `lib/jobs/technologies.ts`
   that no node on the map has, hidden ones included, is drawn on Memory as a gap node: amber, named for that
   term, in the term's cluster, so the thinnest part of the profile sits beside the skills it is close to. A
   term named only inside a longer one, such as React in "React Native", does not count, and a requirement that
   names two missing terms is drawn under each. The node opens the same question with Yes and No; a yes saves
   the fact, which names the term, so the next build of the map has a node for it, and a no answers the
   question, so the node goes and does not come back. A question drawn as a node leaves the list beside the map,
   and the rest, those that name no term, name one the user has, or are asked by one job, stay in it. Two is the
   smallest number that keeps one posting's wording off the map, which is what the threshold is for. The user's
   data could not set it higher: on 29 November their database held 2,615 jobs, one of them reviewed, with six
   of its eight requirements open, and six questions, each asked by one job and all answered. Questions are
   grouped by the requirement's own words, which a review copies from its posting, so two postings rarely share
   one, and a higher number would draw nothing for most users.
5. **Refresh.** `reevaluate` ranks every job again and, only when the user asks, runs up to five stale reviews
   again, because a review costs money.
6. **Use.** Any change to which facts reach a model is a learning like any other: proposed, then accepted or
   declined, and once accepted switched off, edited or deleted on Memory. A retrieval learning carries a few
   words and one fact: "Offer 'Ran the ECS and RDS estate' when a message mentions 'cloud infrastructure'". It is
   proposed with no model from what retrievals recorded, requirements and chat turns, whose texts are short
   enough for their words to mean something. A phrase is a content word or two side by side,
   with filler and posting boilerplate such as "experience" and "years" left out. A fact is proposed for a
   phrase when it was used for that phrase in two different jobs or chats, and in at least half of those that
   name the phrase, and at least once was not sent for it, since a learning for a fact that is always sent would
   change nothing. A phrase is left out when it holds a spelling of a node or of the term list, which the map
   already routes, or when more than one fact in twenty mentions it, at least three, since a word most of the
   user's facts share, such as "nurse" for a nurse, says nothing about which fact a text needs. A fact gets one learning, with its three best phrases, a longer phrase winning
   over the words inside it, and a fact with a learning in any state, declined ones too, is not proposed again.
   The database holds that rule, with a unique index on a retrieval learning's fact, since proposals that run at
   once, as when three links are added together, each found the fact unproposed and proposed it.
   Deleting one deletes the use it was learned from too, the fact taken out of every retrieval that used it, so
   deleted means gone: it is proposed again only if new turns use the fact the same way.
   Proposals and spelling suggestions are worked out once a task ends, and after the daily run, not awaited
   and one at a time, so no turn waits on them: on 2,000 retrievals of 40 facts each over 300 facts, reading
   them once and checking only the phrase and fact pairs that could qualify takes about 110 ms, and took 2.4 s
   as first written, inside the turn. An accepted,
   enabled learning whose words a text mentions puts its fact right after the facts of the map's nodes the text
   names, before the search's own, in at most half of the facts sent. Put before the map's facts, or with the
   looser rules above, learnings pushed out facts later turns needed: on the measure below, the senior
   profile's held-out requirements fell from 50% to 47.6% and the nurse's chats from 60% to 57.8%. A fact corrected or removed since
   stops being offered, since only facts in use are read.
   A phrase that requirements keep proving with one node's facts is offered as that node's spelling instead,
   since then the map routes it and no learning is needed: one or two content words, not a spelling of any node
   or of the term list, proved in three different jobs and in at least half of those that name it, each time
   only by facts that one node holds, the
   smallest such node when several do. A longer phrase wins over the words inside it, and neither it nor its
   words are proposed as a retrieval learning. The node's panel on Memory shows it with how many jobs it was
   proved in: Add makes it a spelling the user gave, which they can remove like any other, and Dismiss keeps it
   from being offered again. The panel also lists the retrieval learnings whose facts are the node's, with the
   same answers as on the list. These are what #86's node panel promised.
   A chat message about the user that finds nothing becomes a gap question with no model: a sentence in which
   the user states something about themself ("I've used", "I know", "I worked with", "my experience with" and
   the like) and names a term of `lib/jobs/technologies.ts` that no node on the map has, hidden ones included,
   and no fact in use mentions. "I've used Terraform for years" with nothing about Terraform asks "Have you
   worked with Terraform?" beside the questions reviews leave open, and through `ask_gaps`, saying the user
   mentioned it in a chat. A sentence that only mentions them counts for nothing, so "What is Terraform? I am
   curious." and "Write my cover letter around my Terraform work" ask nothing, and neither does a posting that
   says "my team" or "join me" in the employer's voice. A message holding a link asks nothing, since the link is
   what it is about, and nothing is read from the first line that reads like a posting on: a heading, a bullet,
   "Requirements", "Responsibilities", "We are" and the like. `asked_in_chats` holds the chats that mentioned
   it, apart from the jobs that ask, so rebuilding the questions from the reviews keeps them, a turn taken again
   counts once, and a chat deleted stops counting. Only jobs draw a gap node on Memory. The reply itself is
   unchanged.
   Measured in #100 by `pnpm eval:retrieval` on the four made-up profiles, on the CPU at q8 with no model:
   each profile's first 60% of conversations and postings is replayed as use, with the labelled facts that were
   sent counted as cited and, in chat, the agent recalling each node that holds a needed fact it was not sent;
   every proposal and suggestion is then accepted, and the other 40% it never saw is graded on the needed facts
   that reach the model. The split is not by time, since the fixtures carry none: conversations and postings are
   numbered in the order they were written, and the first 60% of each by number are learned from. A held-out
   turn is about other nodes when no skill, tool, project or certification its needed facts belong to was needed
   while learning. Needed facts sent, held out, before and after:

   | Profile  | Learnings, spellings | Chat        | Requirement | Writer      |
   | -------- | -------------------- | ----------- | ----------- | ----------- |
   | designer | 1, 0                 | 29.3 → 29.3 | 57.8 → 57.8 | 90.5 → 90.5 |
   | junior   | 0, 1                 | 65.6 → 65.6 | 92.9 → 92.9 | 100 → 100   |
   | nurse    | 2, 0                 | 62.2 → 62.2 | 80 → 80     | 88.9 → 96.3 |
   | senior   | 7, 0                 | 36.2 → 36.2 | 50 → 50     | 55.3 → 55.3 |

   On turns about other nodes nothing moved, on every profile: a learning acts only on the words it was learned
   from, so it cannot reach a new subject, and it took nothing from one either. The one gain, the nurse's
   writer, is on postings about the nodes it learned from. On the turns it learned from, the senior profile's
   requirements fell from 53.3% to 51.4%, since a learning offered for a phrase can take the place of a fact
   another requirement with that phrase needed. Whether boosting favours facts already favoured is read
   against the tenth of each profile's facts cited most while learning, which took 41% to 68% of the citations:
   all 16 of the senior's boost moves went to those facts, none of the nurse's 3, and the designer and junior had
   none. So for the senior a learning mostly pushes forward facts that were already used most, which is the
   risk to watch as real use builds up. A run ties facts by id, which is random per load, so a figure can move
   by one fact between runs. The user's own use is graded only once there is enough of it: on 30 November their
   database held 21 messages, one review and one application.
   No cutoff is learned. A cutoff on a score would need a score that tells a needed fact from the rest, and #99
   found none, in the search's fused score or in any reranker it measured, so no reranker runs. A cutoff on the
   count was not asked for and would have nothing measured behind it.

A learning acts through words: it carries a few terms, and a posting that mentions one ranks lower or higher.
That needs no model at ranking time and lets the list say exactly why a posting moved. A learning never hides a
posting.

Accepting or declining a learning and answering a gap question rank every job again: what the user taught
changes the order of every list, and ranking is free.

## Stack

- Next.js. Read `node_modules/next/dist/docs/` before writing Next code.
- Postgres with pgvector: relational data, vectors and full-text search in one database.
- A worker process that runs the schedule. Replies and imports run as tasks in the app.
- Local embedding model. Anthropic has no embeddings API and an OpenAI-compatible server may not serve one, so
  provider embeddings would break for some users, and switching provider would force a full re-embed. The Linux
  runtime is about 45 MB; the model weights download into a volume, not the image.
- Oxc for lint and format: oxlint with its built-in Next, React, TypeScript, jsx-a11y and import rules, and oxfmt
  with its Tailwind class sorting. `site/` has its own of each.
- Docker Compose, local only. Services: `db`, `app`, `worker` and `renderer`.
- No comments in code. The reason for anything that is not obvious is written here or in DESIGN.md. Three checks
  hold it, all allowing directives and leaving out the vendored `components/ui/` and `components/assistant-ui/`:
  the oxlint rule `provenfit/no-comments` from `lint/no-comments.mjs`, which sees only JavaScript comments, and
  which `.oxlintrc.json` turns off for `components/ui/` and does not run on `components/assistant-ui/`, a folder
  it ignores entirely; `test/no-comments.test.ts`, which skips both folders and reads every tracked source file, CSS, `.sql` files, Dockerfile and Compose and
  workflow YAML too, and the `--` and `/* */` comments inside a template that starts with a SQL keyword, outside
  `lib/db/migrations/`, whose SQL already ran on the user's database and never changes; and a CI step of its own
  that runs both.

## Layout

```
app/            routes and route handlers, no logic
components/     UI, including the one renderer per skill result
hooks/          React hooks shared by components
lib/
  db/           client and migrations, which are the schema
  settings/     typed read and write of everything the user configures
  ai/           provider, model tiers, budget, contact-detail placeholders
  knowledge/    facts: collections, ingest, chunk, embed, retrieve; the profile map and routing through it
  web/          safe fetching of pages we did not choose, the browser renderer, robots.txt, HTML to text
  github/       reading a user's repositories, and the sign-in or token that opens private ones
  jobs/         sources, postings, searches, matches
  applications/ documents, claim checks, ATS results, stages
  learning/     feedback, learnings, questions, stale marking
  threads/      threads and messages
  tools/        the tools, plus the registry
  skills/       the skills, the claim check they share, plus the registry
  worker/       scheduler and task runner
data/           the company boards known from the start
test/           unit and database tests, one file per subject
evals/          the skills that call a model, measured with `pnpm eval`
e2e/            the browser tests and the pictures they save
lint/           the oxlint plugin that keeps comments out of code
docs/           how work is run
site/           the public homepage, a separate Next.js project
```

A page drawn on the server cannot call into a client component's file, so what such a page needs from one, such
as `jobPath` and `dayOf`, lives in a plain file beside it (`components/results/job-path.ts`).

## Data

| Table                  | Holds                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `settings`             | One row per key: provider, API keys, models, budget, time zone, how long jobs stay listed, push address, contact details,   |
|                        | the user's links, each with its kind (LinkedIn, GitHub or website) and whether it goes on the resume,                       |
|                        | GitHub access, its renewal and whose it is, a sign-in in progress, and the getting-started steps skipped and already raised |
|                        | and when the Jobs page was last opened, and where the user can work                                                         |
| `documents`            | Each thing the user gave us: its collection, origin, content hash, time added, whether its entries were read                |
| `chunks`               | Facts: collection, text, embedding, full-text vector, the version they replace, and their entry                             |
| `entries`              | The user's background in their resume's order: kind, title, organisation, place, dates, link,                               |
|                        | the document it was read from, hidden                                                                                       |
| `map_names`            | The user's changes to the profile map: a node's name, its spellings, whether it is hidden                                   |
| `map_nodes`            | The profile map's nodes as last built: kind, name, cluster, spellings, gist, hidden                                         |
| `map_node_facts`       | Which facts each node is about                                                                                              |
| `spelling_suggestions` | A phrase offered as a node's spelling, how many jobs proved it, and whether it was added or dismissed                       |
| `map_build`            | The hash of what the map was last built from, and when                                                                      |
| `searches`             | Named searches: criteria, and whether the daily run takes it                                                                |
| `boards`               | Company job boards, hosted or a company's own careers page: system, slug, name, last read                                   |
| `board_postings`       | The jobs each board lists: title, place, link, and the description once a search fetched it                                 |
| `jobs`                 | Postings, one shape for every source, with embedding, the date stated, rank and why it moved, review and stale marker, pin, |
|                        | the key of the role it is one source of, whether the user can apply and why not, and whether they moved it back;            |
|                        | a trimmed job has no description and no embedding                                                                           |
| `matches`              | Which search found which posting                                                                                            |
| `applications`         | One per job: its documents, claim check and the lines left out to fit, ATS result, interview prep, stage, stale marker      |
| `stage_changes`        | Each stage an application reached, and when: a row per change, so each keeps its own date                                   |
| `questions`            | Gap questions: the requirement, how many jobs ask it and which chats named it, the answer                                   |
| `feedback`             | What it was about, the verdict, the reason, when                                                                            |
| `learnings`            | The proposal, for a job's rank or for retrieval, its direction (avoid or prefer), the words that trigger it, the facts a    |
|                        | retrieval learning offers and how many jobs or chats support it, its state, on or off                                       |
| `threads`              | What the conversation is about: a job, a report, or general; a chat's title, empty until named                              |
| `messages`             | Each message in a thread, with what it carries: a skill result, a tool call, reasoning, a file                              |
| `tasks`                | Long-running work: kind, state, the thread it reports into, or for one with none, what it made                              |
| `model_calls`          | Every model call: what it was for, the skill it ran in, tier, model, tokens, cost, the task it ran in                       |
| `retrievals`           | Each lookup of facts: where, its text, the facts found and how many were sent, which were used, its job or chat             |
| `retrieval_cases`      | A proof the user corrected: the requirement's words, the fact that does not prove them, the one that does once answered     |

Collections are a fixed, typed list, checked by the database too, so adding one needs a migration. Every fact
belongs to exactly one, and retrieval can filter by any set of them.

| Collection | Contents                                            |
| ---------- | --------------------------------------------------- |
| `profile`  | What the user wants and where they can work         |
| `resume`   | Uploaded resumes and CVs                            |
| `github`   | Repositories and their READMEs                      |
| `other`    | Anything else the user adds, including chat answers |

API keys are write-only from the browser: settings pages show whether a key is set, never its value.

Migrations apply in order, and one that has shipped is never edited: a change is a new migration. The app and the
worker start together, so migrations run under a database lock and neither applies one twice. The vector columns
are 768 wide, the size of the local embedding model, nomic-embed-text-v1.5, so a model of another size needs a
migration.

Postgres refuses a whole statement that holds a null character in text, or its escape in JSON. Text from a pasted
message or a PDF can hold one, and it means nothing, so `lib/db` drops it on the way in.

Deleting a chat first stops a reply running in it, so no task keeps calling the model for a chat that is gone.
It keeps what its skills stored, such as facts and written documents, and its tasks: a stopped reply records its
cost against its task after the chat is gone, and that cost still counts.

Which entry a fact belongs to is a column on the fact, not a list kept with the document, since facts are
corrected, retired and cited by id, and a list would fall out of step. A corrected fact keeps its entry.

## Tools

A tool is one typed function with a name, a description, an input schema and an output schema. It does one thing and
knows nothing about the task it serves. The model reaches tools only through the registry; skills and the
worker call it too, or the domain modules beneath a tool.

The registry is the only way a tool runs. It checks what goes in and what comes out on every call, so a tool can
trust what it is given and its caller can trust what comes back, and a tool it does not list cannot be called.
Moving a fact to another entry with `edit_entry` marks stale every review and written document that cites it,
since a line under an entry may rest only on that entry's facts.

| Tool            | Does                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `fetch_page`    | Fetch a URL and return its readable text, in the browser if needed                                                |
| `scrape`        | Extract structured fields from a page (job posting fields, JSON-LD)                                               |
| `search_jobs`   | Query the job sources                                                                                             |
| `retrieve`      | Search the knowledge collections, or recall one node of the profile map                                           |
| `ingest`        | Store a document and its facts in one collection                                                                  |
| `read_github`   | Read a user's repositories, private too with a token, and READMEs                                                 |
| `save_jobs`     | Store postings, skipping ones already seen                                                                        |
| `connect_board` | Find a company's jobs from any address of it and read them at once                                                |
| `make_pdf`      | Give the link to a written document's PDF, which is drawn with the user's contact details when opened             |
| `notify`        | Send a push notification through ntfy                                                                             |
| `save_settings` | Save the budget, job age limit, notification address, where the user can work, skipped steps or links from a chat |
| `edit_entry`    | Change, hide or show an entry of the user's resume, or move one of its facts to another entry, from a chat        |

## Skills

A skill is a named workflow with typed input and output that calls tools, domain modules and the model. It holds the
prompts and the steps for one user-facing job.

The skill registry is the only way a skill runs, and checks it as the tool registry checks a tool. A skill's
model step can also be called on its own, storing nothing, which is what its eval measures. The claim check is
not a skill of its own: every writing skill and interview prep run it.

| Skill                 | Does                                                                           |
| --------------------- | ------------------------------------------------------------------------------ |
| `import_document`     | Turn an upload or a chat answer into facts in the right collection             |
| `import_github`       | Turn the user's repositories, or one repository, into facts in `github`        |
| `connect_github`      | Start a sign-in to GitHub: a code the user enters on GitHub's own site         |
| `propose_search`      | Suggest positions to search for, as a list the user edits and confirms         |
| `find_jobs`           | Plan a search, run the sources, store new postings                             |
| `read_posting`        | Turn a pasted link or pasted text into a structured posting                    |
| `pick_jobs`           | Rank postings against the facts and approved learnings, cheaply                |
| `review_job`          | Check one posting requirement by requirement, with the evidence for each       |
| `build_resume`        | Cut a one-page resume for one job from the user's resume and facts             |
| `build_cv`            | Write a full CV from the user's resume and facts                               |
| `write_cover_letter`  | Write a cover letter for one job                                               |
| `ats_check`           | Score a document against a posting the way an ATS would, after the claim check |
| `track_application`   | Record where an application stands: applied, interview, offer or rejected      |
| `interview_prep`      | Likely questions for one job, each with the evidence to answer it              |
| `ask_gaps`            | Collect the open requirements most reviews share into questions                |
| `learn_from_feedback` | Store a verdict on a job, and propose a learning from its reason               |
| `reevaluate`          | Rank every job again, and run stale reviews again when the user asks           |
| `daily_search`        | Run every search now and review the best few postings of each                  |

## Onboarding

Getting started happens in the conversation, in the user's own words, with no form. A new chat opens on the
agent asking for a model. That greeting is worked out from what is stored (`greeting()` in
`lib/threads/setup.ts`) and never stored itself, so a chat holds only what was said in it. Once a model is
connected, a new chat asks for the user's background while that step is open, and opens with no greeting after. The user pastes an API
key, or writes the address and model name of a model on their computer. No model can read that message, since
none is connected, so Provenfit reads it by rule (`lib/ai/connect.ts`): the shape of a key says which provider it
is for. The choice is tried with one real call and saved when it is answered. The message is stored with the key
shortened, and shown that way from the moment it is sent, so the key is in the settings and nowhere in the
conversation, and is never part of what a model is sent. The browser's time zone arrives with the message, so it
is never asked for.

An Anthropic key starts the way an OpenAI key does, so its shape is tried first. A message that connects a model,
in onboarding or replacing one, is stored with every key in it shortened: a key of a known shape wherever it is,
inside an address too, since a token is often pasted inside one, and any other long, unbroken word with a digit
outside an address, where a long path is not one, and that is not a UUID. Every other user message, a reply, an
edit or an upload's words, is stored with only the keys of a known shape and the saved key and GitHub tokens
shortened, since a message about something else can still carry a key, and a commit's hash or a posting's
reference code there is the user's words and kept whole. Before any model call, `lib/ai` shortens the same keys, so
a key in a document, a page or a message stored whole before this rule never reaches a model. Migration
0030-short-keys shortened the keys already stored, of a known shape or saved, in messages, with their tool calls,
cards and reasoning, in chat titles and in facts, since a fact taken from a chat answer copies its words.

A user whose key expired, or who moves to another provider or gateway, pastes the new key, or a gateway's address
with its key, in any chat. A message holding a key of a known shape and no address is read by the same rule as
onboarding even when a model is set, and gets the same replies. It is tried with one call and saved only when it
answers, so a key mentioned in passing replaces nothing that works unless it works too, and a failed try leaves the
old setup as it was. A GitHub token is not a model key, so it goes to the agent.

A key beside an address is never sent to that address by Provenfit on its own. Reading a gateway asks the address
for its model list with the key, and no rule about how an address looks tells a gateway from any other site, so a
key beside a job the user is reading, or beside a site that asks for keys, would be handed over. Once a model is set,
such a message is stored with the key shortened and answered with a card asking "Connect to `<host>` with this
key?", with Connect and No. The key waits in the settings, kept like a saved key, until the user answers: Connect
reads the gateway as onboarding does, with the same replies, and No forgets the key and contacts nothing. A newer
such message replaces the waiting one, whose card then reads as not connected. Before any model is set the user is
plainly connecting one, so a short message, an address with a key and at most eight other words, is read at once as
onboarding says; a longer one gets the card too. A key of no known shape counts only in a short message with an
address, since a long code beside a link is the user's words.

Connected again, the reply asks for the user's background only while that step is open. Once a new key answers, or a pasted GitHub token
replaces the saved one, the old one is shortened wherever it was stored, in messages, chat titles and facts, since it is no longer a saved key
the model's calls would hide. Here and in migration 0030-short-keys, a fact's vector is left as it was computed: a key's characters move a search by meaning
by nothing a user would see, and a key cannot be read back out of a vector. A message edited into one that holds a
key is read the same way, in place of the message it replaces. A model on the user's computer, which needs no key, is
changed on Settings.

The call that tries a choice uses the fast tier. A try that fails is written to the server's log with what
it tried and what came back, and so is a gateway's model list, never the key: the address is logged without its
query, which can hold a token, and the provider's error, logged and shown to the user as the reason, has the key
tried, the saved keys and every key of a known shape shortened, since a provider can echo the key it refused. A model on the user's computer
serves one model, which stands in for all three tiers.

A gateway is someone else's server that passes requests on to a provider under its own model names. The user
sends its address with their key. Provenfit asks the gateway for its model list (`lib/ai/gateway.ts`); one
that serves Claude is spoken to in Anthropic's format, with its newest Opus, Sonnet and Haiku as the three
tiers, and its models are priced as the models behind their names. Any other gateway is spoken to in OpenAI's
format with the model the user names. Everything Provenfit sends a model then passes through the gateway.

Gateways differ on which header carries the key, so the model list is asked for with it in both. A gateway may
list a model twice, once
plain and once as a variant such as `[1m]` for a longer context: the plain one is the tier's model, and a
variant is used only when the user names it. A name the gateway does not list is set aside: a gateway
that serves Claude then uses its newest model of each family, and any other asks the user which model to use,
unless it lists only one. A tier whose family a Claude gateway lacks uses the middle tier's model, and a middle
tier it lacks uses Opus.

From there the agent asks for the rest one step at a time, as part of ordinary replies: the user's background (a
resume, their own words or a GitHub username), where they can work, a first search, the daily budget, and
notifications. Where they can work comes before the search, so the first jobs found are judged at once; it is
asked in one message, their city and country and which kinds of job they can take, saved with `save_settings`,
and kept in Settings as "Where you can work", whose Save judges every job again. Which steps
are open is worked out from what is stored (`lib/threads/setup.ts`) and told to the model with the facts, so a
step done on a page is not asked for, and a step the user turns down is recorded and not raised again. Each open
step is brought up in one reply and then left alone unless the user returns to it.

Which steps were raised is recorded once the reply is written, not left to the model, because a model told only
"do not repeat yourself" repeated itself in nearly every reply. Whether GitHub is connected, and the user's links
as placeholders, are told to the model on every turn beside the facts, so it knows what `import_github` can read
and can name the link the user asks to change. Through a gateway that serves Claude the user is told which
models Provenfit will use there, and a failed try through any address names the model it tried, since the user
may not have chosen it.

A document sent alone is answered by its card alone once every getting-started step is done; until then the
agent answers it too, to take the user on to the next step.

GitHub is read without a sign-in for public repositories. For private ones the user signs in to GitHub from
the conversation or the Settings page, with no token to make or paste. Provenfit shows a code; the user enters
it on GitHub's own site and picks the repositories Provenfit may read (`lib/github/app.ts`). This is GitHub's
device flow for a GitHub App. It needs no client secret, so the app's public client id ships with the code and
every user signs in with their own account. The app asks to read contents and metadata and nothing else, and
reaches only the repositories the user picked, wherever they live: their own account, an organisation, or
someone else's repository they work on.
The model is told only that the code is on the card, not the code, so it does not read it out.

The page showing the code asks the server on a timer whether it has been entered. What GitHub needs to finish
the sign-in is kept in the settings, so nothing waits in the background and a restart loses nothing. Access
from a sign-in lasts eight hours and is renewed when it is next needed, with a token GitHub gives for that.

The card asks again a little later than GitHub named, so a slow clock never makes it ask too soon. Signed in with
nothing picked yet, the user is on GitHub choosing, so it keeps asking whether they have. In the conversation the
answer that finishes the sign-in also reads the repositories at once, with no second click. A short message that
only asks to connect GitHub, however it is put, starts the sign-in as the button does, with no model asked;
anything longer, or asking to disconnect, goes to the agent.

GitHub says how often it may be asked whether the code was entered, and names a longer wait when asked too
often; that wait is kept for every later ask, and an ask that comes sooner is answered without asking GitHub.
Access is renewed five minutes before it runs out, so a read that starts then does not lose it half way. The
renewal token works once, so the new pair replaces the old, and when it no longer works, after six months
unused or a revoke on GitHub, the connection is forgotten. Facts already read from repositories are kept.
Renewing runs under a database lock the app and the worker share, and a read that waited for it uses the access
the first stored, since two renewals at once would spend the token twice and the second would forget the
connection.

An import reads the thirty repositories pushed to most recently, since they say most about what the user does
now; each is read again only when it has changed, so this bounds the first import, not every later one. Forks
and archived repositories are left out, since a fork is mostly someone else's work; one repository read by its
address is read whatever it is, since the user named it, and joins the resume's project that links to it as a
repository from an account does. Only the first 4,000
characters of a README are read, since the rest is usually setup instructions.

A user who would sooner make a token can still paste a GitHub personal access token into the conversation.
Like the model key it is read by rule (`lib/github/token.ts`), checked with GitHub, saved in settings, and
stored in the conversation shortened, so it never reaches a model. With either, `import_github` for the user's
own account reads their private repositories too.

## Docker

- `output: "standalone"`, so the final stage copies the traced server, not `node_modules`.
- No `.next/cache` in the final stage.
- The embedding runtime is copied in by hand with the native library for the platform of the image only. Next does
  not trace it, and the package ships libraries for five platforms.
- The worker is the same image started with `ROLE=worker`, so there is no second build and no TypeScript to ship.
  It is a container of its own that publishes no port, so restarting the app never interrupts a run. `ROLE` is a
  deployment switch, not a setting, so `instrumentation.ts` reads it from `process.env`.
- The app and the worker migrate before anything else, and a database still starting, such as Postgres in crash
  recovery after a power loss, answers that it is starting up or refuses the connection. After a reboot Docker
  starts every container by its restart policy and does not wait for `depends_on`. So `migrateWhenReady` in `lib/db/migrate.ts` tries again on just those answers, waiting
  longer each time, for about two minutes. Any other failure, or one that outlasts the waits, ends the process
  with an error and Compose's `restart: unless-stopped` starts it again. Next only logs a hook that throws and
  goes on serving, so after one power loss every page answered 500 and the health check stayed unhealthy for 47
  minutes, until a restart by hand. Waiting first spares a restart, which loads the embedding model again, in the
  common case of a database a few seconds from ready; ending the process keeps a failed start from ever looking
  like a running app.
- Compose needs no `.env`: it reads no variables, and user settings come from the database.
- Target: under 400 MB for the app image, checked in CI on every pull request and push to master. It is about
  351 MB with the embedding runtime.
- pnpm runs no install script for `onnxruntime-node` or `protobufjs`: the first only fetches GPU libraries and the
  second only prints a notice. The embedding model runs on the CPU without either.
- Next pins its root to the repository, and `site/` pins its own, since each holds a lockfile the other would
  otherwise take for its root.
- The embedding model and the browser driver are left out of the server bundle: the model loads native bindings
  from `node_modules`, and the driver loads parts of itself by path.
- The Compose project is `provenfit-v2`, and the database volume is named after it, so renaming the project would
  leave the stored data behind.
- `db` and `app` are published on this machine only: Provenfit has no accounts, and the database port is there for
  `pnpm dev` and the tests.
- The renderer is Lightpanda, AGPL-3.0, from its official image, unmodified. Its control port has no login, so it
  is not published, and it sits on a network of its own without `db`, so a page cannot find the database by name.
- A page that reads the database calls `connection()`, so nothing is rendered when the image is built, where there
  is no database to read.

## Success

Two numbers, shown in the Today panel:

- **Kept rate:** of the jobs Provenfit reviewed, the share the user did not reject. A job in two searches counts once.
- **Responses:** of the applications that ever reached applied, interview or offer, how many ever reached
  interview or offer, shown as "X of Y". It is read from the stage history, so an application rejected after its
  interview is sent and a response, and one marked rejected without ever being applied for is neither.

## Build order

The first build is done, in this order: scaffold; `db` and `settings`; `ai`; `knowledge`; `tools`, then `jobs`;
the shell and threads; the skills; `learning`; the worker, the daily search and notifications; applications by
stage and `interview_prep`. Work since then comes from issues, run as [docs/WORKFLOW.md](docs/WORKFLOW.md) says.

## Later

Not built. Each is added to the tables above when its turn comes.

- A browser extension that sends the posting on screen to `read_posting`, through an endpoint that does not exist
  yet.
- Skills: `gap_report` (requirements missed most often across reviewed jobs), `answer_questions` (application form
  answers), `research_company`.
- A sample profile in onboarding, export and import of all data, other languages.
- A published image, and the tool registry exposed over MCP.
