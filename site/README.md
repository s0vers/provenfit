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

| Path                                                                         | What it owns                                                                                                     |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `app/page.tsx`                                                               | The homepage: every section, its copy, and the JSON-LD                                                           |
| `app/guide/page.tsx`                                                         | `/guide`, the how-to-use steps with their screenshots                                                            |
| `app/ui.tsx`                                                                 | The header, footer, screenshot and snippet parts both pages share                                                |
| `app/guide.ts`                                                               | The how-to-use steps, their one-line summaries and screenshots, shared by the homepage, `/guide` and `/guide.md` |
| `app/guide.md/route.ts`                                                      | The guide as Markdown, built at build time                                                                       |
| `public/shots/`                                                              | Screenshots of the app, light and dark, with a phone-sized one for the first                                     |
| `app/copy-button.tsx`                                                        | The only client component, the copy button on every snippet and on the guide                                     |
| `app/site.ts`                                                                | The site URL, the repository URL, the description, and the install and update commands                           |
| `app/layout.tsx`                                                             | Fonts and metadata                                                                                               |
| `app/opengraph-image.tsx`, `app/sitemap.ts`, `app/robots.ts`, `app/icon.svg` | Generated metadata files                                                                                         |

`app/icon.svg` is written by `node scripts/make-icons.mjs` in the repository root, with the app's favicons. The mark's two paths also appear in `app/ui.tsx` and `app/opengraph-image.tsx`, so change them together.

Screenshots come from the fictional fixture (`node scripts/seed-fixture-db.mjs` into a scratch database, with `--running` for the search in progress), taken at twice the size they show, cropped, and saved as WebP. Keep the fixture's contact details out of them.

The guide's button and page names come from the app itself (`components/`, `app/`), so check them when the app's labels change. Claims on the page come from the repository README and `docs/how-it-works.md`. When the README changes, check the page against it.
