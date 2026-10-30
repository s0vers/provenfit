# Configuration

Every setting lives in a file called `.env` in the Provenfit folder. Make it by copying `.env.example`, which lists them all. After you change `.env`, run `docker compose up -d` again so Provenfit picks up the change.

You only need one setting: a key for one AI provider, or the address of a local model.

## All settings

| Setting                                                                  | Needed                                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GOOGLE_GENERATIVE_AI_API_KEY` | One of them, or `AI_BASE_URL`                          | Picks the provider. When more than one is set, the first in this order wins. `ANTHROPIC_AUTH_TOKEN` also selects Anthropic.                                                                                                                                                                                                                                                                                                                                                    |
| `AI_PROVIDER`                                                            | No                                                     | `anthropic`, `openai`, `google`, or `openai-compatible`, to choose explicitly.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `AI_BASE_URL`, `AI_API_KEY`                                              | For a local model or another OpenAI-compatible service | The address of the model server and its key, for OpenRouter, Ollama, LM Studio, or vLLM. The key is optional, since most local servers need none. Setting `AI_BASE_URL` alone is enough to pick this provider.                                                                                                                                                                                                                                                                 |
| `AI_MODEL_SMART`, `AI_MODEL_MID`, `AI_MODEL_FAST`                        | For `openai-compatible`                                | The model for each tier. Reviews and chat use smart. Reading documents into facts, checking ATS keywords against your profile, and writing, revising, fact-checking, improving, and editing applications use mid. Everything else uses fast. On an OpenAI-compatible server, a tier you leave empty uses the first one set of smart, mid, and fast, so with only smart and fast set, the mid steps run on your smart model. On the other providers they override the defaults. |
| `LIGHTPANDA_WS`                                                          | No                                                     | The address of the optional Lightpanda browser, which renders career pages that build their posting in JavaScript. Leave it empty to skip rendering. See [Rendering JavaScript pages](#rendering-javascript-pages).                                                                                                                                                                                                                                                            |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`                                        | No                                                     | Your own free Adzuna key, which turns on the Adzuna source. See [Adzuna](#adzuna).                                                                                                                                                                                                                                                                                                                                                                                             |
| `TZ`                                                                     | No                                                     | Your time zone, as a name from the [tz database](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), such as `Europe/Berlin` or `America/New_York`. The daily search's times show in it; dates elsewhere in the app are shown in UTC. Defaults to UTC.                                                                                                                                                                                                              |
| `NOTIFY_URL`                                                             | No                                                     | An ntfy topic address. Provenfit posts there when the daily search finds matches or fails. See [Notifications](#notifications).                                                                                                                                                                                                                                                                                                                                                |
| `PROVENFIT_URL`                                                          | No                                                     | The address you open Provenfit at, used for the link in an ntfy notification. Defaults to http://localhost on the port in `PROVENFIT_PORT`, 7586 unless you changed it. Set it if you reach Provenfit by another name.                                                                                                                                                                                                                                                                                   |
| `PROVENFIT_PORT`                                                         | No                                                     | The port Provenfit opens on, under Docker and with `npm run dev`. Defaults to 7586, so Provenfit is at http://localhost:7586.                                                                                                                                                                                                                                                                                                                                                  |
| `PROVENFIT_ALLOWED_HOSTS`                                                | No                                                     | Extra host names Provenfit answers to, comma separated, if you put it behind a reverse proxy. See [Running behind a reverse proxy](#running-behind-a-reverse-proxy).                                                                                                                                                                                                                                                                                                           |
| `POSTGRES_PASSWORD`                                                      | No                                                     | The database password. Defaults to `provenfit`. Postgres reads it only when it first creates the database, so set it before the first `docker compose up`, or run `docker compose down -v` to start over.                                                                                                                                                                                                                                                                      |
| `DB_PORT`                                                                | No                                                     | The port the database is published on, at 127.0.0.1. Defaults to 7587. With `npm run dev`, change `DATABASE_URL` to match.                                                                                                                                                                                                                                                                                                                                                     |
| `DATABASE_URL`                                                           | Only outside Docker                                    | Where `npm run dev` finds the database. Defaults to `postgres://provenfit:provenfit@localhost:7587/provenfit`.                                                                                                                                                                                                                                                                                                                                                                 |
| `PROVENFIT_IMAGE`                                                        | No                                                     | The tag Docker builds Provenfit's image under. Defaults to `provenfit:local`. Give a second copy of Provenfit, such as a fork, its own tag and its own project name (`docker compose -p`), so its build does not replace this one's.                                                                                                                                                                                                                                           |
| `SCHEDULER`                                                              | No                                                     | Which process refreshes the company boards and runs the daily search: `web`, the default, or `worker`. Docker sets `worker` on its own. See [The background worker](#the-background-worker).                                                                                                                                                                                                                                                                                   |

The two ports, 7586 and 7587, were picked so they do not clash with other development servers, which often sit on 3000, or on 5432 for a local Postgres. If something else already uses one, set `PROVENFIT_PORT` or `DB_PORT` to a free port.

## The background worker

Every 6 hours Provenfit reads about 12,000 company job boards, and once a day it runs the daily search. Under Docker, a separate `worker` service does both, from the same image as the app, so restarting or updating the app does not cut them off. The app has `SCHEDULER=worker`, so it leaves both jobs to the worker. Searches you start, pasted jobs, applications and uploads still run in the app.

With `npm run dev` alone, the app does both jobs itself, as `SCHEDULER` defaults to `web`. To run the worker beside it, set `SCHEDULER=worker` in `.env` and start the worker in a second terminal. It reads `.env` like the dev server:

```bash
npm run worker
```

`npm run worker -- --boards=50` reads at most 50 company boards per refresh, for a quick trial.

Each job has one owner, held as a lock in the database. If Docker and `npm run dev` share one database, or two processes both schedule, the first to ask runs the job and the others wait. When the owner stops, another process takes the job over within a minute.

A search the worker runs shows in the app like any other: in the sidebar while it runs, and on Find jobs. Cancel stops it within 15 seconds. If the worker stops during a search, the search fails with "Provenfit restarted during this run" within 45 seconds.

## Providers

| Provider          | Where to get a key                                     | Default models (smart, mid, fast)                       | Web search for jobs                   |
| ----------------- | ------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------- |
| Anthropic         | [console.anthropic.com](https://console.anthropic.com) | Claude Opus 5.5, Sonnet 5.5, Haiku 5.5                  | Yes                                   |
| OpenAI            | [platform.openai.com](https://platform.openai.com)     | GPT-6 Astra, GPT-6.1 Sol, GPT-6 Luna                    | Yes                                   |
| Google            | [aistudio.google.com](https://aistudio.google.com)     | Gemini 4 Argon, Gemini 3.8 Flash, Gemini 3.5 Flash-Lite | Yes                                   |
| OpenAI-compatible | Depends on the service. Local servers need none.       | You choose                                              | No. Searches use the job boards only. |

Each step's model was chosen by measuring quality and cost on Claude. Other providers run the same prompts and the same grounding checks, but they have not been measured, so their fit scores may run higher or lower. Writing applications moved to the mid tier because Sonnet was faster on Claude; on OpenAI and Google, the mid tier has not been measured for those steps. Embeddings always run locally, whichever provider you use.

You pay your provider for each call. On Anthropic, in testing:

- A search reviews 12 postings in depth at about $0.05 each, so about $0.60. A posting reviewed before against the same details is not reviewed again.
- Web search for jobs adds about $0.06 a search, most of it the provider's flat fee per web search request. You can turn it off in search settings.
- Writing one application came to about $0.17 before prompt caching and about $0.10 after. On Haiku it cost a tenth as much, but the slowest took 139 seconds instead of 48.

A local model costs nothing beyond your own computer's power. The run trace on **Find jobs** and each task's trace show what every call cost.

## Job boards

Every source is free, and only Adzuna needs a key. Tick the ones you want under **Job boards** in search settings:

- **Company job boards.** About 12,000 Greenhouse, Lever and Ashby boards. The worker reads them every 6 hours.
- **Remotive, Himalayas, Jobicy, Remote OK and Arbeitnow.** Public boards, mostly remote jobs.
- **Regional boards.** Boards that list jobs in one country, off until you tick them. BDJobs, a Bangladeshi board, is one: its site's robots.txt turns crawlers away, and Provenfit reads it through the unofficial search API its own site uses.
- **Adzuna.** Local, on-site and hybrid jobs in 19 countries, through Adzuna's official API, with your own free key. See [Adzuna](#adzuna).
- **Web search.** Only with Anthropic, OpenAI or Google.

### Adzuna

[Adzuna](https://www.adzuna.com) is a job search engine whose official API covers 19 countries: Australia, Austria, Belgium, Brazil, Canada, France, Germany, India, Italy, Mexico, the Netherlands, New Zealand, Poland, Singapore, South Africa, Spain, Switzerland, the United Kingdom and the United States. The list is the one in [Adzuna's API reference](https://developer.adzuna.com/activedocs).

1. Register at [developer.adzuna.com](https://developer.adzuna.com/signup). The key is free and comes at once, with no card. Each person registers their own. Provenfit ships no shared key, and Adzuna's terms count several accounts for one person as misuse.
2. Read [Adzuna's terms](https://developer.adzuna.com/docs/terms_of_service). Personal job search is a permitted use, and the free tier is meant for trying the API. Your account page shows your key's limits.
3. Put the app ID and key in `.env`:

   ```bash
   ADZUNA_APP_ID=your-app-id
   ADZUNA_APP_KEY=your-app-key
   ```

4. Run `docker compose up -d`, then tick **Adzuna** under **Job boards** in search settings. Until a key is set, Adzuna shows there greyed out.

Adzuna searches only the country you live in, as your profile names it, so it makes no request for anyone outside those 19 countries. Each Adzuna posting shows an **Adzuna** label linked to the Adzuna site for that country, as its terms ask, and its link goes through Adzuna to the employer.

## Using a local model

Provenfit talks to any server that speaks the OpenAI API, which Ollama and LM Studio both do. Provenfit runs inside Docker, so `localhost` from Provenfit's point of view is its own container, not your computer. Docker Desktop gives your computer the name `host.docker.internal` instead.

For Ollama, which listens on port 11434:

```bash
AI_BASE_URL=http://host.docker.internal:11434/v1
AI_MODEL_SMART=<a model you have pulled>
```

For LM Studio, start its local server and use its port, 1234 by default:

```bash
AI_BASE_URL=http://host.docker.internal:1234/v1
AI_MODEL_SMART=<the model id LM Studio shows>
```

Leave the three provider keys empty, or set `AI_PROVIDER=openai-compatible`. Set `AI_MODEL_MID` and `AI_MODEL_FAST` too if you want a smaller model for the cheaper steps. With a local model, nothing leaves your computer except the requests to job boards, and web search for jobs is off.

The quality bars were measured on Claude. A small local model may score postings too generously or write weaker letters, so read its output with that in mind.

## Notifications

Provenfit can tell you when the daily search has run. Both ways below are optional, and you can use both.

### On any phone or computer, with ntfy

[ntfy](https://ntfy.sh) is a free notification service with apps for Android and iPhone.

1. Pick a topic name nobody would guess, such as `provenfit-7f3k9q2m`. Anyone who knows the name can read the notifications.
2. Add it to `.env`:

   ```bash
   NOTIFY_URL=https://ntfy.sh/provenfit-7f3k9q2m
   ```

3. Install the ntfy app and subscribe to the same topic.
4. Run `docker compose up -d` so Provenfit reads the new setting.

Provenfit posts to the topic when the daily search finds matches or fails. Tapping the notification opens that run, at the address in `PROVENFIT_URL`. If you run your own ntfy server, use its address instead.

### On Windows, with the built-in notifier

`scripts/windows-notifications.ps1` adds a hidden scheduled task. It checks Provenfit when you sign in and every hour after that, and shows a normal Windows notification when the daily search found new matches or failed. Clicking the notification opens that run in your browser. No window stays open.

Install it once, from a PowerShell window in the Provenfit folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Install
```

It needs Docker Desktop running with Provenfit up. If you changed `PROVENFIT_PORT`, add `-Port` and your port to the command, such as `-Install -Port 7600`. To see a sample notification right away, run the same command with `-Test` instead of `-Install`. To remove it:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Remove
```

## Rendering JavaScript pages

When you paste a job link, Provenfit reads the job board's API or the page itself. Some career pages, such as Oracle and Workday sites, send an empty page and build the posting in JavaScript. To read those, run the optional [Lightpanda](https://lightpanda.io) browser beside Provenfit:

1. Add this line to `.env`:

   ```bash
   LIGHTPANDA_WS=ws://127.0.0.1:9222
   ```

2. Start Provenfit with the `render` profile:

   ```bash
   docker compose --profile render up -d
   ```

Inside Docker, Provenfit reaches Lightpanda at `ws://lightpanda:9222` on its own, and Lightpanda is not published on your computer, since anyone who reaches it can drive it. The `127.0.0.1` address in `.env` is for `npm run dev`. Lightpanda has no Windows build, so it runs in Docker either way. For `npm run dev`, start it with `docker-compose.dev.yml`, which publishes it on `127.0.0.1:9222`:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile render up -d lightpanda
```

Provenfit renders a page only when it loaded but showed no posting. A site that turned the plain request away, with HTTP 403 or 999, turns a browser away too, so it is not rendered. Each render waits up to 8 seconds for the page to stop loading, and keeps the first 2 MB of the HTML it built.

Lightpanda fetches the page and its scripts itself. It runs on its own Docker network with private and Docker addresses blocked, so a page cannot reach your computer, your local network, or the database. Its telemetry is off. Lightpanda is AGPL-3.0 and runs from its official image, unmodified. See [third-party notices](../THIRD_PARTY_NOTICES.md).

## Running behind a reverse proxy

Provenfit has no accounts. Anyone who can reach it can read your data and spend your provider credit. That is why Docker publishes it on `127.0.0.1` only, and why Provenfit refuses requests that name any host other than localhost.

To use it from another device, put it behind a reverse proxy that asks for a login, such as Caddy or nginx with authentication. Then list the host names you reach it by:

```bash
PROVENFIT_ALLOWED_HOSTS=provenfit.example.com
```

The port mapping in `docker-compose.yml` stays on `127.0.0.1`, so run the proxy on the same computer. Do not change that address unless something else asks for a login first. [How it works](how-it-works.md#security-model) has the full security model.
