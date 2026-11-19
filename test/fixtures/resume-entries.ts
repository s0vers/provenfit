// A made-up person whose resume has the shape of a real user's: a one-page resume with two roles at one company,
// a project with a link, a project dated inside a role, four skill groups, and a personal site that restates the
// roles, one with a start date the resume does not give. Tests and the write eval share it. The real resume is
// read only by the private eval, from the git-ignored evals/private/.

const header = { organisation: "", place: "", starts: "", ends: "", link: "" }

export const name = "Rowan Ashby"
export const title = "Team Lead / Software Engineer"

export const links = [
  "https://www.linkedin.com/in/rowan-ashby/",
  "https://github.com/rowan-ashby",
  "https://www.rowanashby.dev/",
  "https://github.com/Rowan-Ashby/next-i18n-starter",
]

export const text = `Rowan Ashby
Team Lead / Software Engineer
+351-912-345-678 | rowan.ashby@example.com | LinkedIn | GitHub | Portfolio
Summary
Team Lead / Software Engineer with 3+ years of experience delivering full-stack web applications and microservices with
Next.js, React, TypeScript, Node.js, Express, and PostgreSQL. Leads cross-functional delivery, works directly with clients,
mentors developers, and takes products from requirements through release.
Technical Skills
Languages & Frontend: TypeScript, JavaScript, Next.js, React, Tailwind CSS, shadcn/ui, Figma
Backend & Data: Node.js, Express, REST APIs, WebSockets, PostgreSQL, MongoDB, Drizzle ORM
Architecture & Quality: Microservices, Server Components, Internationalization, SEO, JWT
Delivery & Tools: Bun, Vercel, Git, lint/build automation
Experience
Team Lead / Software Engineer January 2026 – Present
Brightline Labs Porto, Portugal
• Lead cross-functional delivery of client web applications and microservices using Next.js, React, TypeScript, and
Express
• Own planning, architecture, code and UI reviews, and releases while working directly with clients to turn
requirements and Figma designs into production features
• Set UI/UX standards, mentor and train developers, and helped publish 2 UI/UX themes on UI8 while preparing an
Envato-ready theme pipeline
Full-Stack Developer October 2023 – December 2025
Brightline Labs Porto, Portugal
• Delivered 3+ applications across housing, e-commerce, and parking management, including full-stack work on
Keystone Homes and Quick Grill
• Built responsive interfaces, backend services, and modular REST APIs with Next.js, React, TypeScript, Node.js, and
Express
• Collaborated with designers and engineers to turn Figma designs and changing product requirements into production
features
Projects
Next.js 16 Internationalization & SEO Starter | GitHub Open Source
• Built and maintain a production-ready Next.js 16 and React 19 starter with TypeScript, Tailwind CSS 4, next-intl 4,
shadcn/ui, Bun, Node.js 24, App Router, and Server Components
• Implemented typed i18n for English, Arabic, Chinese, Spanish, and Japanese with locale-aware formatting, Arabic
RTL support, and LTR islands
• Built localized metadata, canonical and hreflang URLs, JSON-LD, sitemap/robots, and Open Graph; documented
onboarding and lint/build verification; earned 64 stars and 13 forks
Parish Inbox | Next.js, TypeScript, Node.js, Redis, PostgreSQL, MongoDB April 2024 – Present
• Primary contributor across nine repositories spanning customer and admin web apps plus API, scheduler, media,
email, WebChat, and TypeScript SDK services
• Built real-time omnichannel messaging for WhatsApp, Facebook, Instagram, Telegram, email/SMS, WebChat, and
custom channels, including Socket.IO events, reactions, delivery status, media flows, and bulk transfer
• Scaled multi-instance reliability with Redis and BullMQ coordination, webhook and fleet-wide deduplication, shared
rate limits, session recovery, S3 media processing, and RBAC/MFA/OAuth security
Education
Northgate University Porto, Portugal
Bachelor of Science, Computer Science Engineering 2016 – 2022`

const lead = {
  ...header,
  kind: "role" as const,
  title: "Team Lead / Software Engineer",
  organisation: "Brightline Labs",
  place: "Porto, Portugal",
  starts: "January 2026",
  ends: "Present",
}
const fullStack = {
  ...header,
  kind: "role" as const,
  title: "Full-Stack Developer",
  organisation: "Brightline Labs",
  place: "Porto, Portugal",
  starts: "October 2023",
  ends: "December 2025",
}

