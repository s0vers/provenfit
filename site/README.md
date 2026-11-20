# Provenfit homepage

The public homepage for Provenfit. It is a separate Next.js project from the app in the repository root, with its own dependencies, and it imports nothing from outside this folder. Every page is rendered at build time.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3001. The app uses port 7586, so both can run at once. `npm run check` (types, oxlint and the oxfmt check) and `npm run build` are the checks to pass before deploying.

## Deploy on Vercel

Import the repository and set the project's **Root Directory** to `site`. Vercel detects Next.js and needs no other build settings.

Set `NEXT_PUBLIC_SITE_URL` to the public address, such as `https://provenfit.example.com`, with no trailing slash. The canonical link, Open Graph URLs, `sitemap.xml`, and `robots.txt` are built from it. Without it, the site falls back to Vercel's production domain, and to `http://localhost:3001` outside Vercel.

The Open Graph image downloads its font from Google Fonts at build time, as `next/font` does for the page, so the build needs network access.

## Where things live

| Path                                                                         | What it owns                                                                                        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `app/page.tsx`                                                               | The homepage: every section, its copy, and the JSON-LD                                              |
| `app/guide/page.tsx`                                                         | `/guide`, the how-to-use steps                                                                      |
| `app/ui.tsx`                                                                 | The header, footer, mark, snippet and shared styles both pages use                                  |
| `app/guide.ts`                                                               | The how-to-use steps and their one-line summaries, shared by the homepage, `/guide` and `/guide.md` |
| `app/guide.md/route.ts`                                                      | The guide as Markdown, built at build time                                                          |
| `app/preview.tsx`                                                            | The drawings of the app on the homepage: the shell, a review and a written document                 |
| `app/copy-button.tsx`                                                        | The only client component, the copy button on every snippet and on the guide                        |
| `app/site.ts`                                                                | The site URL, the repository URL, the description, and the install and update commands              |
| `app/layout.tsx`                                                             | Fonts and metadata                                                                                  |
| `app/opengraph-image.tsx`, `app/sitemap.ts`, `app/robots.ts`, `app/icon.svg` | Generated metadata files                                                                            |

`app/icon.svg` is a copy of the app's own `app/icon.svg`. The mark's two paths also appear in `app/ui.tsx` and `app/opengraph-image.tsx`, so change all four together.

The guide's button and page names come from the app itself (`components/`, `app/`), so check them when the app's labels change. Claims on the page come from the repository's [README](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md). When either changes, check the page against it.
