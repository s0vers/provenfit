export const repoUrl = "https://github.com/s0vers/provenfit"

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (vercelHost ? `https://${vercelHost}` : "http://localhost:3001")

export const title = "Provenfit, a self-hosted job search that shows its work"
export const description =
  "Provenfit is an open-source job search app you run with Docker. It reviews each posting requirement by requirement against your own career facts, cites the evidence, and writes cover letters and resumes it claim-checks."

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
