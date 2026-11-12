# Third-party notices

Provenfit's own code is under the [MIT license](LICENSE). It builds on the work below, which keeps its own license. The Docker image bundles the production npm packages and the fonts, so their notices travel with it. The embedding model is not in the image. It downloads from Hugging Face on first start, into a Docker volume.

## Software

| Component | License | Notes |
| --- | --- | --- |
| npm dependencies | MIT, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause, and 0BSD, with the exceptions in this table | `package-lock.json` lists every package with its license. Run `npm ls --omit=dev` to see the tree, or `npx license-checker-rseidelsohn --production --summary` for the licenses. |
| [libvips](https://github.com/libvips/libvips), through [sharp](https://sharp.pixelplumbing.com/) | LGPL-3.0-or-later | Shipped unmodified as a separate shared library in the `@img/sharp-libvips-*` and `@img/sharp-win32-*` packages, which Next.js and the embedding library pull in for image handling. Its source is at the link. |
| [caniuse-lite](https://github.com/browserslist/caniuse-lite) | CC-BY-4.0 | Browser support data from [caniuse.com](https://caniuse.com), by Alexis Deveria, pulled in by Next.js. |
| [png-js](https://github.com/foliojs/png.js) | MIT | Pulled in by `@react-pdf/renderer`. Its package names no license field; its license file is MIT. |
| [json-schema](https://github.com/kriszyp/json-schema) | AFL-2.1 or BSD-3-Clause | Used under BSD-3-Clause. |
| [type-fest](https://github.com/sindresorhus/type-fest) | MIT or CC0-1.0 | Used under MIT. |
| [Transformers.js](https://github.com/huggingface/transformers.js) (`@huggingface/transformers`) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) (`onnxruntime-node`) | Apache-2.0 and MIT | Run the embedding model locally. Bundled as npm dependencies. |
| [PostgreSQL](https://www.postgresql.org/) and [pgvector](https://github.com/pgvector/pgvector) | PostgreSQL License | Run from the `pgvector/pgvector` Docker image. Not modified. |
| [Lightpanda](https://github.com/lightpanda-io/browser) | AGPL-3.0 | Optional. Runs from the official `lightpanda/browser` Docker image, unmodified, as a separate container that Provenfit talks to over the Chrome DevTools Protocol. It is never bundled into Provenfit or its image. Its source is at the link. |
| [Puppeteer](https://github.com/puppeteer/puppeteer) (`puppeteer-core`) | Apache-2.0 | Connects to Lightpanda. Bundled as an npm dependency. |
| [Next.js](https://github.com/vercel/next.js), [React](https://github.com/facebook/react) | MIT | |
| [shadcn/ui](https://github.com/shadcn-ui/ui) components in `components/ui/` and [AI Elements](https://github.com/vercel/ai-elements) in `components/ai-elements/` | MIT | Copied into this repository and edited. |
| [Lucide](https://github.com/lucide-icons/lucide) icons | ISC | |

Development-only packages, which are not in the Docker image, also include a few under MPL-2.0, BlueOak-1.0.0, and CC0-1.0.

## Model

| Component | License | Notes |
| --- | --- | --- |
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5), by Nomic AI | Apache-2.0 | Its 8-bit ONNX weights download from Hugging Face on first start, not stored in this repository or the image. Runs locally for embeddings. |

## Data

| Component | License | Notes |
| --- | --- | --- |
| Company job board lists in `data/ats-boards/`, from [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) | MIT, Copyright (c) 2026 Kalil Bouzigues | The Greenhouse, Lever, and Ashby board slugs and company names, filtered by `scripts/import-ats-boards.mjs`. |
| Boards added to `data/ats-boards/` by `scripts/harvest-boards.mjs`, found in the [Common Crawl](https://commoncrawl.org) index | [Common Crawl Terms of Use](https://commoncrawl.org/terms-of-use) | Board slugs taken from crawled links, each kept only when its board's own API lists an open job. Greenhouse names come from its board API. Only the index's URLs are read, never the crawled pages, and only the slugs are kept. The approach follows freehire's `harvest-boards` (freehire.me); no code is taken from it. |

## Fonts

[Archivo](https://github.com/Omnibus-Type/Archivo) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) are under the [SIL Open Font License 1.1](https://openfontlicense.org/). `next/font` downloads them from Google Fonts at build time and serves the files from the build, so they ship in the Docker image.

## Job boards and AI providers

Postings come from the public APIs of [Remotive](https://remotive.com), [Himalayas](https://himalayas.app), [Jobicy](https://jobicy.com), [Remote OK](https://remoteok.com), and [Arbeitnow](https://www.arbeitnow.com), and from companies' own job boards through the public job board APIs of [Greenhouse](https://www.greenhouse.com), [Lever](https://www.lever.co), and [Ashby](https://www.ashbyhq.com). A pasted link to a posting on [SmartRecruiters](https://www.smartrecruiters.com), [Workday](https://www.workday.com), or [Workable](https://www.workable.com) is read through that site's public posting API.

[BDJobs](https://bdjobs.com) is off unless you turn it on, and it searches only for a candidate in Bangladesh. It reads the JSON APIs that BDJobs serves its own site. Those APIs are not published for others, and its robots.txt allows those API hosts and not its pages, so searches and link checks use the APIs only.

[Adzuna](https://www.adzuna.com) is off unless you set your own key and turn it on, and it searches only the candidate's country. It uses the official [Adzuna API](https://developer.adzuna.com) under [its terms](https://developer.adzuna.com/docs/terms_of_service). Each user registers their own key, and none ships with Provenfit. Postings link through Adzuna's redirect URL, and link checks ask that redirect without following it.

Remotive, Himalayas, Jobicy, Remote OK, and Arbeitnow each ask that a posting link back to them, BDJobs postings link to their BDJobs page, and Provenfit shows that link on every posting. Adzuna asks for an "Adzuna" label linked to its local site on each ad shown, and Provenfit shows one on every Adzuna posting wherever it appears. Their terms, not this license, cover the postings themselves.

Calls to Anthropic, OpenAI, Google, or any other AI provider you configure are covered by your own agreement with that provider.
