# Round 2, Stage 7: Critic Review — design #84

Target: revised design, FeatureRange lines 1-143. Reviewers: `egm-design` (completed, feature-spec standard), `egm-structural` (completed, feature-spec standard), `egm-style` (completed). One round; review only. Settled decisions were passed as settled.

Orchestrator spot-checks: design #82 line 76 confirms every action that starts work goes through one helper that starts `nameThread` (R2-DC-2); `app/actions.ts:350-359` confirms `retryReply` re-runs `reply`, not a skill (R2-DC-5); `app/profile/page.tsx:17-21` groups non-user facts by `document.id` (R2-DC-1).

## Part 1: Design Critic (`egm-design`)

Verdict: no Blockers; five Majors need revision before implementation. The spec now meets the standard's structure (problem, goals and non-goals, architecture, alternatives with reasons, risks). No settled decision is challenged.

### 🟡 R2-DC-1. Facts are not actually grouped under the link's address

Lines 29, 48, 81; Done when 4, 6. The Profile page groups by `document.id` (`app/profile/page.tsx:19`); documents dedupe by content hash whatever their name (`ingest.ts:44-45`; `import-document.ts:86-96` returns before naming). (a) A changed re-read creates a second document — two groups with the same title. (b) A page or PDF first stored under another name (a composer "Profile.pdf", a chat read) keeps it; Read on the row returns `duplicate` and Done when 6 fails for any earlier-uploaded PDF. (c) Line 81 holds only for identical strings; the chat model may pass `https://you.dev` while the row holds `you.dev`. Fix: name by the row's stored address whenever `linkCore` matches a row; group by name (or core) on the Profile page; rename on duplicate, or list the limit in Risks.

### 🟡 R2-DC-2. "Already saved … costs nothing" conflicts with #82's naming call

Lines 28, 73-74; Done when 4. #82 (line 76) routes every action that starts work through one helper, which starts `nameThread` — a model call — while the title is empty. Using it breaks Done when 4; skipping it breaks #82's rule and leaves the chat unnamed. Fix: create the chat with a title (e.g. "Read you.dev"), then use #82's helper; say so.

### 🟡 R2-DC-3. The model cannot see which links exist, so it cannot change them by description

Lines 37, 103; Done when 10. Nothing gives the reply model the rows with type and on-resume state; `reply.ts:46` only says placeholders exist; `save_settings` returns only `saved`. "Take my GitHub off my resume" cannot be resolved to a `[LINK_n]`. Fix: put the rows (as tokens, with type and state) in the reply context, e.g. beside the setup steps; add a Done-when 10 case naming a link by type.

### 🟡 R2-DC-4. The LinkedIn guard checks only the given address, not redirects

Lines 90-92; Done when 6. `fetchHtml` follows redirects (`page.ts:104`), as does the renderer. `lnkd.in/…` short links (common on resumes), personal domains forwarding to `linkedin.com/in/…`, and legacy `linkedin.com/pub/…` are downloaded and read — the teaser listing other people enters the user's facts, which line 92 says cannot happen. Fix: check the final URL after download and throw the same `PageError`; refuse `lnkd.in` up front; treat `/pub/` like `/in/`; on the render path either do not render after a LinkedIn refusal or narrow Done when 6.

### 🟡 R2-DC-5. Retrying a failed Read runs the wrong thing

Line 77. ARCHITECTURE "Replies" offers another try; `retryReply` (`app/actions.ts:350-359`) resends the user's message to the chat model. A failed GitHub-row Read retried asks the model to "Read [LINK_n]." and it may call `import_document` on the profile page instead of `import_github`; a LinkedIn row gets "Attach it and send it again", wrong for a Profile upload. Fix: retry after a `readLink` failure re-runs `reader(link)`, or hides retry and points back to the row.

### 🟢 R2-DC-6. `ownLinks` offers other people's profiles and organisations

Lines 61, 221; Done when 9. Every `linkedin.com/in/…` and `github.com/<x>` is offered, including references, co-authors and orgs (`github.com/acme` fits the username shape); adding and reading an org stores its repos as the user's facts. Extend Risks; consider the name/login test; add another person's GitHub to the Done-when 9 fixture.

### 🟢 R2-DC-7. `save_settings` bypasses the GitHub-type rule (103 vs 26); one validation in `links.ts` for both paths. (Same as R2-ZO-2.)

### 🟢 R2-DC-8. No trailing boundary (110-111): `you.dev` inside `you.devices.com`, `github.com/you` inside `github.com/young`. Add "not followed by a letter, digit, `-`, or `.`+letter" and a test. (Same as R2-CO-2.)

### 🟢 R2-DC-9. `linkCore` drops query and fragment (45, 59), so `?v=a` and `?v=b` are one link; acceptable for profiles, say so.

### 🟢 R2-DC-10. A duplicate read (`import-document.ts:87-96` early return) does not compute `links`; say whether a duplicate card offers Add (82).

### 🟢 R2-DC-11. `contact` is one setting written read-modify-write in several places, including `import_document` after a long call (110-115); a link change in that window is lost. One sentence or a row-level update.

### 🟢 R2-DC-12. Line 141: "a select" → `NativeSelect`. (Same as R2-SR-6, R2-ST-18.)

