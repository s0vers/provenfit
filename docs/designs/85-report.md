# Report: a profile map that decides what retrieval sends

GitHub issue: s0vers/provenfit#85. Plan: [85-prototype-a-profile-map-that-decides-what-retrieva.md](85-prototype-a-profile-map-that-decides-what-retrieva.md).
Measured on 14 Nov 2026 on a frozen copy of the user's database: 111 facts (87 `github`, 24 `resume`), 881 jobs.

## Recommendation for #86

**Ship routing in the fill shape, at today's fact counts: 6 chat facts, 4 per requirement, 40 for the writers.**
The map's facts go first and today's `retrieve` fills the rest. On the held-out half, it gets more of the needed
facts to the model for about the same tokens: chat input is 11% higher, a tie by its range, and reviews and resumes are 3% and 6% lower. Reviews are offered 56% of their proofs instead of 40%, and the
chat 83% of its needed facts instead of 76%. Answers grade as a tie. It does not save tokens, and nothing else
measured here does either, beyond the two cheap fixes.

The replace shape is rejected: its chat answers are worse. Bigger caps (12, 6, 60) find more facts but cost 26% to
31% more input, so they are noted as an option and not recommended. The no-model build stands: the fast-tier build
is only 3 points ahead on nodes.

**These numbers use agent-written labels the user has not checked yet.** A corrected label set regrades every
number below in code, from the stored runs, with no new spend (`analyze.run.ts`, `map.run.ts`, `offline.run.ts`).
Only the grade-answer verdicts were made with today's labels.

## Checklist

