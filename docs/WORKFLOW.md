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
   Then **use it**: a production build on a copy of the user's database (`pg_dump` of `provenfit` restored into a
   database of its own, never the live one), driven in a browser the way the user would use it. Every flow the
   wave touched is clicked through from start to finish, with the real model when it calls one. Every result a
   person would read, such as a written resume, a reply or a list, is read and judged as the user would judge it.
   For each step the report says what a user would expect and what happened. A difference from the user's
   expectation is flagged to the user, even when the code matches ARCHITECTURE.md. `pnpm check`, `pnpm e2e` and
   the evals are the floor, not this step. A worker that touches a screen or a model call does the same before it
   reports done.
6. **The push.** Only when the user says "push". Pushing includes anything that changes GitHub: a branch, a tag, a
   pull request, a release.
7. **The rollout**, on the same word (see Rolling out).
8. **Closing.** Once its work is pushed, each issue is closed with a comment that names the commits, the merge,
   what was built, and what was tested and how, including anything not tried (such as a part tested only against a
   stand-in). It also says what was seen when the feature was used through the app after the merge. An issue no
   one has used that way stays open. An issue built as part of another is closed with "Built as part of #N".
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
  port 7590), seed it from `e2e/seed.sql`, and run `E2E_URL=http://localhost:7590 pnpm e2e`. CI runs the same checks
  against the production build it has just made (`pnpm start`), which is what the image runs and is lighter on its
  two CPUs than the development server; to check as CI does, build and start `next start --port 7590` on
  `provenfit_e2e` instead.
- **The e2e seed** goes into an empty database only: CI's, or a throwaway local one, never one holding real data.
  The checks run a browser for every two CPUs, as Playwright does by default, and never more than four: at its
  default count on a 20-core machine, server actions and redirects on the development server time out under load,
  and GitHub's runner, with two CPUs, runs one, since four there timed out on every run.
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

The retrieval measure, `pnpm eval:retrieval` (`evals/retrieval/`), grades learning from use: it replays the earlier
turns of the made-up profiles in `evals/retrieval/profiles/` as use, accepts what that proposes, and reports the
needed facts sent on the later turns, in `.retrieval/results/use.json`. It runs on the CPU at four threads with
q8, as users run it, asks no model, and recreates `provenfit_100`, a database of its own, refusing any other.
`pnpm eval:retrieval-cases` reads the proofs the user corrected from the database `RETRIEVAL_CASES_FROM` names,
a copy restored from one of their backups, and only reads it: it writes them to `.retrieval/cases.json` and
says how many still send the wrong fact and how many send the right one. `.retrieval/` holds the user's facts,
so it is git-ignored.

The private eval reads the user's own resume from `evals/private/`. That folder and `evals/replay/runs/` hold the
user's data and are git-ignored; a worktree copies `evals/private/` from the main checkout when it needs it.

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
