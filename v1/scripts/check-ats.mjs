// Reads three real boards per applicant tracking system through lib/jobs/ats.ts, against the live APIs, and prints
// each board's count and one mapped posting with the start of its description.
// Usage: node --no-warnings --import ./scripts/ts-register.mjs scripts/check-ats.mjs
const { atsApis } = await import("../lib/jobs/ats.ts")

const boards = {
  greenhouse: ["stripe", "figma", "10beauty"],
  lever: ["15five", "spotify", "palantir"],
  ashby: ["0x", "Hamming AI", "notion"],
}

let failed = 0
for (const [ats, slugs] of Object.entries(boards)) {
  const describe = atsApis[ats].describer()
  for (const slug of slugs) {
    try {
      const listings = await atsApis[ats].list(slug)
      console.log(`${ats}/${slug}: ${listings.length} postings`)
      if (!listings.length) continue
      const text = await describe(slug, listings[0].jobId)
      console.log(`  ${JSON.stringify(listings[0])}`)
      console.log(`  description: ${text.length} chars, "${text.slice(0, 100).replace(/\s+/g, " ")}"`)
    } catch (error) {
      failed++
      console.log(`${ats}/${slug}: FAILED ${error.message}`)
    }
  }
}
process.exit(failed ? 1 : 0)