/** The resume's entries as a good extraction gives them, each with its facts. */
export const entries = [
  {
    ...header,
    kind: "summary" as const,
    title: "Summary",
    facts: [
      "Team Lead / Software Engineer with 3+ years of experience delivering full-stack web applications and microservices with Next.js, React, TypeScript, Node.js, Express, and PostgreSQL.",
      "Leads cross-functional delivery, works directly with clients, mentors developers, and takes products from requirements through release.",
    ],
  },
  ...[
    "Languages & Frontend: TypeScript, JavaScript, Next.js, React, Tailwind CSS, shadcn/ui, Figma",
    "Backend & Data: Node.js, Express, REST APIs, WebSockets, PostgreSQL, MongoDB, Drizzle ORM",
    "Architecture & Quality: Microservices, Server Components, Internationalization, SEO, JWT",
    "Delivery & Tools: Bun, Vercel, Git, lint/build automation",
  ].map((group) => ({
    ...header,
    kind: "skills" as const,
    title: group.split(":")[0],
    facts: [group],
  })),
  {
    ...lead,
    facts: [
      "Worked as Team Lead / Software Engineer at Brightline Labs in Porto, Portugal from January 2026 to Present.",
      "Leads cross-functional delivery of client web applications and microservices at Brightline Labs using Next.js, React, TypeScript, and Express since January 2026.",
      "Owns planning, architecture, code and UI reviews, and releases at Brightline Labs while working directly with clients to turn requirements and Figma designs into production features.",
      "Sets UI/UX standards, mentors and trains developers, and helped publish 2 UI/UX themes on UI8 while preparing an Envato-ready theme pipeline at Brightline Labs.",
    ],
  },
  {
    ...fullStack,
    facts: [
      "Worked as Full-Stack Developer at Brightline Labs from October 2023 to December 2025 in Porto, Portugal.",
      "Delivered 3+ applications across housing, e-commerce, and parking management at Brightline Labs, including full-stack work on Keystone Homes and Quick Grill.",
      "Built responsive interfaces, backend services, and modular REST APIs with Next.js, React, TypeScript, Node.js, and Express at Brightline Labs.",
      "Collaborated with designers and engineers at Brightline Labs to turn Figma designs and changing product requirements into production features.",
    ],
  },
  {
    ...header,
    kind: "project" as const,
    title: "Next.js 16 Internationalization & SEO Starter",
    organisation: "GitHub",
    ends: "Open Source",
    link: "https://github.com/Rowan-Ashby/next-i18n-starter",
    facts: [
      "Built and maintain a production-ready Next.js 16 and React 19 open-source starter with TypeScript, Tailwind CSS 4, next-intl 4, shadcn/ui, Bun, Node.js 24, App Router, and Server Components.",
      "Implemented typed i18n for English, Arabic, Chinese, Spanish, and Japanese with locale-aware formatting, Arabic RTL support, and LTR islands in the Next.js 16 Internationalization & SEO Starter.",
      "Built localized metadata, canonical and hreflang URLs, JSON-LD, sitemap/robots, and Open Graph in the Next.js 16 Internationalization & SEO Starter; it has earned 64 stars and 13 forks on GitHub.",
    ],
  },
  {
    ...header,
    kind: "project" as const,
    title: "Parish Inbox",
    organisation: "Next.js, TypeScript, Node.js, Redis, PostgreSQL, MongoDB",
    starts: "April 2024",
    ends: "Present",
    facts: [
      "Serves as primary contributor on Parish Inbox across nine repositories spanning customer and admin web apps plus API, scheduler, media, email, WebChat, and TypeScript SDK services.",
      "Built real-time omnichannel messaging for WhatsApp, Facebook, Instagram, Telegram, email/SMS, WebChat, and custom channels in Parish Inbox, including Socket.IO events, reactions, delivery status, media flows, and bulk transfer.",
      "Scaled multi-instance reliability in Parish Inbox with Redis and BullMQ coordination, webhook and fleet-wide deduplication, shared rate limits, session recovery, S3 media processing, and RBAC/MFA/OAuth security.",
    ],
  },
  {
    ...header,
    kind: "education" as const,
    title: "Northgate University",
    organisation: "Bachelor of Science, Computer Science Engineering",
    place: "Porto, Portugal",
    starts: "2016",
    ends: "2022",
    facts: [
      "Earned a Bachelor of Science in Computer Science Engineering from Northgate University in Porto, Portugal (2016 – 2022).",
    ],
  },
]

/** The resume as it was read before entries existed: one flat list of every skill, and no entries. */
export const flatSkills =
  "Skills in TypeScript, JavaScript, Next.js, React, Tailwind CSS, shadcn/ui, Figma, Node.js, Express, REST APIs, WebSockets, PostgreSQL, MongoDB, Drizzle ORM, Microservices, Server Components, Internationalization, SEO, JWT, Bun, Vercel, Git, and lint/build automation."

/** The user's site, read earlier, which says the same as the resume in other words. Three give a later start. */
export const site = {
  name: "Portfolio website rowanashby.dev",
  facts: [
    "Served as Team Lead / Software Engineer at Brightline Labs in Porto, Portugal from Jan 2026 – now, owning planning, architecture, code and UI reviews, and releases while working directly with clients to turn requirements and Figma designs into production features.",
    "Served as Team Lead / Software Engineer at Brightline Labs in Porto, Portugal from Jan 2026 – now, leading cross-functional delivery of client web applications and microservices using Next.js, React, TypeScript, and Express.",
    "Served as Team Lead / Software Engineer at Brightline Labs in Porto, Portugal from Jan 2026 – now, setting UI/UX standards, mentoring and training developers, and helping publish 2 UI/UX themes on UI8 while preparing an Envato-ready theme pipeline.",
    "Served as Full-Stack Developer at Brightline Labs in Porto, Portugal from Oct 2024 – Dec 2025, delivering 3+ applications across housing, e-commerce, and parking management, including full-stack work on Keystone Homes and Quick Grill.",
    "Served as Full-Stack Developer at Brightline Labs in Porto, Portugal from Oct 2024 – Dec 2025, building responsive interfaces, backend services, and modular REST APIs with Next.js, React, TypeScript, Node.js, and Express.",
    "Served as Full-Stack Developer at Brightline Labs in Porto, Portugal from Oct 2024 – Dec 2025, collaborating with designers and engineers to turn Figma designs and changing product requirements into production features.",
    "Earned a Bachelor of Science, Computer Science Engineering from Northgate University in Porto, Portugal from 2016 – 2022.",
  ],
}

/** Facts from yes answers to gap questions. They belong to no entry, so no bullet under a role may rest on them. */
export const gapAnswers = [
  "Has experience removing unnecessary coding, creating innovation",
  "Has used Firebase in a project",
  "Has used AWS in a project",
  "Has experience proactively growing and expanding role",
]
