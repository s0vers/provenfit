# Provenfit design

The reference for how a screen looks is the app itself: `pnpm e2e` saves a picture of every screen, in light and in
dark, to `e2e/shots/`, which git ignores (see Checks). Take and look at them before and after changing a screen. The tokens live in
[app/globals.css](app/globals.css), and the components in `components/ui/`.

## The idea

The conversation is the product. The agent tells the user what it found and proved, the user answers in plain words,
and each answer changes what is known. Pages exist for the user who wants to see everything laid out, and they show the
same components the conversation does.

## Shell

Three zones on a tinted canvas with a 10px gutter. Every screen is built with `Page` from
`components/shell/page.tsx`, which draws the rail, the pane and its title bar.

| Zone        | Width | Holds                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rail        | 52px  | Logo, then Chat, Jobs, Profile, Searches, Applications, Memory and Settings, each named by its tooltip                                                                                                                                                                                                                                                            |
| Main        | fills | The conversation by default. A page from the rail replaces it                                                                                                                                                                                                                                                                                                     |
| Today panel | 392px | Kept rate, responses and spend, and what each model cost today, fixed; under them Needs you, at most 30% of the panel and scrolling on its own; then Jobs (the five best listed jobs of each search, the rest on the Jobs page; the open job's card outlined once, under the first search that lists it) and Chats, three parts to two, each scrolling on its own |

- The conversation reads in a 760px column with the composer aligned under it.
- A page's content sits in a centred column: 560px, or 640px with `wide`. Memory is the one exception: its
  profile map takes the pane's full width above the column, in `Page`'s `bleed` slot.
- The Today panel shows from 1280px up. Below that, a Chats button in the chat header opens the list of chats
  as a side sheet (`Sheet`).
- The shell's narrow breakpoint is Tailwind's `md`, 768px, and `useWide` in `hooks/use-wide.ts` tells a
  component which side of it the window is on. Below it Memory shows its list alone, since the map is too small
  to read there. Nothing else changes below it yet.
- A row in Chats is the chat's name, or the start of its first message until it is named, then how long ago
  something was said in it, newest first, so a rename never moves a chat. A spinner in the muted text colour
  shows while a reply runs in it, and the open chat's row is marked.
- A part that scrolls is padded inside its scrolling, so the cards' shadows are not clipped at its edges. The main
  pane clips to its corners, so a scroll bar or a pinned composer at an edge does not square them off.
- The budget goes in Spent's label ("Spent of $2"), since beside the amount it was
  cut off as soon as it had cents, and a whole budget is written without cents. A model reached through a gateway
  is named by the last part of its name.

## Chat header

- The title is the chat's name, or the start of its first message until it is named. A new chat says "New
  chat".
- Clicking the name turns it into a field. Enter or leaving the field saves it, and Escape puts it back.
- On the right: New chat, which opens an empty chat, and Delete, an icon button that asks with an
  `AlertDialog` before the chat goes.
- A job's chat is headed by the job: its title, with the company and place under it, then on
  the right the large proof strip, "Proven 3 of 5" and the stage as a plain tag, before Chats, New chat and
  Delete. It has no name to click, since it is never renamed.

## Colour

Colour carries meaning, and only two colours carry it. Each token is set once for light and once for dark.

| Class                           | Light     | Dark      | Means                                         |
| ------------------------------- | --------- | --------- | --------------------------------------------- |
| `bg-primary`, `text-proof`      | `#0F4A3C` | `#5CC2A0` | Proven. Also the main action                  |
| `bg-proof-wash`                 | `#DDEFE6` | `#17362D` | Background of a proven tag                    |
| `bg-open`                       | `#F0B84A` | `#F0B84A` | Open: no evidence yet, or waiting on the user |
| `bg-open-wash`, `text-open-ink` | `#FBEBCB` | `#3A2C0E` | An open tag or a warning, with its text       |
| `bg-bubble`                     | `#0F4A3C` | `#1F5A49` | The user's own messages                       |
| `bg-background`                 | `#F1F0EC` | `#121614` | The canvas behind the panes                   |
| `bg-card`                       | `#FFFFFF` | `#1A1F1C` | Panes and cards                               |
| `text-foreground`               | `#14211D` | `#E8ECE9` | Text                                          |
| `text-muted-foreground`         | `#5F6B66` | `#9AA6A0` | Secondary text                                |
| `bg-secondary`, `bg-muted`      | `#ECEBE6` | `#262C29` | Secondary buttons and plain tags              |
| `border-border`                 | 8% ink    | 9% white  | Dividers inside a pane                        |
| `text-destructive`              | `#B3261E` | `#F2857C` | Destructive actions and errors only           |

Rules, checked by `test/design.test.ts`:

- Use the classes above. No hex value, no Tailwind palette class (`bg-red-700`), no `bg-white` or `text-black`.
  An SVG takes them too (`fill-proof`, `fill-foreground`): the test does not catch a `fill="#…"` attribute.
- No `dark:` class in `app/` or `components/` outside the vendored `components/ui/` and `components/assistant-ui/`.
  Dark mode flips the tokens.
- Gaps come from flex or grid and `gap`, never from `space-x-` or `space-y-`.
- Grey marks a missing requirement. Amber is never decoration.
- The focus ring is the text colour, so it never competes with the two colours that carry meaning.

The theme follows the computer until the user picks Light or Dark under Settings → Appearance.
Settings is a page like the others, in the rail's list with a gear, and no rail control changes the theme: its
old icon, a circle with rays, read as a sun, so it was taken for the theme switch.
The choice is kept in the browser and set on the page before React starts, so a page never flashes the wrong theme.

## Components

Compose from `components/ui/` (shadcn, on Base UI) before writing markup. Add one with
`pnpm dlx shadcn@latest add <name>`, then fit it to the tokens.

| Need                            | Use                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------- |
| An action                       | `Button`. `default` for the one main action, `secondary` for the rest           |
| A form's save button            | `Submit` from `components/submit.tsx`, which shows that it is saving            |
| A panel that slides in          | `Sheet`, from the right, holding what a hidden panel would show                 |
| A destructive action            | `AlertDialog` to confirm, with a `destructive` button                           |
| A form                          | `FieldGroup`, `Field`, `FieldLabel` with `Input`, `Textarea`, `Select`          |
| A group of settings or a form   | `Card` with `CardHeader`, `CardTitle`, `CardContent`                            |
| A tag or a count                | `Badge`. A requirement's status uses `StatusTag` from `components/proof.tsx`    |
| Nothing to show yet             | `Empty` with a title and one line saying what will appear and how               |
| A name for an icon-only control | `Tooltip`, and an `aria-label` on the control                                   |
| The conversation                | assistant-ui's `Thread` and elements in `components/assistant-ui/`              |
| What the agent is doing         | assistant-ui's `RunActivity` with `ThinkingIndicator`, one row per step         |
| A tool the agent called         | assistant-ui's `ToolCall`: what it did, to what, and on opening the exchange    |
| What was spent today            | assistant-ui's `CostMeter`: tokens in and out and cost for each model           |
| Icons                           | `lucide-react`. The rail's own icons and the logo are in `components/icons.tsx` |

A row or card that is not one of these uses `rounded-card bg-card shadow-card`.

A button that runs a server action shows its spinner, and its row's buttons are disabled, the moment it is
pressed, so a second press does nothing. The step pressed is set before the transition starts and shown while
the transition is pending: state set inside an async transition shows only once the action ends, and a gap
question's Yes, which ranks every job again, showed nothing for seconds.

A control that goes somewhere is `ButtonLink` from `components/button-link.tsx`: a link that looks like a button,
so a keyboard and a screen reader treat it as a link. One that leaves the app opens in a new tab.

## Signature components

- **Proof strip.** One segment per requirement: evergreen when proven, amber when open, grey when missing. It appears on
  every match card and on written documents, beside the count ("3 of 5"). It replaces a bare score.
- **Profile map.** On Memory, the user's nodes drawn once by a force layout, each cluster pulled to a place of
  its own with its name over its nodes, labels flat, nothing animated. Wheel zooms and a drag pans. A proven node
  is evergreen, a gap node is an amber dot with its name in `fill-open-ink`, since amber means waiting on the
  user and the amber itself is too light to read as text, and every other node is in the text colour; grey is
  left off the map. A gap node sits in the list too, in its cluster and counted with it, its name in
  `text-open-ink` with its question under it, and opens to that question with Yes and No, the Needs-you row
  without its card. Under it the
  same nodes as a list, one collapsed group per cluster, the hidden ones last. The map is drawn only from the
  narrow breakpoint up, once the browser knows the width, into a space the page keeps for it, so the list never
  moves; below it the map is never drawn, and the list opens each node with all the map's card can do. A hidden node has no Ask in chat.
  Projects and roles sit in the middle, since they join tools in every other cluster. A click that does not drag opens that node in the
  list, which is how a keyboard reaches each node too.
- **Evidence table.** One row per requirement: its tag, its name, and where the proof came from. Each fact
  proving a requirement has a ghost Not proof button at its right, which reads "Not proof" once pressed.
- **Agent message.** Plain text with no bubble, drawn as markdown, with copy and retry under it. One reply holds
  everything the agent did in that turn, each part drawn by an assistant-ui element:
  - a skill's result is its result card, shown in the reply on its own;
  - any other tool the agent called is a tool card, folded into "N tool calls" and opened to see what was asked
    and what came back;
  - reasoning a model showed is the reasoning element, folded;
  - a written resume, CV or cover letter is a file that opens the PDF.
- **Working.** While the agent works: its reasoning and reply as they are written, and a list of every step
  of the turn, each with what it is working on (the page, the account, the titles) and how long it took. The
  step in progress shows a running time. Send becomes Stop.
- **A turn that did not finish.** Under it, in the open wash: why it failed, with Try again from here and Try
  again, or "Stopped." with Continue and Try again. From here and Continue keep every step the turn finished.
  The words and the buttons share one row that wraps, so the buttons never cover what went wrong. A new chat has
  nothing stored to take again, so it shows neither button, and its greeting offers no edit or answer again.
- **Job row.** A job on the Jobs page opens in place: what matches and what does not, what has been written for
  it, its stage, and a button for every next step. A job anywhere else, the Today panel, Applications, a card in a
  chat or the morning report, opens its chat instead, and has no chevron, since it does not open in place; while the chat is made it shows a spinner where
  the chevron would be. Closed and
  Not a fit show as plain badges and the stage as an outline one, beside the proof strip. On the Jobs page a
  row also says when the job was posted and which searches found it, or "Added by you", and has a Pin toggle
  beside it. A role posted on several boards is one row that names the others, "Also on Remotive", and each is an
  outline button beside Open the posting when the row opens, and a secondary one on the job's page; a Not a fit row offers Move back instead of the job's buttons. A job first seen since the user last
  opened the Jobs page says New, a plain badge before the others, in words and not a colour, since evergreen and
  amber mean proven and open. It shows only there, since only that page knows when the user last looked.
  Discuss is among the buttons everywhere but in that job's own chat. A button that asks a model, pressed outside
  the job's own chat, shows a spinner on itself and the buttons go disabled until the job's chat opens, where the
  step runs. When that chat is still busy with earlier work, the button opens it anyway, where that work is
  running, and the press starts nothing; any other failure to start shows under the buttons.
  A job's main button is Review until it is reviewed, then Resume. In the Today panel's narrow cards
  the title shares the first line with the proof count, or with the source before a review, and where the job
  is goes on the second. Why its rank moved, when it did, is the last line of the row. A morning report stored
  before reports kept each job's id shows its jobs as plain rows that do not open.
  A trimmed job, opened, says in muted text that it was trimmed and why, in place of its buttons, since each of
  them needs the posting, and keeps Open the posting; its page says the same under Do next. A job's page shows a
  Not a fit or Can't apply job the way its row does, a "Not a fit" or "Can't apply" badge and Move back in place of
  the buttons, since neither is a job to spend a model on, and its stage
  menu follows I applied at once, so a button that asks no model always shows what it changed. A posting that names no company reads "Company not named" where the
  company would be, on its row, its page, its chat's header and Applications, so the place is not read as the
  employer, and the messages its buttons send name the job without a dangling "at".
- **Jobs page.** The Add a job card, then one bar of filters over the list: Show (Listed, Older, Closed, Can't apply, Not a fit), Search, Stage, Proof,
  Source, Posted within, Remote and Salary stated, and the sort on the right. Each lives in the address. The
  list is one card of job rows, fifty at a time, with More under it. A row whose posting doesn't say where it
  takes applicants carries an outline "Doesn't say where" badge beside New and Closed; a row on Can't apply says
  why on a line of its own, "Can't apply: Remote, United States only", and opens with Move back, as Not a fit does.
  A filter in the address that does not parse is dropped and the rest kept, so an old or edited link still opens.
  Several links in the Add a job card show the stored ones as job rows under "Already found", then the Waiting
  for Go card with one "Read and review" row per new link. While the batch runs, a status line counts the links
  done beside Stop, and each link is its job row once read, or its address with Waiting, Reading or why it
  failed. When it ends, one quiet line says how many were read, found and not added, and what was spent.
  One link or a pasted posting opens the chat where it is read, so Add shows a spinner until that chat opens.
  Under the box, "Added by you" lists every job the user added, newest first, as job rows that open their chat:
  five, then More for five more, and what More showed stays when the page refreshes,
  as it does when a review ends. Each row says "Added by you" and the day in the place where other rows name
  their search, before the search's name when a search found it too, so a narrow row cuts the search's name and
  never the mark, and the main list says the same. A row there
  also says what is happening to it: "Reviewing" with a spinner while work runs in its chat, "Failed" when its add
  failed and it has no review, and once reviewed, the proof strip and count every reviewed row shows.
- **Applications page.** Jobs grouped by stage, the stages furthest along first and rejected last: an
  interview needs attention before a draft does. A job's title opens its chat.
- **Profile page.** Facts the user typed or confirmed are one group. The rest are grouped by the name of the
  document they came from, so a page read twice with changed text is still one group.
- **Settings page.** "Where you can work" is a card of its own before Jobs: City and Country side by side, then
  "Jobs you can take" as checkboxes, remote anywhere, remote in each region, onsite or hybrid at home, and abroad
  with sponsorship or relocation, with one Save. A field with nothing saved says so: an empty budget reads "Not set", with a line under it
  saying that no job is reviewed without one, since a placeholder "2" was taken for a saved budget. An example
  value starts "For example", so it never reads as a saved one. With no zone saved, the time zone shows UTC until the page loads, since only the
  browser knows its zone.
- **Connect card.** A key pasted beside an address once a model is set is answered by a card in the chat, marked
  Needs you like a held step: "Connect to `<host>` with this key?", a line saying nothing is sent there until
  Connect is pressed, and Connect and No. Answered, it shrinks to one muted line, "Tried `<host>` with this key." or
  "Not connected. Nothing was sent to `<host>`.", and the reply to Connect follows it as the agent's message.
- **Model form.** With a key saved, the key field's placeholder says so and that a new one replaces it, since
  a bare "Saved" there was read as the new key saved. While the check runs, the button says Checking and a line
  beside it says one short request is being sent. Then it says what it connected to and the models it uses, as
  "Connected to Anthropic through api.example.com: …", or, in the error style, why it failed and what it tried.
  The form starts again for the setup it saved, as a form keyed by what is stored does, and that line is kept
  outside it, or it would go the moment it showed.
- **Next steps.** Under a reply, the usual things to do next as chips; one click sends it. Until GitHub is
  connected, one of them is Connect GitHub, which starts the sign-in at once without asking the agent. A step that names the job of the card above it, pressed in a chat that is not that job's,
  shows as the user's message and then opens the job's chat, where it runs.
- **Suggested positions.** When the user wants jobs but has named no titles, a list of suggested positions,
  each one editable and unticked with a click, a field to add more, and one button to search. Enter in that
  field adds the position as a row and stays in the field; only the button starts the search. The button
  shows while the agent is still working, disabled, so the card always shows its way forward.
  A title still in the field when the search starts counts too, so nothing typed is lost.
- **What a reply used.** Under each reply, one quiet line in the mono face: tokens in, tokens out, the cost
  when the model has a price, and how long the turn took.
- **User message.** A solid evergreen bubble, right-aligned. A document the user sent shows as an attachment.
- **Waiting for Go.** Where a reply stopped at a paid step, a card headed "Needs you" with an amber dot: one row
  per step, what it is for, and "about $0.04", a total when there are several, then Go and Cancel. Go turns it
  into the step's own card. Said no to, or passed over by the next message, it folds into "Not run: Write a
  resume". A step that needs another first lists that one above it: "Write a resume", then "Run the ATS
  check", each with its estimate and the total under them. Pressed on a page, the row says "Waiting for your
  Go in this job's chat" and links there. Its region is named "Waiting for your Go", since the Today panel's
  Needs you sits on the same page and a screen reader lists regions by name.
- **Node panel's suggestions.** Under a node's connections, "Suggested spellings", each phrase with "proved by
  its facts in 3 jobs" and Add and Dismiss, then "Retrieval boosts", each learning's statement with Accept and
  Decline while proposed and Switch off or on after. Each list is left out when empty.
- **Learning card.** On Memory, a learning's statement and a plain badge for what it does: Ranks lower, Ranks
  higher, or Offered first for a retrieval learning, which also shows its fact in full under its words.
- **Needs-you card.** A question or a proposed learning with its two answers as buttons. A yes to a gap question
  turns its row into "Saved to your profile: Has used AWS in a project" with Undo for a few seconds, and then the
  row leaves. A posting's request for a link the user lacks reads "Add your LinkedIn profile", with Add, which
  opens Profile's links, and No. Answering never needs a form,
  but for one: while a search runs daily and no budget is set, "Your daily search is off" holds a budget field
  and Save, the Settings page's own form, and goes once a budget is saved.
- **A written resume.** Its PDF follows Jake's Resume on US Letter in Times: the name large and centred, the
  title in italics under it, then phone | email | place | each link written out (`linkedin.com/in/you`) and
  linked. Section headings in small capitals with a thin rule under each. A role is its title in bold with its
  dates on the right, then its company in italics with the place on the right, then "•" bullets. A project is
  its name in bold and what it is built with in italics, dates on the right. A role or project never breaks
  across a page. The card shows the same parts in the app's own type, and under them "3 lines left out to fit
  one page" when the fit took any. The cover letter shares the header.
- **A resume read.** The import card lists what was read as the resume reads: each part with its dates on the
  right, its organisation and place under it, and its facts as bullets. Under it, when older facts say the same,
  "Already known: 8 older facts say what this resume says" with Retire them and one ticked row per fact, the
  older resume's facts this one does not say again as "No longer on your resume", with the same button, then
  each date an older fact gives that the resume does not, as "Disagrees: …". Nothing is retired until the
  button is pressed.
  Any other import card shows the first few facts it saved, to show what was understood, and the rest are one
  click away.
- **Composer.** assistant-ui's composer: a field, a button to attach a document, and send.

## Shape, depth and type

- Depth comes from shadows, not borders. Panes use `shadow-raised` and cards use `shadow-card`. In dark mode each
  becomes a single faint ring, because a drop shadow cannot be seen there. Lines appear only as dividers inside a pane.
- Corners nest: 22px panes (`rounded-pane`), 16px cards (`rounded-card`), 12px fields and rail items. Buttons and
  tags are pills.
- Buttons are 36px tall, small ones 32px, and fields 40px, so each is easy to hit.
- Type is Instrument Sans at 14px, 15px in the conversation, 18px semibold for pane titles, 13px for secondary text.
  Numbers that change use `tabular-nums`. Two weights in running text: 400 and 500. Weight never changes on hover.
- Motion is short and decelerating: 150ms for presses and hovers, with `ease-out-soft`. A press scales to 0.96.
  A transition names what moves; `transition-all` is not used. Every animation respects reduced motion.
- Scroll bars are a slim rounded thumb in the text colour, inset from the pane's edge by a transparent border, with
  no track and no arrows. Firefox gets `scrollbar-width` and `scrollbar-color` only where `::-webkit-scrollbar` is
  not supported, since setting them in a browser that has it switches the thumb's own rules off.
- A control that acts shows the pointer cursor, which Tailwind resets on buttons.
- Tailwind does not read `site/`, a separate project, so its class names never reach `app/globals.css`.

## Words

"Proven", "open" and "missing" for requirements. "Needs you" for anything waiting on the user. No taglines,
helper text or secondary labels: if a screen needs them to make sense, fix the layout. An empty screen says in one line what will appear there and what makes it appear.

## Logo

The logo is the two-piece check, in its own green (`#307c1b`, and `#a6e146` on dark). It is the brand and is
not a status, so it stays out of the two-colour rule and is never redrawn or recoloured. The round check beside an
agent message is a separate mark and is not the logo.

## Checks

- `pnpm test` includes `test/design.test.ts`: the colour, dark-mode, gap and transition rules above.
- `pnpm e2e` opens every screen in a browser, in light and in dark, and fails on any WCAG A or AA violation that axe
  can detect, including text contrast. It needs the app running with the rows in `e2e/seed.sql`, and saves a picture
  of each screen to `e2e/shots/`. It checks every screen again with the app's scripts blocked, as a slow machine
  shows it before the page comes to life. A checkbox names its label with `aria-labelledby`, since Base UI finds a
  label beside or around it only once its script has run, and until then the box has no name.

## The public site

`site/` uses the app's own tokens, face and shapes, so the page and the product read as one thing.

- The pictures of the app are drawings, not controls: each sits in a figure with a text description, and its
  contents are hidden from assistive technology.
- The social card is light only, since it is always shown on someone else's background. Satori needs a TTF, which
  `next/font` does not give, so the card fetches one subset to the text it draws.
- A link to a `#section` is a plain anchor, so the browser lands it below the sticky header, which the client router
  does not. Sections below the first screen use `content-visibility: auto`, so the browser skips
  their layout and paint until they near the viewport.
- Copying a file hands the clipboard a pending blob, which Safari needs to keep the click's permission while the
  file downloads.
