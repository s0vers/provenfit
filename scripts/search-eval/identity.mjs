// One job seen through two sources must count once: the same normalized link, or the same company and title.
const COMPANY_NOISE = /\b(inc|llc|ltd|limited|gmbh|corp|corporation|co|plc|pvt|private|technologies|technology|labs|the)\b/g

export const urlKey = (url) => {
  try {
    const u = new URL(url)
    return `${u.host.replace(/^www\./, "")}${u.pathname.replace(/\/(apply|application)?\/?$/, "")}`.toLowerCase()
  } catch {
    return String(url).toLowerCase()
  }
}

const words = (s) =>
  String(s)
    .toLowerCase()
    .replace(/full[\s-]*stack/g, "fullstack")
    .replace(/front[\s-]*end/g, "frontend")
    .replace(/back[\s-]*end/g, "backend")
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter(Boolean)

export const companyKey = (company) => words(String(company).toLowerCase().replace(COMPANY_NOISE, " ")).join("")
export const titleKey = (title) => words(title).join(" ")
export const jobKey = (p) => `${companyKey(p.company)}|${titleKey(p.title)}`

/** Whether two postings are the same job: same link, or same company and title words. */
export const sameJob = (a, b) => urlKey(a.url) === urlKey(b.url) || jobKey(a) === jobKey(b)
