export const repoUrl = "https://github.com/s0vers/provenfit"

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (vercelHost ? `https://${vercelHost}` : "http://localhost:3001")

export const title = "Provenfit: jobs you actually fit, with the proof"
export const description =
  "A free, open-source job search assistant that runs on your computer. Provenfit finds postings you could take, shows the proof behind every match, and writes resumes and cover letters it checks against your own facts."

// The README's Docker setup, command for command. Lines starting with # are the steps done in an editor.
export const quickstart = [
  "git clone https://github.com/s0vers/provenfit.git",
  "cd provenfit",
  "cp .env.example .env",
  "# in .env: paste one AI key and set TZ to your time zone",
  "docker compose up -d",
]

export function readme(heading: string) {
  return `${repoUrl}#${heading}`
}

export function doc(file: string, heading: string) {
  return `${repoUrl}/blob/master/docs/${file}#${heading}`
}

// The README's update steps, for a git checkout.
export const update = ["git pull", "docker compose up -d --build"]

export const contributing = `${repoUrl}/blob/master/CONTRIBUTING.md`
