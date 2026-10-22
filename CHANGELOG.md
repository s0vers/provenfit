# Changelog

Provenfit has no numbered releases yet. `git pull` and `docker compose up -d --build` bring you to the newest version. Notable changes land here, newest first, until the first tagged release.

## Unreleased

- The "only jobs open to you" filter now understands country and region aliases (US, USA, UK, EU, EMEA, North America, and more). Before, it hid most postings for anyone outside Asia.
- Unit tests run with `npm test` on plain Node, and CI runs them.
- The sample resume and cover letter moved to `docs/samples/`.
