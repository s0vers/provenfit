// The terms the profile map is built from, with no model. Written by hand from common job-posting vocabulary,
// not from any user's facts, so the map finds the same nodes for everyone. Changing this list rebuilds every
// map. Each line is "Name|category|other spellings|flags". Flag "c" marks a name that is
// also an ordinary English word ("Go ahead", "react to this"), which routes only when written with this
// capital and not as a sentence's first word, or through a spelling that is not a word.

export const categories = [
  "Languages",
  "Frontend",
  "Backend",
  "Mobile",
  "Data",
  "Infrastructure",
  "Testing",
  "Design",
  "AI",
  "Practices",
  "Credentials",
] as const
export type Category = (typeof categories)[number]

export type Technology = {
  name: string
  category: Category
  spellings: string[]
  common: boolean
  kind: "tool" | "skill" | "certification"
}

const table = `
JavaScript|Languages|JS,ES6,ECMAScript|
TypeScript|Languages|TS|
Python|Languages|py|
Java|Languages||
Kotlin|Languages||
Swift|Languages||c
Objective-C|Languages|ObjC|
Go|Languages|golang|c
Rust|Languages||c
Ruby|Languages||
PHP|Languages||
C#|Languages|csharp|
C++|Languages|cpp|
Scala|Languages||
Elixir|Languages||
Erlang|Languages||
Haskell|Languages||
Clojure|Languages||
Dart|Languages||c
Lua|Languages||
Perl|Languages||
R|Languages||c
Julia|Languages||c
Bash|Languages|shell scripting|c
PowerShell|Languages||
SQL|Languages||
HTML|Frontend|HTML5|
CSS|Frontend|CSS3|
Sass|Frontend|SCSS|
Less|Frontend||c
PostCSS|Frontend||
Tailwind CSS|Frontend|Tailwind,TailwindCSS|
Bootstrap|Frontend||c
Material UI|Frontend|MUI|
shadcn/ui|Frontend|shadcn|
Radix UI|Frontend|Radix|
Base UI|Frontend||
Chakra UI|Frontend||
styled-components|Frontend||
CSS Modules|Frontend||
React|Frontend|ReactJS,React.js|c
Next.js|Frontend|NextJS|c
Remix|Frontend||c
Gatsby|Frontend||
Vue|Frontend|Vue.js,VueJS|
Nuxt|Frontend|Nuxt.js|
Angular|Frontend|AngularJS|
Svelte|Frontend|SvelteKit|
SolidJS|Frontend|Solid.js|
Astro|Frontend||
Ember|Frontend|Ember.js|c
jQuery|Frontend||
Redux|Frontend|Redux Toolkit|
Zustand|Frontend||
MobX|Frontend||
TanStack Query|Frontend|React Query|
React Hook Form|Frontend||
Zod|Frontend||
Vite|Frontend||
Webpack|Frontend||
Turbopack|Frontend||
esbuild|Frontend||
Babel|Frontend||
Storybook|Frontend||
Three.js|Frontend|ThreeJS|
WebGL|Frontend||
GSAP|Frontend|GreenSock|
Framer Motion|Frontend|Motion One|
Lenis|Frontend||
D3|Frontend|D3.js|
Chart.js|Frontend||
Server Components|Frontend|React Server Components,RSC|
Web Components|Frontend||
PWA|Frontend|progressive web app|
i18n|Frontend|internationalization,internationalisation,localization|
Accessibility|Practices|a11y,WCAG|
SEO|Practices|search engine optimization|
Responsive design|Frontend|responsive|
Node.js|Backend|NodeJS,Node|c
Deno|Backend||
Bun|Backend||c
Express|Backend|Express.js,ExpressJS|c
Fastify|Backend||
NestJS|Backend|Nest.js|
Koa|Backend||
Hono|Backend||
tRPC|Backend||
GraphQL|Backend||
Apollo|Backend||
REST|Backend|REST API,REST APIs,RESTful|c
gRPC|Backend||
WebSockets|Backend|WebSocket,Socket.IO|
Django|Backend||
Flask|Backend||c
FastAPI|Backend||
Ruby on Rails|Backend|Rails|
Laravel|Backend||
Symfony|Backend||
Spring|Backend|Spring Boot|c
ASP.NET|Backend|.NET,dotnet|
Phoenix|Backend||c
Microservices|Backend|microservice|
Serverless|Backend||
BullMQ|Backend||
RabbitMQ|Backend||
Kafka|Backend|Apache Kafka|
Webhooks|Backend|webhook|
OAuth|Backend|OAuth2,OpenID Connect,OIDC|
JWT|Backend||
Auth.js|Backend|NextAuth|
Better Auth|Backend||
Clerk|Backend||c
Stripe|Backend||c
Twilio|Backend||
SendGrid|Backend||
Mailpit|Backend||
React Native|Mobile||
Expo|Mobile||
Flutter|Mobile||
SwiftUI|Mobile||
Jetpack Compose|Mobile||
Ionic|Mobile||
Capacitor|Mobile||
Electron|Mobile||
Tauri|Mobile||
iOS|Mobile||
Android|Mobile||
PostgreSQL|Data|Postgres,pg|
MySQL|Data||
MariaDB|Data||
SQLite|Data||
SQL Server|Data|MSSQL|
Oracle|Data||c
MongoDB|Data|Mongo|
Mongoose|Data||
Redis|Data||
Elasticsearch|Data|Elastic|
OpenSearch|Data||
DynamoDB|Data||
Cassandra|Data||
Firebase|Data|Firestore|
Supabase|Data||
pgvector|Data||
Prisma|Data||
Drizzle ORM|Data|Drizzle|
TypeORM|Data||
Sequelize|Data||
Knex|Data||
ORM|Data|ORMs|
Snowflake|Data||c
BigQuery|Data||
dbt|Data||
Airflow|Data|Apache Airflow|
Spark|Data|Apache Spark,PySpark|c
Pandas|Data||c
NumPy|Data||
ETL|Data||
Docker|Infrastructure|Docker Compose|
Kubernetes|Infrastructure|k8s|
Helm|Infrastructure||c
Terraform|Infrastructure||
Pulumi|Infrastructure||
Ansible|Infrastructure||
AWS|Infrastructure|Amazon Web Services|
AWS Lambda|Infrastructure|Lambda|
S3|Infrastructure|Amazon S3|
EC2|Infrastructure||
Google Cloud|Infrastructure|GCP,Google Cloud Platform|
Azure|Infrastructure||
Cloudflare|Infrastructure|Cloudflare Workers|
Vercel|Infrastructure||
Netlify|Infrastructure||
Heroku|Infrastructure||
Fly.io|Infrastructure||
Railway|Infrastructure||c
DigitalOcean|Infrastructure||
Nginx|Infrastructure||
Linux|Infrastructure||
CI/CD|Infrastructure|continuous integration,continuous delivery|
GitHub Actions|Infrastructure||
GitLab CI|Infrastructure||
Jenkins|Infrastructure||
Git|Infrastructure||
GitHub|Infrastructure||
Monorepo|Infrastructure|monorepos|
Turborepo|Infrastructure||
pnpm|Infrastructure||
npm|Infrastructure||
Yarn|Infrastructure||c
SeaweedFS|Infrastructure||
Prometheus|Infrastructure||
Grafana|Infrastructure||
Sentry|Infrastructure||c
Datadog|Infrastructure||
OpenTelemetry|Infrastructure||
Observability|Practices||
Jest|Testing||c
Vitest|Testing||
Mocha|Testing||c
Cypress|Testing||
Playwright|Testing||
Puppeteer|Testing||
Testing Library|Testing|React Testing Library|
Selenium|Testing||
Unit testing|Testing|unit tests|
End-to-end testing|Testing|e2e tests,end-to-end tests|
TDD|Practices|test-driven development|
ESLint|Testing||
Prettier|Testing||
Figma|Design||
Sketch|Design||c
Adobe XD|Design||
Photoshop|Design||
Illustrator|Design||
Framer|Design||
UI/UX|Design|UI design,UX design,UX,UI|
Design systems|Design|design system|
Prototyping|Design||
Motion design|Design|animation,animations|
OpenAI|AI|GPT|
Anthropic|AI|Claude|
LangChain|AI||
LlamaIndex|AI||
Hugging Face|AI|HuggingFace,transformers.js|
RAG|AI|retrieval-augmented generation|
Embeddings|AI|embedding|
LLM|AI|LLMs,large language models|
Machine learning|AI|ML|
TensorFlow|AI||
PyTorch|AI||
v0|AI|v0.dev,v0.app|
Cursor|AI||c
GitHub Copilot|AI|Copilot|
Agile|Practices|Scrum,Kanban|c
Code review|Practices|code reviews|
Mentoring|Practices|mentored,mentors|
Team leadership|Practices|team lead,led a team|
System design|Practices|architecture|
Performance optimization|Practices|performance|
Security|Practices||
RBAC|Practices|role-based access control|
Technical writing|Practices|documentation|
Client communication|Practices|stakeholders,clients|
Product management|Practices||
Open source|Practices|open-source|
Bachelor's degree|Credentials|Bachelor of Science,BSc,B.Sc,Bachelor|
Master's degree|Credentials|Master of Science,MSc,Master|
AWS Certified|Credentials|AWS Certified Solutions Architect,AWS Certified Developer|
CKA|Credentials|Certified Kubernetes Administrator|
PMP|Credentials||
`

const kindOf = (category: Category): Technology["kind"] =>
  category === "Credentials"
    ? "certification"
    : category === "Practices" || category === "Design"
      ? "skill"
      : "tool"

export const technologies: Technology[] = table
  .trim()
  .split("\n")
  .map((line) => {
    const [name, category, spellings, flags] = line.split("|")
    return {
      name,
      category: category as Category,
      spellings: spellings ? spellings.split(",") : [],
      common: flags.includes("c"),
      kind: kindOf(category as Category),
    }
  })
