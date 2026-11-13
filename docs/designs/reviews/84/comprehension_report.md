# Stage 6: Comprehension Test — design #84

Target: `docs/designs/84-links-as-a-list-each-typed-and-read-on-request.md`, lines 1-62 (FeatureRange; no DetailedRange). Reviewer: `egm-comprehension` (completed), reading the document alone.

## What this proposes

The single comma-separated "links" field in a Provenfit user's contact details becomes a list of rows. Each row has an address, a type (LinkedIn, GitHub, X, personal site, portfolio, project, blog, other) and an on-resume switch. The type is guessed from the host and the user can change it. The switch's default depends on the type. Only rows that are switched on appear in the resume header.

Each row has a Read action that the user triggers. GitHub profiles and repositories go through the GitHub importer. Every other address goes through the generic document importer, which tries a plain download first and then Lightpanda. Reading a link again moves that link's earlier facts into history, but never replaces a fact the user edited. A LinkedIn sign-in wall stores nothing, and the user is offered a PDF upload instead.

Links given in a chat are read at once and added as rows. Links found in imported pages or resumes are no longer added silently: only links that look like the user's own profiles are offered as one-click suggestions.

Placeholders change in two ways. They match only whole addresses, and they are keyed to row ids rather than list position. This fixes four named bugs, each of which gets a failing-first test.

## How the existing system works, per this document

Today `contact.links` is one comma-separated string. Links have no type, and a link saved without `https://` fails to read with "That is not a link." The Profile form refuses to save more than eight links.

A link given in a chat is read, but it is not saved, and nothing records which document or link a fact came from. When a page or resume is imported, `rememberContact` adds every link-shaped string on it, including other people's, to `contact.links` and so to the resume header.

Links are replaced by placeholders numbered by list position. Replacement also happens inside other text, for example inside an email address on the same domain. Facts have a correction history, where a corrected fact keeps its old version, and something depends on facts and can be marked "stale".

The reviewer could paraphrase every section. The gaps below are meaning the document assumes rather than states.

## Findings

1. 🟡 **CO-1. Placeholders are never explained** (lines 34-37; bugs 3-4, lines 47-48). The document never says what a link placeholder is, why links are hidden, or from whom. Without it a reader cannot judge why whole-address matching is right, why an older chat's placeholder must keep its meaning, or what goes wrong in bug 4. Core concept of a whole section and two of four bugs.
2. 🟡 **CO-2. The LinkedIn PDF cannot be tied to a row through `source_url`** (lines 17, 24, 56). An uploaded PDF has no address. The document does not say how its facts attach to "that row", whether they count toward "read … N facts", or whether a later re-read of the URL retires them. The data model as written cannot express what line 56 tests.
3. 🟡 **CO-3. "Marks what relied on them stale" is undefined** (line 25). What can rely on facts (resumes, reviews?) and what stale means to the user or system are not stated; the correction-history mechanism is referenced, not described. A reader cannot tell what the user sees after a second Read.
4. 🟡 **CO-4. The merge rule for edited facts is vague** (line 25). When a re-read conflicts with an edited fact: coexist, drop, or ask? Does the edited fact stay current while its unedited siblings are retired?
5. 🟢 **CO-5. "Lightpanda" is undefined** (line 30).
6. 🟢 **CO-6. Internal names used without a one-line role** (lines 29-30, 41): `import_github`, `import_document`, `rememberContact`; line 29 does not say which importer reads one repository.
7. 🟢 **CO-7. "Task" assumed** (line 32), defined only by reference to another feature.
8. 🟢 **CO-8. "The chat's card" undefined; duplicate chat link unhandled** (line 15). If the link already exists as a row: re-read (contradicting line 14's "only on the user's say"), duplicate, or ignore?
9. 🟢 **CO-9. No rule for guessing "personal site"** (lines 12, 16, 54). Line 16 implies the hint comes from where the link is found, not the address; an arbitrary domain's default (other vs personal site) is unclear.
10. 🟢 **CO-10. Series context missing** (line 3): what #82-#83 provide and the rest of the series covers.
11. 🟢 **CO-11. "Shots checked in light and dark"** (line 61) is shorthand.

## Summary

No Blockers; the document reads coherently. Four Majors: what placeholders are, how the LinkedIn PDF ties to a row, what "stale" means, and the conflict rule for edited facts.
