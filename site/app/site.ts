export const repoUrl = "https://github.com/s0vers/provenfit"

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (vercelHost ? `https://${vercelHost}` : "http://localhost:3001")

export const title = "Provenfit: jobs you actually fit, with receipts"
export const description =
  "A free, open-source job search that runs on your computer. Provenfit checks each posting against your real experience, shows the proof behind every match, and writes cover letters and resumes that stick to the facts."

export const quickstart = [
  "git clone https://github.com/s0vers/provenfit",
  "cd provenfit",
  "cp .env.example .env",
  "# add one AI key to .env: Anthropic, OpenAI, or Gemini",
  "docker compose up -d",
]

export function readme(heading: string) {
  return `${repoUrl}#${heading}`
}

export function doc(file: string, heading: string) {
  return `${repoUrl}/blob/master/docs/${file}#${heading}`
}
