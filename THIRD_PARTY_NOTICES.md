# Third-party notices

Provenfit is MIT licensed. It runs beside, or includes, the following software under other licences.

| Software                                                                       | Licence    | How Provenfit uses it                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Lightpanda](https://github.com/lightpanda-io/browser)                         | AGPL-3.0   | Runs from the official `lightpanda/browser` Docker image, unmodified, as a separate container that Provenfit talks to over the Chrome DevTools Protocol. It is never bundled into Provenfit or its image. Its source is at the link. |
| [Puppeteer](https://github.com/puppeteer/puppeteer) (`puppeteer-core`)         | Apache-2.0 | Connects to Lightpanda. Included as an npm dependency.                                                                                                                                                                               |
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) | Apache-2.0 | The embedding model. Its weights are downloaded on first use and are not part of the image.                                                                                                                                          |
| [Instrument Sans](https://github.com/Instrument/instrument-sans)               | OFL-1.1    | The app's typeface. `next/font` downloads it from Google Fonts at build time and the app serves it.                                                                                                                                  |
| [Jake's Resume](https://github.com/jakegut/resume) by Jake Gutierrez           | CC BY 4.0  | The written resume's layout follows it. It is drawn from scratch and credited in each PDF's creator field and in [NOTICE](NOTICE).                                                                                                   |

Every other dependency is listed in `package.json`, and its licence is in its own package.
