# Round 2, Stage 7: Critic Review report

**Target:** `docs/designs/87-prototype-a-turn-as-visible-steps-that-can-resume.md` as revised, FeatureRange lines 1-176.

**Reviewers:**

| Reviewer         | Standard              | Status    |
| ---------------- | --------------------- | --------- |
| `egm-design`     | feature-spec-standard | completed |
| `egm-structural` | feature-spec-standard | completed |
| `egm-style`      | its persona's rules   | completed |

Each reviewer was spawned directly and ran one round. They were told the author's settled decisions.

**Totals:** 1 Blocker, 14 Major, 32 Nit, before deduplication.

## Design Critic (DC2)

The spec has every section the standard asks for, and its "Today" section matches the code. The reviewer could not verify the SDK claims about thinking `display` and the beta header (L13, L42-44). The opening check covers them.

- **DC2-1 🔴 Blocker: restoring the dump wipes the spend cap's own record (L111, 119, 121-131, 170).**
  - **Problem:** every restore deletes earlier runs' `model_calls` rows, so the only money guard resets to the warm-up figure after the first restore.
  - **Fix:** keep the spend ledger outside the restored database, and say so in the spec.
  - **Note:** this is the same finding as ZO2-B1.
- **DC2-2 🟡 Major: the three ways back cannot all start from the same failure (L60-68, 126, 129).**
  - **Problem:** each way back changes the state the next one starts from. Re-run deletes the failed turn's messages. Carry on and from here add messages and store results.
  - **Fix:** dump right after the failure and restore before each way back, or pay for the failure three times. Either way, include that cost in the estimate.
- **DC2-3 🟡 Major: the warm dump hides the saving that "from here" exists to deliver (L16, 111, 126, 143).**
  - **Problem:** with the review and resume already stored, `review_job` (Opus) and `build_resume` are nearly free on all three ways back. Re-run and from here then differ only in chat rounds and in `find_jobs`/`pick_jobs`. The killed skill may already be served from storage.
  - **Second problem:** L143's "costs less" does not say whether skill cost counts.
  - **Fix:** use a dump without the resumed job's review and document, or report with and without skill cost and name which one the rule uses.
- **DC2-4 🟡 Major: several measures cannot be read from the named sources (L98-106; generate.ts L297-321).**
  - **Problem:** `converse` writes one row per call, with usage summed over all its rounds. That causes four gaps:
    - Rounds, and the rounds `plan` took, are not in `model_calls`.
    - Note tokens cannot be split from reply tokens.
    - One turn can write two chat rows, because of the retries in reply.ts L245-268.
    - A failed turn's cost is partly a `roughTokens` estimate.
  - **Fix:** say how rounds and note tokens are counted: per-step usage from `finish-step`, text length, or stored message counts.
- **DC2-5 🟡 Major: the decision rules sit inside the noise of one run per cell (L139-142, 175).**
  - **Problem:** one round more or less on a five-round flagship changes cost by about 20%, which is more than the 15% thresholds.
  - **Problem:** "D shows something C does not" has no criterion.
  - **Fix:** compare cost per round or round counts, or run the flagship 2-3 times on the compared cells. Define the D-vs-C test, for example "the user can name an item the plan showed before it ran".
- **DC2-6 🟡 Major: the opening check's database and cost basis are not stated (L40, 46, 119, 123-124, 170).**
  - **Problem:** its flagship turn runs before the prototype database exists, so it may write to the user's data. Its cold skill cost overstates the chat estimate it replaces.
  - **Problem:** "one short call per setting" cannot show text between two tool calls unless the prompt forces two calls.
- **DC2-7 🟡 Major: no key for matching skill calls, and notes have no place in skill rounds (L54, 58; reply.ts L166-178, 209-219).**
  - **Problem:** the skill result is stored without its input, so a new skill call has nothing to match against.
  - **Problem:** skill rounds and the final round have no tool message to hold a note.
  - **Problem:** `onReasoning` gets the whole reasoning so far, so notes must be split on `start-step`/`finish-step`. The spec does not say so.
- **DC2-8 🟢 Nit (L14, 54, 76):** answering `fetch_page` from storage returns the 2,000-character cut. This is a confound for conversation 5.
- **DC2-9 🟢 Nit (L54, 75, 167-175):** replaying stored page text brings text that could carry prompt injection back into later turns. Today `[used fetch_page]` keeps it out. List this as a risk for #88.
- **DC2-10 🟢 Nit (L114):** `test/prompt-size.test.ts` also caps instructions plus descriptions at 6,500 characters. `plan` may break that limit, not only the 22-tool count.
- **DC2-11 🟢 Nit (L68):** an error thrown inside a tool's `execute` usually goes back to the model as a tool error and the loop keeps going. Inject the failure at the next model request so the turn really ends.
- **DC2-12 🟢 Nit (L54; reply.ts L13):** the kept messages count toward `remembered = 20`, so a long failed turn can push earlier context out of the window.
- **DC2-13 🟢 Nit (L119; prices.ts L51-52):** the cap is priced at list prices, not at what the gateway charges.
- **DC2-14 🟢 Nit (L16):** `dropLastReply` also keeps the `import_document` card for an attached file and the `daily_search` report.
- **DC2-15 🟢 Nit (L170-171):** make sure no worker runs against the prototype database.
- **DC2-16 🟢 Nit (L72):** the ten-turn history conversation is not scripted, and its skill spend is not estimated.

