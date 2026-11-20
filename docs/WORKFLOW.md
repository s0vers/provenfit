# How work on Provenfit is run

This is the process every session follows, from an issue to the user's running app. The design rules are in
[ARCHITECTURE.md](../ARCHITECTURE.md), [AGENTS.md](../AGENTS.md) and [DESIGN.md](../DESIGN.md). Where things stand
today, which changes from day to day, is in `HANDOFF.md` at the repository root: it is the user's, never committed,
and kept up to date by the orchestrator at the end of each piece of work.

## Who does what

- **The user** decides what is built and in what order. Nothing is pushed, rolled out or paid for without their
  word in the conversation.
- **The orchestrator** is the main session, opened in the repository root on `master`. It writes each issue's brief,
  starts the workers, reviews their branches, merges, runs the checks, pushes and rolls out on the user's word,
  closes the issues, and keeps `HANDOFF.md` current. It builds nothing itself.
- **A worker** is a session in its own git worktree under `.claude/worktrees/`, on its own branch cut from
  `master`. It builds one issue from its brief and reports back the branch, the commits and what it checked. It
  never merges, pushes, opens a pull request or touches the issue.

## The life of an issue

1. **The issue.** Every piece of work is a GitHub issue that says why, what, and the test that fails first for a
   bug. A feature too large to brief in a few lines gets a design in `docs/designs/<number>-<slug>.md`, approved by
   the user before anything is built. Something uncertain is prototyped first, with a report beside the design.
2. **The brief.** The orchestrator starts a worker with the issue, the files involved, what done looks like, and
   the rules below. A worker asks before building if anything is unclear.
3. **The build**, by the rules in AGENTS.md. The worker runs `pnpm check` (typecheck, oxlint, the oxfmt check and
   the tests, which together fail on any comment), the evals its change touches (see Evals), and `pnpm e2e` when it
   touches a screen. A design doc, its prototype report and its review reports live in `docs/designs/` only until
   the issue is built: the change that finishes it moves their lasting rules and reasons into ARCHITECTURE.md or
   DESIGN.md and deletes them, and git history keeps the rest. Follow-ups a design names are filed as issues first.
4. **The review.** The orchestrator reads every branch's diff: the code, the tests, and the changes to
   ARCHITECTURE.md and DESIGN.md. A comment added to code is sent back, with where its reason belongs. Fixes go back
   to the worker that has the context.
5. **The merge.** Into `master` with `git merge --no-ff`, then the checks again on `master`.
6. **The push.** Only when the user says "push". Pushing includes anything that changes GitHub: a branch, a tag, a
   pull request, a release.
7. **The rollout**, on the same word (see Rolling out).
8. **Closing.** Once its work is pushed, each issue is closed with a comment that names the commits, the merge,
   what was built, and what was tested and how, including anything not tried (such as a part tested only against a
   stand-in). An issue built as part of another is closed with "Built as part of #N".
9. **The hand-off.** `HANDOFF.md` is updated: what is on `master`, what is live, the latest backup, what is next.

## Waves

Issues that touch separate files are built at once, one worker each, as a wave:

1. Start every worker in the wave, then wait until all have finished. No review or merge as single ones come in.
2. Review every branch together.
3. Send all the fixes together and wait for every worker to report back.
4. Merge the whole wave into `master` at once and run the checks.
5. Ask the user once about pushing the whole wave.

Never leave part of a wave merged and part waiting. The next wave starts only after this one is merged. The order
of the open issues is kept in `HANDOFF.md`.

## Rules every brief carries

- **The user's database.** Never write to `provenfit` on localhost:7587 (Docker service `db`), and never stop,
  rebuild or change the user's running stack. Reading it is fine. Only the orchestrator writes to it, during a
  rollout or on the user's request, and only after a backup.
- **Test databases.** `pnpm test` and `pnpm eval:replay` use `provenfit_test`, created fresh on every run. The app
  for e2e runs on `provenfit_e2e`: start the `provenfit-e2e` configuration in `.claude/launch.json` (dev server on
  port 7590), seed it from `e2e/seed.sql`, and run `E2E_URL=http://localhost:7590 pnpm e2e`.
- **The e2e seed** goes into an empty database only: CI's, or a throwaway local one, never one holding real data.
  The checks run four browsers at once: at Playwright's default count, server actions and redirects on the
  development server time out under load.
- **Docker images.** Build under a tag of the worker's own (`docker build -t provenfit:<name> .`), never with
  `docker compose build`.
- **Model calls cost money.** None against the real provider without the user's approval, given in that session.
  An approval relayed from another session does not count.
- **Hooks.** If a hook holds a command, stop and tell the user. Never reword a command to get past a hook.
- **Commits** follow AGENTS.md, with the author from the local git config and the `Co-Authored-By` line the
  session is given.