Checked accurate: `getSetting` parses every read and `prepare` calls it per model call; tool input is restored before the tool runs (`generate.ts:254`), so `save_settings` gets real addresses; `readPage` is the single entry for `fetch_page`, `scrape`, `read_posting` and boards (`find.ts:81` uses `fetchHtml` directly only for sitemaps); the prompt-size test counts descriptions, not schemas — the new `links` input adds unmeasured schema tokens every round.

## Part 2: Structural (`egm-structural`)

Verdict: passes with changes; no Blockers, 2 Majors, 6 Nits. Headings and Markdown are sound. Alternatives Considered is present, with concrete trade-offs for six options. Non-Goals and Risks exist but sit after the plan.

### 🟡 R2-SR-1. Not doing and Risks sit after the Implementation plan

Lines 204, 214 vs scope 1-143. A spec-only reader sees no non-goals or risks; failure modes are split across Design (77), Edge cases (194) and Risks (214). The series disagrees: 82, 83, 85 place them after the plan; 86 places "Risks and limits" before Done when. Move both above Done when, or (if the series order is deliberate) treat as a Nit.

### 🟡 R2-SR-2. The prerequisite is referenced two ways

Line 8 points to the draft in followups/84.md, which says of itself "Drafts only, not filed"; line 227 says it is #97. Line 209 vs 228 likewise for #98. Cite #97/#98 at lines 8 and 209 (draft as secondary), or update followups/84.md line 3.

### 🟢 Nits

- R2-SR-3. Lines 3, 7, 73: #82 is not linked (sibling 83 links it); line 3 drops the series' standard "built one after another in that order".
- R2-SR-4. Lines 45, 130: "the same-address rule" lands on no label; line 97's "already a row" does not say core or exact. (Same as R2-CO-1.)
- R2-SR-5. Lines 82, 84: the `links` result field serves only the cards; move it from "Reading a link" to "Adding from a card".
- R2-SR-6. Line 141: DESIGN.md's Components table names `NativeSelect` and does not list `Checkbox`; use its names (and `FieldGroup`/`Field`), and confirm `Checkbox` exists in `components/ui/` or name adding it.
- R2-SR-7. Done when 2 and 6 each hold two criteria, cited as "halves" in the commit list; split them.
- R2-SR-8. No Terms section, unlike 82, 83, 86 (optional).

Checked, no issue: line 86's ARCHITECTURE citation matches line 92; every section named in Done when 13 exists; relative links resolve.

## Part 3: Style (`egm-style`)

Mostly good: short, direct sentences with no marketing language. No Blockers; 3 Majors, 11 Nits.

### 🟡 R2-ST-1. Line 12 describes today's behaviour wrongly

"A link given in a chat is read but never kept", but followups/84.md bug 2 says imports today save every link-shaped string. Describe the post-follow-up state explicitly, or narrow the claim. (Same as R2-CO-4.)

### 🟡 R2-ST-2. Line 14 is vague and contradicts the design

"LinkedIn should be read when that is possible" implies an occasional fetch; the design never fetches it (23, 39, 90-92, 134). Suggested: "A LinkedIn profile should be readable from LinkedIn's 'Save to PDF'."

### 🟡 R2-ST-3. "Read" means several things (23, 25, 47, 131)

A feature name, a label ("Its button reads 'Upload PDF'"), the feature again ("Read reads the page"), and parsing ("still reads", "reads as rows"). Use "is labelled", "loads", "loads as rows".

### 🟢 Nits

- R2-ST-4. Line 8: "today's list" will go stale; "replaces the email before the links" reads as swapping the field — "hides the email with its placeholder before the links".
- R2-ST-5. Lines 28 vs 132: "costs nothing" vs "calls no model"; the page is still downloaded. Use "calls no model".
- R2-ST-6. Lines 33-36, 137: "Add to links", "Add button", "Add" — pick the visible label.
- R2-ST-7. Line 33: "the user's own profiles" overstates a heuristic (221 says it guesses).
- R2-ST-8. Lines 39 vs 124: "shows a profile only to people signed in" vs "refuses most anonymous downloads" and teaser pages; also say whether 39 is the agent's reply or the `PageError` (90).
- R2-ST-9. Lines 45, 130: the unnamed "same-address rule" (only a sentence at 59). (Same as R2-CO-1.)
- R2-ST-10. Line 47: the rejected SQL migration belongs in Alternatives.
- R2-ST-11. Line 52: "every rule about an address" — the LinkedIn guard (90) and `publicFetch` refusal (86) live elsewhere.
- R2-ST-12. Line 57: unclear "which imports it". (Same as R2-CO-9.)
- R2-ST-13. Line 61: "the ones the import card offers" omits the page's own address (82); "holds" → "contains".
- R2-ST-14. Line 81: "a row group under one name" misparses.
- R2-ST-15. Line 103: "stays under the limits" stated as fact while Risks (220) plans for failure; "must stay under".
- R2-ST-16. Line 110: "in any case" → "ignoring letter case".
- R2-ST-17. Line 125: "keeps the user in charge" leans toward a tagline; "Nothing becomes a row until the user clicks Add."
- R2-ST-18. Line 141: "a select" — DESIGN.md names `NativeSelect` but only `components/ui/select.tsx` exists; name the one meant.
