> **Reference only.** This is Provenfit v1. Version 2 is being rewritten in the folder above; see [../ARCHITECTURE.md](../ARCHITECTURE.md). Run every command on this page from inside `v1/`.

# Provenfit

Provenfit helps you find jobs you actually fit, and shows you why.

You give it your resume. It searches thousands of company job boards and a few public ones for open postings, ranks every one you could take, and checks the best of them requirement by requirement against your own experience. For every requirement it says you meet, it shows the line from your background that proves it. For any match you pick, it writes a cover letter and a resume tailored to that job. Turn on the daily search and it looks again every day, shows you only postings you have not seen, and can send a phone or desktop notification when it finds new matches.

Provenfit runs on your own computer. Your resume and everything it writes stay there. It is free and open source.

Here is a [sample tailored resume](docs/samples/sample-resume.pdf) and [cover letter](docs/samples/sample-cover-letter.pdf) it wrote for a made-up person.

## What you need

- **Docker Desktop.** A free app that runs Provenfit in its own box on your computer. [Download it here](https://docs.docker.com/get-docker/) and open it once. Docker is the supported way to run Provenfit; running it with Node.js directly is for development, and [CONTRIBUTING.md](CONTRIBUTING.md) covers it.
- **An AI key**, from one of these:
  - Anthropic, at [console.anthropic.com](https://console.anthropic.com)
  - OpenAI, at [platform.openai.com](https://platform.openai.com)
  - Google, at [aistudio.google.com](https://aistudio.google.com)

  Or a model running on your own computer with Ollama or LM Studio. [configuration.md](docs/configuration.md#using-a-local-model) shows how.

**What it costs.** Provenfit is free. The AI provider charges you for each call. On Anthropic, a search costs about $0.60 to $0.70, most of it the 12 postings it reviews in depth, and a written application about $0.10 to $0.20. A posting reviewed once is not paid for again until your details change. A local model costs nothing, but it cannot search the web, so it uses the job boards only.

## Set it up

You type a few commands in a terminal. That is the Terminal app on a Mac, or PowerShell on Windows.

1. **Download Provenfit.** Run `git clone https://github.com/s0vers/provenfit.git`, then `cd provenfit`. If you do not have git, click **Code**, then **Download ZIP** on this page, unzip it, and open a terminal in that folder.
2. **Make your settings file.** Run `cp .env.example .env`. This copies the example settings into a file called `.env`.
3. **Add your key.** Open `.env` in a text editor (`notepad .env` on Windows, `open -e .env` on a Mac). Paste your key after the matching name, for example `ANTHROPIC_API_KEY=sk-ant-...`. You only need one. If you skip this step, Provenfit's first page says the key is missing and where it goes.
4. **Set your time zone.** In the same file, change `TZ=UTC` to your time zone, such as `TZ=Europe/Berlin` or `TZ=America/New_York`. The times Provenfit shows for the daily search then match your clock. Save the file.
5. **Start Provenfit.** Run `docker compose up -d`. This starts three parts: the app, a worker that runs the daily search and reads the company job boards in the background, and the database. The first start takes a while, because Docker builds Provenfit and downloads a 130 MB model that reads text on your computer.
6. **Open it** at http://localhost:7586.
7. **Optional: get a Windows notification.** Run `powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Install` once. Windows then shows a notification when the daily search finds new matches or fails, and clicking it opens that search in your browser. Nothing stays open on your screen.

## First steps in the app

1. Go to **User information** and choose **Add a resume or notes**. Upload your resume (PDF, Markdown, or plain text) and any notes about yourself.
2. Set your preferences on the same page with **Edit**, such as the roles you want, your seniority, and where you can work.
3. Open **Find jobs** and run a search. Provenfit shows each stage as it works, then lists every posting open to you. The best of them show a fit score and the reasons behind it. Any other posting has a **Review** button.
4. Open a match you like and choose **Write application** for a tailored cover letter and resume.
5. Turn on **Repeat daily** in the search settings. Provenfit runs that search once a day and shows only jobs you have not seen.

A search, an upload, and a written application keep running if you leave the page. The sidebar shows what is running. Each one has a **Cancel** button on its own page.

To keep your details current, tell the chat on the **User information** page what changed, like "I left Acme in March". It updates just that fact and shows you the change.

**Phone notifications, on any system.** Provenfit can send a notification to your phone through [ntfy](https://ntfy.sh), a free app. Add a line like `NOTIFY_URL=https://ntfy.sh/your-secret-topic` to `.env`, run `docker compose up -d` again, and subscribe to the same topic in the ntfy app. Pick a topic name nobody would guess, because anyone who knows it can read the notifications.

## Everyday use

Provenfit keeps running in the background whenever Docker Desktop is open. It starts again on its own when Docker Desktop starts. Run these commands from the Provenfit folder:

| To do this                     | Run                                             |
| ------------------------------ | ----------------------------------------------- |
| Stop Provenfit                 | `docker compose down`                           |
| Start it again                 | `docker compose up -d`                          |
| Update to the newest version   | `git pull`, then `docker compose up -d --build` |
| Delete all your Provenfit data | `docker compose down -v`                        |

Stopping and updating keep your data. Only `docker compose down -v` deletes it. If you downloaded the ZIP, update by unzipping the new ZIP over the old folder, which keeps your `.env`, and running `docker compose up -d --build`.

**Ports.** Provenfit opens on port 7586 and its database on 7587. These numbers were picked so they do not clash with other development servers you may run. To use different ones, set `PROVENFIT_PORT` and `DB_PORT` in `.env`. The app's log still says it is ready on 7586, because that is the port inside its container; open the port you set.

## Privacy

Your resume, your notes, the jobs you have seen, and everything Provenfit writes stay on your computer, in Provenfit's own database. Provenfit sends your resume and notes to the AI provider you chose, so the AI can read them, and to nobody else. With a local model, they never leave your computer. Job boards only see your search words. The provider's web search sees your search words and your country.

## Good to know

- **There are no accounts or passwords.** Anyone who can open Provenfit can see your data. That is why it only answers on your own computer. Keep it that way, or read [configuration.md](docs/configuration.md#running-behind-a-reverse-proxy) first.
- **Read every cover letter before you send it.** Provenfit checks each claim against your background, but the check is done by an AI and can miss things.
- **Provenfit does not apply for you.** It finds jobs and writes drafts. You send them.
- **Some job sites hide their postings**, LinkedIn among them. Paste the posting's text into **Tailor for a job you found** on the Applications page instead of the link.
- **Most public job boards list only remote jobs.** The company job boards and web search, if your provider has it, also find jobs near you. Regional boards, which list jobs in one country, are off until you tick them under **Job boards** in the search settings.

## If something goes wrong

- **The first page says something is missing.** It also says how to fix it, usually a line to add to `.env`. Fix it, then run `docker compose up -d`.
- **"Port is already allocated" or "address already in use".** Another program uses port 7586. Set `PROVENFIT_PORT=7600`, or any other free number, in `.env`, run `docker compose up -d`, and open that port instead.
- **Anything else.** Run `docker compose logs app` to see what Provenfit printed, or `docker compose logs worker` for the daily search. Include it if you [open an issue](https://github.com/s0vers/provenfit/issues).

## Learn more

- [How it works](docs/how-it-works.md) explains the search, the checks, and the numbers behind them.
- [Architecture](docs/architecture.md) is a short map of the code for contributors.
- [Configuration](docs/configuration.md) lists every setting and covers local models and notifications.
- [Contributing](CONTRIBUTING.md) covers running Provenfit from source and sending changes.
- [Security](SECURITY.md) says how to report a vulnerability.

## License

[MIT](LICENSE). The parts it builds on, such as the embedding model and fonts, keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
