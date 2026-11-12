export const repoUrl = "https://github.com/s0vers/provenfit"

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (vercelHost ? `https://${vercelHost}` : "http://localhost:3001")

export const title = "Provenfit: jobs you actually fit, with receipts"
export const description =
  "A free, open-source job search assistant that runs on your computer. Provenfit finds postings you could take, shows the proof behind every match, and writes resumes and cover letters it checks against your own facts."

// The whole setup. There is no settings file: keys and everything else are entered in the app.
export const quickstart = [
  "git clone https://github.com/s0vers/provenfit.git",
  "cd provenfit",
  "docker compose up -d",
]

// The update steps, for a git checkout.
export const update = ["git pull", "docker compose up -d --build"]

export const architecture = `${repoUrl}/blob/master/ARCHITECTURE.md`
