# Third-party notices

Provenfit's own code is under the [MIT license](LICENSE). It builds on the work below, which keeps its own license. The Docker image bundles the npm packages, so their notices travel with it. The embedding model is not in the image. It downloads from Hugging Face on first start, into a Docker volume.

## Software

| Component | License | Notes |
| --- | --- | --- |
| npm dependencies | Mostly MIT, Apache-2.0, ISC, and BSD | `package-lock.json` lists every package with its license. Run `npm ls --omit=dev` to see the tree. |
| [libvips](https://github.com/libvips/libvips), through [sharp](https://sharp.pixelplumbing.com/) | LGPL-3.0-or-later | Shipped unmodified as a separate shared library in the `@img/sharp-libvips-*` packages, which Next.js and the embedding library pull in for image handling. Its source is at the link. |
| [PostgreSQL](https://www.postgresql.org/) and [pgvector](https://github.com/pgvector/pgvector) | PostgreSQL License | Run from the `pgvector/pgvector` Docker image. Not modified. |
| [Lightpanda](https://github.com/lightpanda-io/browser) | AGPL-3.0 | Optional. Runs from the official `lightpanda/browser` Docker image, unmodified, as a separate container that Provenfit talks to over the Chrome DevTools Protocol. It is never bundled into Provenfit or its image. Its source is at the link. |
| [Puppeteer](https://github.com/puppeteer/puppeteer) (`puppeteer-core`) | Apache-2.0 | Connects to Lightpanda. Bundled as an npm dependency. |
| [Next.js](https://github.com/vercel/next.js), [React](https://github.com/facebook/react) | MIT | |
| [shadcn/ui](https://github.com/shadcn-ui/ui) components in `components/ui/` and [AI Elements](https://github.com/vercel/ai-elements) in `components/ai-elements/` | MIT | Copied into this repository and edited. |
| [Lucide](https://github.com/lucide-icons/lucide) icons | ISC | |

## Model

| Component | License | Notes |
| --- | --- | --- |
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) | Apache-2.0 | Downloaded from Hugging Face on first start, not stored in this repository. Runs locally for embeddings. |

## Data

| Component | License | Notes |
| --- | --- | --- |
| Company job board lists in `data/ats-boards/`, from [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) | MIT, Copyright (c) 2026 Kalil Bouzigues | The Greenhouse, Lever, and Ashby board slugs and company names, filtered by `scripts/import-ats-boards.mjs`. |
| Boards added to `data/ats-boards/` by `scripts/harvest-boards.mjs`, found in the [Common Crawl](https://commoncrawl.org) index | [Common Crawl Terms of Use](https://commoncrawl.org/terms-of-use) | Board slugs taken from crawled links, each kept only when its board's own API lists an open job. Greenhouse names come from its board API. The approach follows freehire's `harvest-boards` (freehire.me); no code is taken from it. |

## Fonts

Archivo and JetBrains Mono are under the [SIL Open Font License 1.1](https://openfontlicense.org/). They load through `next/font` at build time.

## Job boards and AI providers

Postings come from the public APIs of [Remotive](https://remotive.com), [Himalayas](https://himalayas.app), [Jobicy](https://jobicy.com), [Remote OK](https://remoteok.com), and [Arbeitnow](https://www.arbeitnow.com), from the JSON APIs that [BDJobs](https://bdjobs.com) serves its own site (for a candidate in Bangladesh; its robots.txt allows those API hosts and not its pages, so searches and link checks use the APIs only), and from companies' own job boards through the public job board APIs of [Greenhouse](https://www.greenhouse.com), [Lever](https://www.lever.co), and [Ashby](https://www.ashbyhq.com). Remotive, Himalayas, Jobicy, Remote OK, and Arbeitnow each ask that a posting link back to them, BDJobs postings link to their BDJobs page, and Provenfit shows that link on every posting. Their terms, not this license, cover the postings themselves.

Calls to Anthropic, OpenAI, Google, or any other AI provider you configure are covered by your own agreement with that provider.