1. [Routing: go, fill at 6, 4 and 40 facts](#1-routing-go-or-no-go-and-its-shape)
2. [Which techniques ship](#2-which-techniques-ship)
3. [Routing settings](#3-routing-settings)
4. [The no-model build](#4-the-no-model-build)
5. [The gap to the fast-tier build: 3 points, no question for the user](#5-the-gap-to-the-fast-tier-build)
6. [The optional model layer: does not earn a place](#6-the-optional-model-layer)
7. [Rebuild time: 115 ms, 830 ms at five times the facts](#7-rebuild-time)
8. [The chat baseline for #86](#8-the-chat-baseline-for-86)
9. [The tool list: unchanged](#9-the-tool-list)
10. [Earlier answers and cross-chat reuse: dropped](#10-earlier-answers-and-cross-chat-reuse)
11. [Cheap fixes: both ship, issue text below](#11-cheap-fixes)

## How it was measured

- **The copy.** `provenfit` was copied into `provenfit_prototype` by `pg_dump` into `psql` and brought to migration 0017. The live database was only read. Before and after, it held 37 `model_calls` (newest 13 Nov 15:30 UTC), 111
  chunks, 32 documents, 37 messages and 9 migrations.
- **The user's data had no stored review and one thread.** Requirement lists were written from posting text by a
  fresh agent session, with the requirement reader's rules, and filtered by `ungrounded` in code. Cross-chat reuse
  could not be measured.
- **The eval set.** 12 scripted conversations with 52 turns, 8 postings with 62 requirements, resumes for 4 of them.
  Two fresh agent sessions wrote the scripts and the labels before any map code existed. Conversations and postings
  are split in half by id. Choices were made on the fit half; the numbers below are the held-out half (26 turns, 4
  postings, 18 proven requirements, 2 resumes) unless they say otherwise.
- **Duplicates.** 11 pairs of facts say the same thing (a portfolio page repeats the resume). Either copy arriving
  counts as the fact arriving.
- **Runs.** Every paid configuration ran 3 times. Figures are the median, with the range in brackets. A difference
  smaller than the range, or of one fact per turn or requirement, is a tie, and a technique that ties does not ship.
- **Spend.** $17.33 in all, under the $30 cap, summed only over the copy's prototype tasks. One run is $1.10 to
  $1.40. Baseline run 1 was lost once to the one-hour test timeout ($0.50); after that each finished turn was saved.

## The gate

On the fit half of baseline run 1: **S = 11.8%** of input characters are facts, under the 15% bar, and **C = 56.7%**
of needed facts arrive (chat 71.9%, review 56.7%, resume 70.8%), under the 90% bar. **The gate passes on C.** S is a
floor: it converts tokens to characters at 6.4 characters a token, measured from the first round, and that count
includes the tool list as this code writes it, which is longer than what is sent.

## 1. Routing, go or no-go, and its shape

Held-out half, 3 runs each. Input is tokens a chat turn, tokens a review, and tokens a resume with its claim check.

| Configuration                          | Chat input          | Chat needed facts | Review input        | Proofs offered | Wrong proofs | Resume input          | Resume needed facts | Answers right of 26 |
| -------------------------------------- | ------------------- | ----------------- | ------------------- | -------------- | ------------ | --------------------- | ------------------- | ------------------- |
| Today (6, 4, 40)                       | 4,429 [4,263-4,857] | 75.9% [70.4-79.6] | 2,835               | 40%            | 2 [2-3]      | 9,296 [8,542-9,863]   | 77.8%               | 23 [22-23]          |
| **Fill 6, 4, 40**                      | 4,925 [4,433-5,488] | 83.3% [79.6-83.3] | 2,747 [2,417-2,747] | 56%            | 1            | 8,700 [8,671-9,007]   | 81.5%               | 22 [20-23]          |
| Fill 12, 6, 60                         | 5,580 [4,996-5,632] | 85.2% [83.3-90.7] | 3,702               | 72%            | 2 [1-2]      | 10,069 [9,451-11,376] | 88.9%               | 22 [21-23]          |
| Replace 3,000, 1,000, 8,000 characters | 4,762 [4,445-5,011] | 85.2% [77.8-88.9] | 2,799               | 68%            | 1 [1-2]      | 9,764 [9,638-10,017]  | 81.5%               | 19 [19-21]          |

- **Fill at today's counts** sends the same number of facts. Chat input is 11% higher but within the ranges' overlap, a tie; review input
  is 3% lower and resume input 6% lower. Chat needed facts rise 7.4 points and review proofs 16 points, with fewer
  wrong proofs. Answers tie. On the fit half it was chosen for the same reason: chat 84.2% against 71.9%.
- **Replace** finds as many facts, but its answers are worse: 19 right of 26 against 23, with 6 unsupported claims
  against 3. Sending only the routed facts leaves the model without the general facts it leans on.
- **Bigger caps** find the most (review 72%, resume 89%) but cost 26% more chat input and 31% more review input. The
  user asked for fewer, more precise facts, so this is not recommended.

The answer to the plan's question: after the cheap fixes, routing saves no tokens on this profile. It gets the
needed facts to the model more often at the same size.

## 2. Which techniques ship

Graded in code on the held-out half, adding each to the replace shape at 3,000 characters (`map.run.ts`).

| Technique                            | Ships                | Measured                                                            | Main risk, and the number that would show it                                   |
| ------------------------------------ | -------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1 Routing                            | Yes, as fill         | Needed facts: chat +7, review +16, resume +4 points                 | A routed node whose facts are not the ones needed. Wrong routes, 0 of 26 today |
| 2 Fallback                           | Yes, built into fill | Replace without it: 43% of needed facts; with it: 63%               | None in fill, which always fills from `retrieve`                               |
| 3 Gists past the cap                 | No                   | No change in needed facts at any cap                                | A tie                                                                          |
| 4 Summary for broad questions        | No                   | Not run with the model; the summaries cost a model call per rebuild | Untested                                                                       |
| 5 Skipping facts on control messages | No                   | 7% fewer fact characters, under 1% of input                         | A tie on tokens                                                                |
| 6 Follow-ups keep their subject      | No                   | Needed facts fall 2 to 9 points, 2 wrong routes                     | Loses recall                                                                   |
| 7 Outline and `recall`               | No                   | Not built; the outline is 903 characters                            | Untested                                                                       |

## 3. Routing settings

- **Shape and cap:** fill, capped in facts: 6 for chat, 4 per requirement, 40 for the resume and cover letter, 80
  for the CV. Neighbours are not added: in reviews they added characters and no proofs (68% with or without, at
  1,000 characters).
- **Fallback:** today's `retrieve`, which fill uses for everything the map does not supply.
- **Order:** facts named by the most matched nodes first, then by `retrieve`'s rank.
- **Common words:** 35 of the 251 names on the list are flagged, among them Go, Rust, Swift, React, Next.js,
  Express, REST, Spring and Bun. Such a name routes only with its capital and not as a sentence's first word, or
  through a spelling that is not a word ("golang", "Next.js"). None of the 18 no-fact turns, which include "go
  ahead" and "react to this", routed anywhere. #86's common-word section should follow this rule.

## 4. The no-model build

- **Node kinds:** skill, tool, project, role, certification, personal detail. **Edge kinds:** a project or role
  uses a tool or skill; a certification covers a skill.
- **The list:** `lib/jobs/technologies.ts`, 251 entries in 11 categories, written by hand from job-posting
  vocabulary, each with its category, spellings and common-word flag. It is this project's own text, under its MIT
  licence. Seeding languages from GitHub Linguist was not needed. Discovery (capitalised words two or more facts
  name that the list lacks) is run once when the list is written, never at build time.
- **Projects:** a `github` document is a project, its facts are the document's chunks, its name is the short
  repository name, and `owner/repo` is a spelling made by rule. Generic names (site, app, portfolio) route only as
  written.
- **Roles:** "Title at Company" in a `resume` fact, the title ending in a job-title word. **Certifications:** list
  entries in the Credentials category. **Personal details:** years of experience, spoken languages and work
  eligibility, by fixed patterns over `resume` and `other` facts, since the copy has no `profile` facts. Only years
  of experience was found, so the other two are untested on this profile.
- **The key** user edits attach to: the lowercased name. Two rebuilds are identical, and five fact changes (a
  rename, a retired only fact, a new tool, an existing tool, a dropped tool) changed 15 nodes' fact links, none
  outside the facts touched. 4 gists changed with them.
- **Node recall:** 63.5% of labelled nodes (tools 43/62, skills 8/28, projects 26/30, roles 2/3). Skills are the
  gap: the labels name practices ("real-time messaging") the list does not hold. 19.4% of the build's nodes have no
  label. One fact names no node and is reachable only through the fallback.
- **The four title spellings in `lib/jobs/titles.ts` stay where they are.** Moving them into this list would make
  "dev" route in chat.

## 5. The gap to the fast-tier build

The fast-tier build (`map-nodes`, batches of 20 facts) finds **66.7% [65.9-67.5]** of labelled nodes against the
no-model build's **63.5%**, 3.2 points. It finds more tools (53 to 55 of 62) and fewer skills (6) and projects (21 to
22). It costs under half a cent and takes about 10 minutes through the user's gateway. The gap is under 10 points,
so nothing goes to the user. Needed facts were not measured on the fast-tier map, since node recall already settles
it.

## 6. The optional model layer

`map-summary` costs $0.012 [0.0115-0.0136] and takes 41 s [35-46] a rebuild. `ungrounded` dropped 1, 0 and 0
sentences. It was not run against broad questions, so it shows no gain and does not earn a place. Gists need no
model: each is one of its node's facts, copied.

## 7. Rebuild time

115 ms on the 111 facts, 830 ms on five times as many (median of 7 and 5). A rebuild can run inline wherever facts
change, as `rankJobs()` does today. At five times the facts it is too slow for #86's 200 ms on-read budget, so the
map is rebuilt when facts change and read from what was stored.

## 8. The chat baseline for #86

The configuration that ships, fill at 6, 4 and 40: **4,925 input tokens a chat turn [4,433-5,488]**, held-out half,
3 runs. Today's code: 4,429 [4,263-4,857]. Reproduce on the branch with
`pnpm vitest run --mode prototype evals/profile-map/online.run.ts` (the cap file names the runs), then
`pnpm vitest run --mode prototype evals/profile-map/analyze.run.ts`.

## 9. The tool list

Neither changes. `recall` was not built, and `retrieve` stays, so the 22-callable cap in `test/prompt-size.test.ts`
holds.

## 10. Earlier answers and cross-chat reuse

- **Earlier answers: dropped.** By local embedding similarity, at 0.75 one of the five labelled repeats is found and
  nothing else is offered; at 0.70 two are found and one wrong answer is offered. That is too weak to pay for, so no
  paid run was made. Five repeats are too few to fit a threshold, so this is indicative.
- **Cross-chat reuse: not measured.** The user's data holds one thread, so no `fetch_page` input can recur across
  threads. Nothing is built; it can be measured again once there are several chats.

## 11. Cheap fixes

Both met the bar on their part of the eval set, 3 runs each.

| Fix                                        | Input before        | Input after         | Cut   | Quality                                                                                       |
| ------------------------------------------ | ------------------- | ------------------- | ----- | --------------------------------------------------------------------------------------------- |
| A review lists each offered fact once      | 2,835               | 2,548               | 10.1% | Proven 13 and 13; wrong proofs 2 [2-3] and 2 [2-3]: a tie                                     |
| The claim check lists each cited fact once | 9,296 [8,542-9,863] | 7,806 [7,635-8,022] | 16.0% | Lines kept 39 [30-48] and 28 [23-36]; removed 14 [4-15] and 5 [4-9]: within the ranges, a tie |

Tuning the fixed limits is not a cheap fix: no smaller limit ties today's on needed facts (chat at 6 finds 44% of
needed facts up front, at 12 finds 65%). The history fix was dropped: scripted turns are too short for it to take
effect. The cache mark was not measured: the user has no direct provider key, and through the gateway it saves
nothing by design.

**Issue text for the user to file:**

> **Send each fact once in reviews and claim checks**
>
> A review offers each requirement its closest facts, and the same fact is often offered for several of them, so it
> is sent several times. The claim check does the same for a fact several lines cite. List each fact once, labelled,
> and have each requirement or line name the labels it was offered or cites. Measured in #85: review input falls
> 10%, resume and claim-check input 16%, with proofs and kept lines unchanged. The prototype branch has both, behind
> a `once` switch on `judgeRequirements` and `checkClaims`; the change is to make it the only behaviour.

## Follow-ups found on the way

- **A gateway notice in another language.** The user's gateway once answered with its "temporary problem, resend"
  notice in Vietnamese. `isNotice` in `lib/ai/generate.ts` knows only the English wording, so that notice arriving
  as an ordinary reply would be shown to the user as the agent's answer.
- **The label check.** The user's blind check of 30 labels is pending. If it changes more than 2 of one kind, that
  kind is relabelled and the numbers above are regraded in code.

## What is kept

The branch with every script, and in its git-ignored `.prototype/`: the snapshot, a `pg_dump` of the copy, the eval
set, labels, results and every run's records. `provenfit_prototype` is kept until #86 has measured.
`no-personal-data.run.ts` passed on the branch and on master before this report was committed.
