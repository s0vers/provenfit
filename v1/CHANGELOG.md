# Changelog

Provenfit has no numbered releases yet. `git pull` and `docker compose up -d --build` bring you to the newest version. Notable changes land here, newest first, until the first tagged release.

## Unreleased

- The ranking step now reads the best 60 open postings instead of 25 and keeps its top 25, so good jobs that retrieval placed lower can still make the list. It also ranks a posting lower the more years it asks for beyond yours.
- Searches ask Himalayas, Jobicy and Remote OK for every title in your search plan, not only the first three. A title also matches in any spelling, so "Fullstack Developer" and "Front-end Developer" count for "Full-Stack Engineer" and "Frontend Engineer".
- Searches stop bringing back jobs you have already seen. **Show jobs I have seen** used to carry over from your last search; it now applies to one search only.
- Applications can be archived and restored. Archived ones leave the list and sit behind an **Archived** link.
- Page headlines, in the app and on the website, are readable in dark mode. The highlighter behind them is now a deep green there instead of the bright one that washed out the light text.
- Screens drop their taglines, helper paragraphs and secondary labels. The overview's explainer card is now a short Profile card, and buttons and field labels carry the meaning the removed text used to.
- The application status counts on the Applications page show their names again. They had rendered as bare numbers.
- A tailored resume now remembers each role by its fact id, so uploading a newer resume no longer moves old applications' bullets under the wrong employer.
- The "only jobs open to you" filter now understands country and region aliases (US, USA, UK, EU, EMEA, North America, and more). Before, it hid most postings for anyone outside Asia.
- Unit tests run with `npm test` on plain Node, and CI runs them.
- The search eval runs on a fictional profile and job boards when you have no gold set of your own, and `--back-to-back` measures what seen-memory hides from a second search. The writer eval also records time per model call, the ATS score and ceiling, and how often the claim check flags a passage.
- The sample resume and cover letter moved to `docs/samples/`.
