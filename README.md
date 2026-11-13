# Provenfit

Provenfit helps you find jobs you actually fit, and shows you why. It runs on your own computer, and your resume and everything it writes stay there. It is free and open source.

## What it does

- Keeps your background as facts you control, read from a resume, your own words or your GitHub repositories.
- Searches five remote job boards and company boards on Greenhouse, Lever and Ashby every day, within a daily budget you set.
- Reviews a job requirement by requirement and shows the fact that proves each one.
- Writes a resume, CV or cover letter in which every line traces back to a fact, and removes any line that does not.
- Learns from your feedback only after you approve each learning.

## Run it

You need [Docker](https://docs.docker.com/get-docker/), and either an API key for an AI provider or a model running on your computer.

```bash
docker compose up -d
```

Open http://localhost:7586 and the agent walks you through the rest. Nothing is configured in a file: the model, your background, your searches and the budget are all set in the conversation, and can be changed later on the Profile, Searches and Settings pages.

The first reply downloads the embedding model, about 130 MB, so it takes longer than the ones after it.

To update, pull the repository and run `docker compose up -d --build`. Your data is kept in a Docker volume. `docker compose down` stops the app and keeps the data.

## Work on it

You need Node 24 and pnpm. The app and the tests use the database from Compose, on port 7587.

```bash
docker compose up -d db
pnpm install
pnpm dev
```

`pnpm dev` serves the app on port 7586, the same port as the app container, so stop that container first.

| Command      | Checks                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------- |
| `pnpm check` | Types, lint, formatting and the unit tests, which use their own `provenfit_test` database     |
| `pnpm e2e`   | Every screen in a browser, in light and in dark, against a running app holding `e2e/seed.sql` |
| `pnpm eval`  | Each skill against the real provider, which costs money                                       |

[ARCHITECTURE.md](ARCHITECTURE.md) describes how the app works and [DESIGN.md](DESIGN.md) describes the interface. The public homepage is a separate project in [site/](site/).

## Contributing

[AGENTS.md](AGENTS.md) holds the rules for changes, for people and coding agents alike.

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
