// Reads real posting links through the link ladder and prints which rung read each, as a Markdown table.
// It fetches the live sites, so it is not part of npm test, and postings close: replace a link that has gone.
// Run with: node --no-warnings --import ./scripts/ts-register.mjs test/link-ladder.live.mjs
import { readLink } from "@/lib/jobs/link-ladder"
import { isComplete } from "@/lib/jobs/posting-fields"

const LINKS = [
  ["Greenhouse", "https://job-boards.greenhouse.io/discord/jobs/8806482002"],
  ["Greenhouse", "https://job-boards.greenhouse.io/gitlab/jobs/8638232002"],
  ["Greenhouse", "https://boards.greenhouse.io/cloudflare/jobs/7695702?gh_jid=7695702"],
  ["Greenhouse embed", "https://careers.airbnb.com/positions/8306554?gh_jid=8306554"],
  ["Greenhouse embed", "https://stripe.com/jobs/search?gh_jid=8172487"],
  ["Greenhouse embed", "https://careers.duolingo.com/jobs/8851677002?gh_jid=8851677002"],
  ["Lever", "https://jobs.lever.co/palantir/6ed76ce8-4156-4b60-b120-403538bd66cd"],
  ["Lever", "https://jobs.lever.co/spotify/2a55d6c9-c564-443a-be3e-a3851db5a93b"],
  ["Lever", "https://jobs.lever.co/zoox/e8a190f0-7a89-4c11-a6a0-452ff6234749"],
  ["Ashby", "https://jobs.ashbyhq.com/openai/240d459b-696d-43eb-8497-fab3e56ecd9b"],
  ["Ashby", "https://jobs.ashbyhq.com/ramp/34413f8d-26bf-4bbc-8ade-eb309a0e2245"],
  ["Ashby", "https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff"],
  ["SmartRecruiters", "https://jobs.smartrecruiters.com/Equinox/744000158564697"],
  ["SmartRecruiters", "https://jobs.smartrecruiters.com/BoschGroup/744000158577369"],
  ["SmartRecruiters", "https://jobs.smartrecruiters.com/Wise/744000158573140"],
  ["Workday", "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Remote/Senior-Linux-Systems-Engineer---EDA-Infrastructure_JR2025019"],
  ["Workday", "https://salesforce.wd12.myworkdayjobs.com/en-US/External_Career_Site/job/Georgia---Remote/Engagement-Delivery-Director---HLS---Health---Life-Sciences_JR352235"],
  ["Workday", "https://adobe.wd5.myworkdayjobs.com/en-US/external_experienced/job/London/Head-of-Government-Relations---Public-Policy--UKI-and-Middle-East_R171788"],
  ["Workday", "https://intel.wd1.myworkdayjobs.com/en-US/External/job/US-Arizona-Phoenix/Hardware-Platform-Applications-Engineer---Military---Aerospace_JR0284700"],
  ["Workable", "https://apply.workable.com/huggingface/j/DB4D7C0EC8/"],
  ["Workable", "https://apply.workable.com/skroutz/j/65AE910941/"],
  ["Workable", "https://apply.workable.com/blueground/j/407973D643/"],
  ["Career page", "https://careers.bunq.com/o/data-scientist-marketing-3"],
  ["Career page", "https://jobs.channable.com/o/senior-engineering-manager-core"],
  ["Career page", "https://jobs.jobvite.com/nutanix/job/o2LBAfwI"],
  ["Career page", "https://jobs.jobvite.com/egnyte/job/opPUAfws"],
  ["iCIMS", "https://careers-gdms.icims.com/jobs/68998/systems-engineer-%E2%80%93-autonomous-maritime-platforms/job"],
  ["iCIMS", "https://careers.icims.com/careers-home/jobs/6416?lang=en-us"],
]

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, "<br>")

console.log("| Host family | Link | Rung that read it | Model call | Characters |")
console.log("| --- | --- | --- | --- | --- |")
for (const [family, url] of LINKS) {
  const started = Date.now()
  try {
    const read = await readLink(url)
    const model = read.posting && isComplete(read.posting) ? "skipped" : "needed"
    console.log(
      `| ${family} | ${new URL(url).hostname} | ${read.rung} | ${model} | ${read.text.length} (${Date.now() - started} ms) |`
    )
  } catch (error) {
    console.log(`| ${family} | ${new URL(url).hostname} | none | | ${cell(error.message)} |`)
  }
}