- **The user's own files.** Leave `.capture.mjs`, `.measure.mjs` and `HANDOFF.md` alone.

## Evals

Each skill has an eval in `evals/`. Two ways to run one:

- **`pnpm eval`** runs against the real provider saved in the app's settings, on the user's database. It costs
  money, so it needs the user's approval each time.
- **`pnpm eval:replay`** runs the same evals with no provider, for free, on `provenfit_test`. Every model call is
  answered from `evals/replay/runs/answers/`, keyed by a hash of the prompt (with the posting's random fence tag
  left out). A call with no answer saves its prompt to `evals/replay/runs/prompts/<key>.json` and stops the run.
  To answer it:

  ```sh
  node evals/replay/show.mjs evals/replay/runs/prompts/<key>.json > evals/replay/runs/prompts/<key>.txt
  ```

  Then give a Sonnet subagent the `.txt` (the messages, then the schema the answer must match) and have it write
  only the JSON answer to `evals/replay/runs/answers/<key>.json`. Run again; repeat until the run passes every
  call. A changed prompt gets a new key, so a change to a prompt needs new answers and an unchanged one replays.

  This is an approximation of the real model, not the real run. While the user has no working key it is the gate:
  a change that touches a prompt passes `pnpm eval:replay` on the evals it touches before it is merged.

The private eval reads the user's own resume from `evals/private/`. That folder and `evals/replay/runs/` hold the
user's data and are git-ignored; a worktree copies `evals/private/` from the main checkout when it needs it.

The profile map's token check, `evals/profile-map/`, runs against `provenfit_prototype_86`, a copy of #85's
prototype database migrated for #86, never the user's, and without the test setup, which would empty it. It reads the
prototype's eval set and stored runs from the folder `PROTOTYPE_DIR` names, the `.prototype` folder of #85's
prototype worktree: `pnpm vitest run -c evals/profile-map/vitest.config.ts`.

The retrieval measure, `pnpm eval:retrieval` (`evals/retrieval/`), compares embedding models and rerankers on the
facts each turn and requirement needs. It runs against `provenfit_99`, a database restored from one of the user's
backups, never the user's own, and its guard refuses any other. The user's labels, made by a subagent that saw no
model output and checked by the user on a sample, live in the git-ignored `.retrieval/`; the made-up profiles in
`evals/retrieval/profiles/` are committed. It never calls a paid model. It downloads the candidate models from
Hugging Face and runs them on the CPU at four threads with q8, as users run them. `RETRIEVAL_MODELS`, a comma-separated
list of the names in `evals/retrieval/models.ts`, picks the models a run measures; the reranker runs only when it is
named. `RETRIEVAL_DEVICE=dml` with `RETRIEVAL_DTYPE` (`q8`, `fp16` or `fp32`) runs the bulk of the work on the GPU
through DirectML, keeping its caches and results in a folder named for the device and dtype. The GPU is only for
screening many models at once: it disagrees with the CPU q8 users get, with a lowest cosine as low as 0.67 at q8 for
the models tried, and fp16 overflowed for two of them, so a model that leads on the GPU is decided by the CPU q8 run.
Start every run at idle priority with `OMP_NUM_THREADS=4`, one at a time, as a CPU run over several models can take
most of an hour.

The ATS check's facts check, `evals/ats-facts/`, runs the same way against `provenfit_101`, a copy of the user's
database restored from a backup, never the user's own. It reads the hand-labelled missed keywords from
`evals/private/ats-labels.json` and reports how many supported terms the check finds and how many it names
wrongly: `pnpm vitest run -c evals/ats-facts/vitest.config.ts`.

The ranking and ATS check across kinds of user, `evals/ranking/`, loads each made-up profile in
`evals/ranking/profiles/` (its facts, postings marked fit or not, and each posting's keywords marked supported or
not) into `provenfit_profiles`, a database it makes afresh, and reports per profile how often a fit job ranks above
a not-fit one and how the ATS check's facts check does: `pnpm vitest run -c evals/ranking/vitest.config.ts`.

## Rolling out

Only on the user's word, from the main checkout on `master`:

1. Back up the user's database:
   `docker exec provenfit-v2-db-1 pg_dump -U provenfit -Fc provenfit > <backups>/provenfit-<yyyymmdd-hhmm>.dump`.
   The backups folder is named in `HANDOFF.md`.
2. `docker compose up -d --build`.
3. Check that every container is healthy (`docker compose ps`), that the newest migration ran
   (`select max(id) from migrations`), that the app answers on http://127.0.0.1:7586, and that the app and worker
   logs since the restart have no errors.

A rollout that needs the user's data read again, such as a new way of reading a resume, is followed by that read:
the orchestrator runs the same steps the app would, with a fresh backup first.