## Structural (ST2)

Every section the standard asks for is present under the project's own names. Heading levels never skip. The anchors and relative links resolve. 3 Major, 6 Nit.

- **ST2-1 🟡 Major (L159-161 vs 237-239):**
  - **Problem:** "Not doing" says the Go wait moves to #88, while Follow-ups gives it its own issue, #104. Readers cannot tell which issue owns it.
  - **Problem:** the `tasks.trace` and caching-provider entries do not link #106 and #105.
  - **Fix:** name the owning issue on each "Not doing" line.
- **ST2-2 🟡 Major (L140-144 vs 98-107):**
  - **Problem:** no measure records plan items against the calls actually made, which "every item it named was called or dropped" needs.
  - **Problem:** "D shows something C does not" (L142) and "finds they say what the turn is doing" (L141) are judgements, and the spec does not say who makes them or how they are recorded.
  - **Effect:** L220 promises a number behind every rule, and these three conditions have none.
- **ST2-3 🟡 Major (L70-77):** "History between messages" is filed under Resume, but it is a separate experiment with its own conversation, rule and run step. Move it under a heading of its own.
- **ST2-4 🟢 Nit (L34-46):** the opening check is an H3, while the plan tool and notes it serves are bold paragraphs.
- **ST2-5 🟢 Nit (L117-131):** the run order sits under Spend. Give it an H3 "Run order".
- **ST2-6 🟢 Nit (L133-135, 174):** the privacy rule appears twice, once under Measured.
- **ST2-7 🟢 Nit (L44, 50, 152-160):** the rejected designs (`tasks.trace`, `summarized`) are argued outside "Considered, not tested".
- **ST2-8 🟢 Nit (L146-150):** Done when leaves out the history result and the opening check result, which the check table and the recommendation both rely on.
- **ST2-9 🟢 Nit (L167):** the heading "Risks" does not match the series. "Risks and limits" would.

## Style (SY2)

The tone is dry and factual. The reviewer verified `maxRounds`, `keptChars`, the 20/1,200 history cuts, the brackets and the $2 per million price for Sonnet 5.5. 6 Major, 11 Nit.

- **SY2-1 🟡 Major (L13):**
  - **Problem:** the default is documented "from Opus 4.7 on", but the chat runs on Sonnet 5.5.
  - **Problem:** "comes back empty" contradicts "whatever does arrive".
  - **Fix:** say whether this was observed, or soften it to "is expected to be empty".
- **SY2-2 🟡 Major (L46, 119):** the spend estimate does not follow from its inputs.
  - 10k-40k input tokens at $2 per million is $0.02-0.08, not $0.05-0.10.
  - The warm-up figure has no basis.
  - The cap is on a list-price estimate, not on what is billed.
  - L46 does not say which estimate it replaces.
  - L119 repeats L46.
- **SY2-3 🟡 Major (L62 vs 126, 129):** "each … on cells A and B" claims more than the run order runs.
  - The killed process skips re-run.
  - Conversation 5 runs only on A.
  - B gets only one error.
- **SY2-4 🟡 Major (L141):** the notes judgement has no recorded form. The 15% comparison pairs (C vs A, D vs B) are not named.
- **SY2-5 🟡 Major (L142):** "D shows something C does not" names nothing that can be observed.
- **SY2-6 🟡 Major (L143):**
  - **Problem:** "build no new path" and "showing tool output is what #88 keeps" can both hold at once, and then they conflict.
  - **Fix:** state which wins.
- **SY2-7 🟢 Nit (L3):** "built one after another in that order" says the order twice.
- **SY2-8 🟢 Nit (L7):** "Better" has no antecedent.
- **SY2-9 🟢 Nit (L44):** "longer than a note" is untested.
- **SY2-10 🟢 Nit (L50):** "those two" is ambiguous.
- **SY2-11 🟢 Nit (L54):** say that stored output is cut to 2,000 characters.
- **SY2-12 🟢 Nit (L68):** N is undefined.
- **SY2-13 🟢 Nit (L72):** "never reads its prompt cache back" has no cited source, for example `cacheReadTokens` = 0.
- **SY2-14 🟢 Nit (L100, 111):** "(calls are recorded by name)" is cryptic and repeats L111.
- **SY2-15 🟢 Nit (L111, 113, 114):** "almost free" is vague. "About five" has no source. "On purpose" is filler.
- **SY2-16 🟢 Nit (L40):** "one short call per setting" should name the prompt or the minimum number of rounds.
- **SY2-17 🟢 Nit (L169-175):** five of the seven risks repeat earlier sections. Keep only the new ones, or make the rest pointers.
