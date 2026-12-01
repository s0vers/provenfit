import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { extractText } from "unpdf"

const seededChat = "/chat/33333333-3333-4333-8333-333333333301"
const chatAddress = /\/chat\/[0-9a-f-]{36}$/
const waitingChat = "/chat/33333333-3333-4333-8333-333333333303"
const stoppedChat = "/chat/33333333-3333-4333-8333-333333333304"
const failedChat = "/chat/33333333-3333-4333-8333-333333333305"
const behindChat = "/chat/33333333-3333-4333-8333-333333333306"
const resumeChat = "/chat/33333333-3333-4333-8333-333333333307"

const screens = [
  { path: "/", title: "New chat", shot: "new-chat" },
  { path: seededChat, title: "Finding frontend jobs", shot: "chat" },
  { path: waitingChat, title: "Writing for Quillstack", shot: "chat-waiting" },
  { path: stoppedChat, title: "Reading Quillstack's page", shot: "chat-stopped" },
  { path: failedChat, title: "Searching while busy", shot: "chat-failed" },
  { path: behindChat, title: "Checking for Lumen Ledger", shot: "chat-resume-first" },
  { path: resumeChat, title: "Resume for Quillstack", shot: "chat-resume" },
  { path: "/jobs", title: "Jobs", shot: "jobs" },
  { path: "/profile", title: "Profile", shot: "profile" },
  { path: "/searches", title: "Searches", shot: "searches" },
  { path: "/applications", title: "Applications", shot: "applications" },
  { path: "/memory", title: "Memory", shot: "memory" },
  { path: "/settings", title: "Settings", shot: "settings" },
]

for (const { path, title, shot } of screens) {
  test(`${title} has no accessibility violations`, async ({ page }, info) => {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible()
    if (path === "/memory")
      await expect(page.getByRole("img", { name: "Profile map" })).toBeVisible()
    await page.screenshot({ path: `e2e/shots/${info.project.name}-${shot}.png` })
    await expectNoViolations(page)
  })
}

test.describe("before the page's scripts run", () => {
  for (const { path, title } of screens)
    test(`${title} has no accessibility violations`, async ({ page }) => {
      await page.route(/\/_next\/.*\.js(\?|$)/, (route) => route.abort())
      await page.goto(path)
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible()
      await expectNoViolations(page)
    })
})

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(
    violations.map(({ id, help, nodes }) => ({
      id,
      help,
      where: nodes.map((node) => node.target.join(" ")),
    })),
  ).toEqual([])
}

test("the theme follows the choice in Settings and is remembered", async ({ page }) => {
  await page.goto("/settings")
  await page.getByRole("button", { name: "Dark" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator("html")).toHaveClass(/dark/)

  await page.getByRole("button", { name: "Light" }).click()
  await expect(page.locator("html")).not.toHaveClass(/dark/)
})

test("Check and save that fails says why and what it tried, in the form's error style", async ({
  page,
}, info) => {
  await page.goto("/settings")
  await page.getByRole("button", { name: "Check and save" }).click()
  const failure = page.getByRole("alert").filter({ hasText: "I tried none at 127.0.0.1:9." })
  await expect(failure).toBeVisible({ timeout: 60_000 })
  await expect(failure).toHaveClass(/text-destructive/)
  await page.screenshot({ path: `e2e/shots/${info.project.name}-settings-failed.png` })
})

test("every destination in the rail is reachable by keyboard and named", async ({ page }) => {
  await page.goto("/profile")
  const rail = page.getByRole("navigation", { name: "Main" })
  for (const name of ["Chat", "Jobs", "Profile", "Searches", "Applications", "Memory", "Settings"])
    await expect(rail.getByRole("link", { name })).toBeVisible()
  await expect(rail.getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page")
  await rail.getByRole("link", { name: "Searches" }).focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/searches$/)
})

test("a reply that stopped at paid steps shows each with its cost, and Go and Cancel", async ({
  page,
}) => {
  await page.goto(waitingChat)
  const card = page.getByRole("region", { name: "Waiting for your Go" })
  await expect(card.getByText("Write a resume")).toBeVisible()
  await expect(card.getByText("about $0.039")).toBeVisible()
  await expect(card.getByText("About $0.067 in all")).toBeVisible()
  await expect(card.getByRole("button", { name: "Go" })).toBeVisible()
  await expect(card.getByRole("button", { name: "Cancel" })).toBeVisible()
})

test("a turn the user stopped offers Continue, on a page opened afterwards", async ({ page }) => {
  await page.goto(stoppedChat)
  const stopped = page.getByRole("alert").filter({ hasText: "Stopped." })
  await expect(stopped).toBeVisible()
  await expect(stopped.getByRole("button", { name: "Continue" })).toBeVisible()
  await expect(stopped.getByRole("button", { name: "Try again", exact: true })).toBeVisible()
})

test("a message sent in a new chat moves to the chat's address, and a reply that fails says why there", async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.goto("/")
  const field = page.getByRole("textbox", { name: "Message" })
  await field.fill("Is anyone there?")
  await field.press("Enter")

  const pane = page.getByRole("main")
  await expect(pane.getByText("Is anyone there?").last()).toBeVisible()
  await expect(page).toHaveURL(chatAddress)
  const failure = page.getByRole("alert").filter({ hasText: "provider" })
  await expect(failure).toBeVisible({ timeout: 120_000 })
  await expect(failure).toBeInViewport({ ratio: 1 })
  await expect(pane.getByText("Is anyone there?")).toHaveCount(2)
  const chats = page
    .getByRole("complementary", { name: "Today" })
    .getByRole("region", { name: "Chats" })
  await expect(chats.locator('[aria-current="page"]')).toHaveText(/^Is anyone there\?/)
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Try again from here" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible()

  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1, name: "New chat" })).toBeVisible()
  await expect(pane.getByText("Is anyone there?")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "What do you know about me?" })).toBeVisible()
})

const jobFor = (project: string) =>
  project === "light"
    ? {
        id: "22222222-2222-4222-8222-222222222203",
        title: "React Developer",
        where: "Ottervale · Remote, EU",
      }
    : {
        id: "22222222-2222-4222-8222-222222222204",
        title: "Frontend Engineer, Payments",
        where: "Northwind Atlas · Remote, EU",
      }

test("a button on a job's page that asks a model opens the job's chat and runs there", async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const job = jobFor(info.project.name)
  await page.goto(`/jobs/${job.id}`)
  await page.getByRole("button", { name: "Resume", exact: true }).click()
  await expect(page).toHaveURL(chatAddress)
  const chatAt = page.url()
  await expect(page.getByRole("heading", { level: 1, name: job.title, exact: true })).toBeVisible()
  await expect(page.getByRole("main").locator("header").getByText(job.where)).toBeVisible()
  await expect(
    page.getByRole("main").getByText(new RegExp(`Write a resume for "${job.title}"`)),
  ).toBeVisible()
  const failure = page.getByRole("alert").filter({ hasText: "provider" })
  await expect(failure).toBeVisible({ timeout: 120_000 })
  await expect(
    page.getByRole("complementary", { name: "Today" }).locator("[data-current]"),
  ).toContainText(job.title)
  await page.screenshot({ path: `e2e/shots/${info.project.name}-job-chat.png` })

  await page.goto(`/jobs/${job.id}`)
  await page.getByRole("button", { name: "Discuss", exact: true }).click()
  await expect(page).toHaveURL(chatAt)
})

test("a button on a Jobs row that asks a model opens the job's chat, and one that asks none stays", async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const job = jobFor(info.project.name)
  await page.goto("/jobs")
  const row = () =>
    page
      .getByRole("main")
      .getByRole("button", { name: new RegExp(job.title) })
      .first()
  await row().click()
  if (info.project.name === "dark") {
    await page
      .getByRole("main")
      .getByRole("button", { name: "I applied", exact: true })
      .first()
      .click()
    await expect(page.getByRole("main").getByText("Applied", { exact: true }).first()).toBeVisible()
    await expect(page).toHaveURL(/\/jobs$/)
  }

  await page
    .getByRole("main")
    .getByRole("button", { name: /^Review/ })
    .first()
    .click()
  await expect(page).toHaveURL(chatAddress)
  await expect(page.getByRole("heading", { level: 1, name: job.title, exact: true })).toBeVisible()
  await expect(
    page.getByRole("main").getByText(new RegExp(`Review.* "${job.title}"`)),
  ).toBeVisible()
})

test("Jobs takes three parts of the Today panel to Chats' two", async ({ page }) => {
  await page.goto("/chat/33333333-3333-4333-8333-333333333301")
  const panel = page.getByRole("complementary", { name: "Today" })
  const jobs = await panel.getByRole("region", { name: "Jobs" }).boundingBox()
  const chats = await panel.getByRole("region", { name: "Chats" }).boundingBox()
  expect(jobs!.height / chats!.height).toBeGreaterThan(1.35)
  expect(jobs!.height / chats!.height).toBeLessThan(1.65)
})

test("Needs you has its own place above Jobs, short enough to leave both lists room", async ({
  page,
}) => {
  await page.goto("/chat/33333333-3333-4333-8333-333333333301")
  const panel = page.getByRole("complementary", { name: "Today" })
  const needs = panel.getByRole("region", { name: "Needs you" })
  const jobs = panel.getByRole("region", { name: "Jobs" })
  await expect(needs).toBeVisible()
  await expect(jobs.getByRole("region", { name: "Needs you" })).toHaveCount(0)
  const [needsBox, jobsBox, panelBox] = await Promise.all([
    needs.boundingBox(),
    jobs.boundingBox(),
    panel.boundingBox(),
  ])
  expect(needsBox!.y + needsBox!.height).toBeLessThanOrEqual(jobsBox!.y + 1)
  expect(needsBox!.height).toBeLessThanOrEqual(panelBox!.height * 0.34)
})

test("Yes on a gap question shows it is working at once, and a second press sends nothing", async ({
  page,
}, info) => {
  await page.goto("/chat/33333333-3333-4333-8333-333333333301")
  const row = page
    .getByRole("complementary", { name: "Today" })
    .getByRole("region", { name: "Needs you" })
    .getByRole("listitem")
    .filter({ hasText: "Can you work across time zones?" })
  const yes = row.getByRole("button", { name: "Yes" })
  await expect(yes).toBeEnabled()

  const { promise: checked, resolve: release } = Promise.withResolvers<void>()
  let sent = 0
  await page.route(
    (url) => url.pathname.startsWith("/chat/"),
    async (route) => {
      if (route.request().method() !== "POST" || !route.request().headers()["next-action"])
        return route.continue()
      sent += 1
      await checked
      await route.abort()
    },
  )

  await yes.click()
  await expect(yes).toBeDisabled({ timeout: 1000 })
  await expect(yes.locator("[data-slot=spinner]")).toBeVisible({ timeout: 1000 })
  await expect(row.getByRole("button", { name: "No" })).toBeDisabled()
  await yes.click({ force: true })
  await page.screenshot({ path: `e2e/shots/${info.project.name}-gap-answering.png` })
  expect(sent).toBe(1)
  release()
})

test("the cost meter sits wholly inside the Today panel, nothing in it cut off", async ({
  page,
}) => {
  await page.goto("/chat/33333333-3333-4333-8333-333333333301")
  const panel = page.getByRole("complementary", { name: "Today" })
  const meter = panel.locator("[data-slot=cost-meter]")
  await expect(meter.getByRole("meter").first()).toBeVisible()
  const [meterBox, panelBox] = await Promise.all([meter.boundingBox(), panel.boundingBox()])
  expect(meterBox!.x).toBeGreaterThanOrEqual(panelBox!.x)
  expect(meterBox!.x + meterBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width)
  expect(meterBox!.y + meterBox!.height).toBeLessThanOrEqual(panelBox!.y + panelBox!.height)
  const overflow = await meter.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return [element, ...element.querySelectorAll("*")]
      .filter((inner) => {
        const edge = inner.getBoundingClientRect()
        return (
          edge.left < box.left || edge.right > box.right || inner.scrollWidth > inner.clientWidth
        )
      })
      .map((inner) => inner.textContent)
  })
  expect(overflow).toEqual([])
})

test("the Today panel lists the chats, each a way back to it", async ({ page }) => {
  await page.goto("/")
  const chats = page
    .getByRole("complementary", { name: "Today" })
    .getByRole("region", { name: "Chats" })
  await expect(chats.getByRole("link", { name: /Finding frontend jobs/ })).toBeVisible()
  await chats.getByRole("link", { name: /Morning report, 13 Nov/ }).click()
  await expect(page).toHaveURL(/\/chat\/33333333-3333-4333-8333-333333333302$/)
  await expect(page.getByRole("main").getByText("Senior Frontend Engineer").first()).toBeVisible()
  await expect(chats.getByRole("link", { name: /Morning report, 13 Nov/ })).toHaveAttribute(
    "aria-current",
    "page",
  )
})

test("a chat is renamed in its header, and deleted once the user says so", async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const theme = `${info.project.name} ${Date.now()}`
  await page.goto("/")
  const field = page.getByRole("textbox", { name: "Message" })
  await field.fill(`Plan my week, ${theme}`)
  await field.press("Enter")
  await expect(page).toHaveURL(chatAddress)
  await expect(page.getByRole("alert").filter({ hasText: "provider" })).toBeVisible({
    timeout: 120_000,
  })

  const heading = page.getByRole("heading", { level: 1 })
  await heading.getByRole("button", { name: `Plan my week, ${theme}` }).click()
  const name = page.getByRole("textbox", { name: "Chat name" })
  await name.fill(`Week plan ${theme}`)
  await name.press("Enter")
  await expect(heading).toHaveText(`Week plan ${theme}`)
  await page.reload()
  await expect(heading).toHaveText(`Week plan ${theme}`)
  const chats = page
    .getByRole("complementary", { name: "Today" })
    .getByRole("region", { name: "Chats" })
  await expect(chats.locator('[aria-current="page"]')).toHaveText(new RegExp(`^Week plan ${theme}`))

  await heading.getByRole("button", { name: `Week plan ${theme}` }).click()
  await name.fill("Not this")
  await name.press("Escape")
  await expect(heading).toHaveText(`Week plan ${theme}`)
  await page.reload()
  await expect(heading).toHaveText(`Week plan ${theme}`)

  await page.getByRole("button", { name: "Delete chat" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Keep it" }).click()
  await expect(page.getByRole("alertdialog")).toBeHidden()
  await expect(heading).toHaveText(`Week plan ${theme}`)
  await page.getByRole("button", { name: "Delete chat" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete chat" }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "New chat" })).toBeVisible()
  await expect(chats.getByText(`Week plan ${theme}`)).toHaveCount(0)
})

test("New chat in a chat's header opens an empty chat", async ({ page }) => {
  await page.goto(seededChat)
  await page.getByRole("link", { name: "New chat" }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "New chat" })).toBeVisible()
})

test("below 1280px the chats open as a side sheet", async ({ page }, info) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto("/")
  await expect(page.getByRole("complementary", { name: "Today" })).toBeHidden()
  await page.getByRole("button", { name: "Chats" }).click()
  const sheet = page.getByRole("dialog", { name: "Chats" })
  await expect(sheet.getByRole("link", { name: /Finding frontend jobs/ })).toBeVisible()
  await sheet.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    ),
  )
  await page.screenshot({ path: `e2e/shots/${info.project.name}-chats-sheet.png` })
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(
    violations.map(({ id, nodes }) => ({ id, where: nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([])
  await sheet.getByRole("link", { name: /Morning report, 13 Nov/ }).click()
  await expect(page).toHaveURL(/\/chat\/33333333-3333-4333-8333-333333333302$/)
  await expect(sheet).toBeHidden()
  await expect(
    page.getByRole("heading", { level: 1, name: "Morning report, 13 Nov" }),
  ).toBeVisible()
})

test("an address that names no chat is not found", async ({ page }) => {
  await page.goto(`/chat/${crypto.randomUUID()}`)
  await expect(page.getByText("This page could not be found.")).toBeVisible()
  await page.goto("/chat/not-a-chat")
  await expect(page.getByText("This page could not be found.")).toBeVisible()
})

test("a form says what is wrong beside each field, keeps what was typed, and sends nothing", async ({
  page,
}) => {
  await page.goto("/profile")
  const email = page.getByRole("textbox", { name: "Email" })
  await email.fill("not-an-email")
  await page.getByRole("button", { name: "Save" }).first().click()

  await expect(page.getByText("Enter an email address, like you@example.com.")).toBeVisible()
  await expect(email).toHaveAttribute("aria-invalid", "true")
  await expect(email).toHaveValue("not-an-email")
  await expect(email).toBeFocused()

  await email.fill("me@example.com")
  await expect(page.getByText("Enter an email address, like you@example.com.")).toBeHidden()
})

test("correcting one wrong field leaves the cursor where the user is typing", async ({ page }) => {
  await page.goto("/profile")
  const email = page.getByRole("textbox", { name: "Email" })
  const phone = page.getByRole("textbox", { name: "Phone" })
  await email.fill("not-an-email")
  await phone.fill("call me")
  await page.getByRole("button", { name: "Save" }).first().click()
  await expect(email).toBeFocused()

  await phone.fill("+351 912 345 678")
  await expect(page.getByText("Enter a phone number, digits and + ( ) - only.")).toBeHidden()
  await expect(page.getByText("Enter an email address, like you@example.com.")).toBeVisible()
  await expect(phone).toBeFocused()
})

test("a document added to the message is named, with no picture, until it is removed", async ({
  page,
}) => {
  await page.goto("/")
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Add Attachment" }).click()
  await (
    await chooser
  ).setFiles({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Notes") })

  const attached = page.getByText("Document attachment notes.md")
  await expect(attached).toBeVisible()
  await expect(page.locator(".aui-composer-attachments img")).toHaveCount(0)
  await page.getByRole("button", { name: "Remove notes.md" }).click()
  await expect(attached).toBeHidden()
})

test("a link is a row that saves each change at once", async ({ page }) => {
  test.skip(test.info().project.name !== "light", "changed once")
  await page.goto("/profile")
  const field = page.getByRole("textbox", { name: "Add a link" })
  await field.fill("nonsense")
  await field.press("Enter")
  await expect(page.getByText("A link looks like github.com/you.")).toBeVisible()

  await field.fill("you.dev")
  await field.press("Enter")
  const kind = page.getByRole("combobox", { name: "Kind of you.dev" })
  await expect(kind).toContainText("Website")
  await kind.click()
  await expect(page.getByRole("option", { name: "GitHub" })).not.toHaveAttribute(
    "aria-disabled",
    "true",
  )
  const saved = () => page.waitForResponse((response) => response.request().method() === "POST")
  let saving = saved()
  await page.getByRole("option", { name: "LinkedIn" }).click()
  await saving
  const onResume = page.getByRole("checkbox", { name: "Put you.dev on the resume" })
  await expect(onResume).toBeChecked()
  saving = saved()
  await onResume.click()
  await expect(onResume).not.toBeChecked()
  await saving

  await page.reload()
  await expect(page.getByRole("combobox", { name: "Kind of you.dev" })).toContainText("LinkedIn")
  await expect(onResume).not.toBeChecked()
  await expect(
    page.getByRole("combobox", { name: "Kind of github.com/jordanrivera" }),
  ).toContainText("GitHub")

  await page.getByRole("button", { name: "Remove you.dev" }).click()
  await expect(page.getByRole("button", { name: "Remove you.dev" })).toBeHidden()
  await page.reload()
  await expect(page.getByText("you.dev", { exact: true })).toBeHidden()
})

test("a card's Add to links saves the link at once and sends no message", async ({ page }) => {
  test.skip(test.info().project.name !== "light", "added once")
  await page.goto(seededChat)
  const pane = page.getByRole("main")
  const messages = await pane.getByText("Find frontend jobs and review the best one").count()
  await pane.getByRole("button", { name: "Add linkedin.com/in/jordanrivera to links" }).click()
  await expect(pane.getByText("Added linkedin.com/in/jordanrivera")).toBeVisible()
  await expect(pane.getByText("Find frontend jobs and review the best one")).toHaveCount(messages)
  await expect(page).toHaveURL(new RegExp(`${seededChat}$`))

  await page.goto("/profile")
  await expect(
    page.getByRole("combobox", { name: "Kind of linkedin.com/in/jordanrivera" }),
  ).toContainText("LinkedIn")
  await expect(
    page.getByRole("button", { name: "Upload PDF for linkedin.com/in/jordanrivera" }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Remove linkedin.com/in/jordanrivera" }).click()
  await expect(
    page.getByRole("button", { name: "Remove linkedin.com/in/jordanrivera" }),
  ).toBeHidden()
})

test("Read on a link opens a chat named for it, which says why the read failed", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "light", "read once")
  await page.goto("/profile")
  const field = page.getByRole("textbox", { name: "Add a link" })
  await field.fill("127.0.0.1")
  await field.press("Enter")
  await page.getByRole("button", { name: "Read 127.0.0.1" }).click()

  await expect(page).toHaveURL(chatAddress, { timeout: 30_000 })
  await expect(page.getByRole("heading", { level: 1, name: "Read 127.0.0.1" })).toBeVisible()
  await expect(page.getByRole("main").getByText("Read 127.0.0.1.")).toBeVisible()
  await expect(page.getByRole("alert").filter({ hasText: "private network" })).toBeVisible({
    timeout: 30_000,
  })

  await page.goto("/profile")
  await page.getByRole("button", { name: "Remove 127.0.0.1" }).click()
  await expect(page.getByRole("button", { name: "Remove 127.0.0.1" })).toBeHidden()
})

test("a new search needs a name and a job title", async ({ page }) => {
  await page.goto("/searches")
  await page.getByRole("button", { name: "Save" }).last().click()
  await expect(page.getByText("Give the search a name.")).toBeVisible()
  await expect(page.getByText("Give at least one job title.")).toBeVisible()
})

test("choosing a stage moves the application there, with no second button", async ({ page }) => {
  test.skip(test.info().project.name !== "light", "moved once")
  await page.goto("/applications")
  await page.getByRole("combobox", { name: "Stage" }).click()
  await page.getByRole("option", { name: "Interview" }).click()
  const moved = { timeout: 30_000 }
  await expect(page.getByRole("heading", { level: 2, name: "Interview" })).toBeVisible(moved)
  await expect(page.getByRole("heading", { level: 2, name: "Applied" })).toBeHidden()

  await page.getByRole("combobox", { name: "Stage" }).click()
  await page.getByRole("option", { name: "Applied" }).click()
  await expect(page.getByRole("heading", { level: 2, name: "Applied" })).toBeVisible(moved)
})

test("on a job's page, a button that asks no model stays and shows what changed", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "dark", "adds an application the light project counts")
  await page.goto("/jobs/22222222-2222-4222-8222-222222222203")
  const pane = page.getByRole("main")
  await pane.getByRole("button", { name: "I applied", exact: true }).click()
  await expect(pane.getByRole("combobox", { name: "Stage" })).toHaveText(/Applied/)
  await pane.getByRole("button", { name: "Not a fit", exact: true }).click()
  await expect(pane.getByText("Not a fit", { exact: true })).toBeVisible()
  await expect(pane.getByRole("button", { name: "Resume", exact: true })).toBeHidden()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-job-page-unfit.png` })
  await pane.getByRole("button", { name: "Move back" }).click()
  await expect(pane.getByRole("button", { name: "Resume", exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/jobs\/22222222-2222-4222-8222-222222222203$/)
})

test("a job in the Today panel opens its chat", async ({ page }) => {
  await page.goto("/")
  const panel = page.getByRole("complementary", { name: "Today" })
  await panel
    .getByRole("button", { name: /Senior Frontend Engineer/ })
    .first()
    .click()
  await expect(page).toHaveURL(chatAddress)
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Frontend Engineer", exact: true }),
  ).toBeVisible()
  await expect(panel.locator("[data-current]")).toContainText("Senior Frontend Engineer")
})

test("a job on the Jobs page opens in place with what matches and what can be done, and has a page of its own", async ({
  page,
}, info) => {
  await page.goto("/jobs")
  const panel = page.getByRole("main")
  const row = panel.getByRole("button", { name: /Senior Frontend Engineer/ }).first()
  await row.click()
  await expect(row).toHaveAttribute("aria-expanded", "true")
  await expect(panel.getByText("Design system ownership")).toBeVisible()
  for (const name of [
    "Review again",
    "Resume",
    "Cover letter",
    "ATS check",
    "I applied",
    "Not a fit",
  ])
    await expect(panel.getByRole("button", { name, exact: true }).first()).toBeVisible()
  await expect(panel.getByRole("link", { name: "Also on Arbeitnow" }).first()).toHaveAttribute(
    "href",
    "https://example.com/arbeitnow/1",
  )
  await panel.getByRole("link", { name: "Open as a page" }).first().click()
  await expect(page).toHaveURL(/\/jobs\/22222222-2222-4222-8222-222222222201$/)
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Frontend Engineer" }),
  ).toBeVisible()
  await expect(page.getByRole("link", { name: "Also on Arbeitnow" })).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-job-page.png` })
  await page.goto("/jobs/22222222-2222-4222-8222-222222222221")
  await expect(page).toHaveURL(/\/jobs\/22222222-2222-4222-8222-222222222201$/)
  await expect(page.getByText("What matches and what does not")).toBeVisible()

  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(
    violations.map(({ id, nodes }) => ({ id, where: nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([])
})

test("a job the user can't apply to is on its own shelf with its reason, and one that doesn't say is marked", async ({
  page,
}, info) => {
  await page.goto("/jobs")
  const list = page.getByRole("region", { name: "Job list" })
  await expect(
    list.getByRole("button", { name: /Design Systems Engineer/ }).getByText("Doesn’t say where"),
  ).toBeVisible()
  await expect(list.getByRole("button", { name: /Data Engineer/ })).toBeHidden()

  await page.goto("/jobs?show=elsewhere")
  const elsewhere = list.getByRole("button", { name: /Data Engineer/ })
  await expect(elsewhere).toContainText("Can’t apply: Remote, United States only")
  await expect(page.getByRole("combobox", { name: "Show" })).toHaveText(/Can.t apply/)
  await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-cant-apply.png` })
  if (info.project.name !== "dark") return

  await elsewhere.click()
  await list.getByRole("button", { name: "Move back", exact: true }).click()
  await expect(list.getByRole("button", { name: "Move back", exact: true })).toBeHidden()
  await page.goto("/jobs")
  await expect(list.getByRole("button", { name: /Data Engineer/ })).toBeVisible()
})

test("a job the user can't apply to says so on its page, with Move back and no model buttons", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "light", "the dark project moves it back")
  await page.goto("/jobs/22222222-2222-4222-8222-222222222208")
  const pane = page.getByRole("main")
  await expect(pane.getByText("Can’t apply", { exact: true })).toBeVisible()
  await expect(pane.getByRole("button", { name: "Move back" })).toBeVisible()
  await expect(pane.getByRole("button", { name: "Resume", exact: true })).toHaveCount(0)
  await expect(pane.getByRole("button", { name: /^Review/ })).toHaveCount(0)
})

test("Settings keeps where the user can work", async ({ page }, info) => {
  await page.goto("/settings")
  const card = page.getByRole("group", { name: "Jobs you can take" })
  await expect(page.getByRole("textbox", { name: "Country" })).toHaveValue("Bangladesh")
  await expect(card.getByRole("checkbox", { name: "Remote jobs open to APAC" })).toBeChecked()
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-settings-place.png` })
})

test("the Jobs page lists every job by shelf, and each filter is in the address", async ({
  page,
}, info) => {
  await page.goto("/jobs")
  const list = page.getByRole("region", { name: "Job list" })
  for (const title of ["Senior Frontend Engineer", "Design Systems Engineer", "React Developer"])
    await expect(list.getByRole("button", { name: new RegExp(title) })).toBeVisible()
  await expect(list.getByRole("button", { name: /Platform Engineer/ })).toBeHidden()
  await expect(list.getByRole("button", { name: /Staff Frontend Engineer/ })).toBeHidden()

  await page.getByRole("combobox", { name: "Proof" }).click()
  await page.getByRole("option", { name: "All proven", exact: true }).click()
  await expect(page).toHaveURL(/proof=all_proven/)
  await expect(list.getByRole("button", { name: /Design Systems Engineer/ })).toBeHidden()

  await page.goto("/jobs?show=older")
  await expect(list.getByRole("button", { name: /Platform Engineer/ })).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Show" })).toHaveText(/Older/)
  await page.goto("/jobs?show=closed")
  const closed = list.getByRole("button", { name: /Staff Frontend Engineer/ })
  await expect(closed).toBeVisible()
  await closed.click()
  await expect(list.getByRole("button", { name: "Review", exact: true })).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-closed-open.png` })
})

test("a trimmed job says so on its page and in its row, and links to the posting", async ({
  page,
}, info) => {
  const notice = /Trimmed: this job sat under Older or Closed for 90 days/
  await page.goto("/jobs/22222222-2222-4222-8222-222222222207")
  await expect(page.getByRole("heading", { level: 1, name: "Backend Engineer" })).toBeVisible()
  await expect(page.getByText(notice)).toBeVisible()
  await expect(page.getByRole("link", { name: "Open the posting" })).toHaveAttribute(
    "href",
    "https://example.com/jobs/7",
  )
  await expect(page.getByRole("button", { name: "Review", exact: true })).toBeHidden()
  await expect(page.getByText(/Not reviewed yet/)).toBeHidden()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-job-trimmed.png` })
  await expectNoViolations(page)

  await page.goto("/jobs?show=older")
  const list = page.getByRole("region", { name: "Job list" })
  await list.getByRole("button", { name: /Backend Engineer/ }).click()
  await expect(list.getByText(notice)).toBeVisible()
  await expect(list.getByRole("link", { name: "Open the posting" })).toBeVisible()
  await expect(list.getByRole("button", { name: "Review", exact: true })).toBeHidden()
  await expect(list.getByText(/Not reviewed yet/)).toBeHidden()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-trimmed-open.png` })
})

test.describe.serial("adding on the Jobs page", () => {
  test("a link to a job already found opens its chat at once, and heads what the user added", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "dark", "one add runs at a time")
    await page.goto("/jobs")
    const card = page.getByRole("region", { name: "Add a job" })
    await card
      .getByRole("textbox", { name: "A link to a job, or its posting" })
      .fill("https://example.com/jobs/2?utm_source=newsletter")
    await card.getByRole("button", { name: "Add", exact: true }).click()
    await expect(page).toHaveURL(chatAddress, { timeout: 30_000 })
    await expect(
      page.getByRole("heading", { level: 1, name: "Design Systems Engineer", exact: true }),
    ).toBeVisible()

    await page.goto("/jobs")
    const added = page.getByRole("region", { name: "Added by you" })
    await expect(added.getByRole("button").first()).toContainText("Design Systems Engineer")
    await expect(added.getByText(/Added by you, \d+ \w+/).first()).toBeVisible()
    await expect(
      page
        .getByRole("region", { name: "Job list" })
        .getByRole("button", { name: /Design Systems Engineer/ })
        .first(),
    ).toContainText(/Posted \d+ \w+ · Added by you, \d+ \w+ · Frontend/)
    await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-added.png` })

    await added
      .getByRole("button", { name: /Design Systems Engineer/ })
      .first()
      .click()
    await expect(page).toHaveURL(chatAddress)
  })

  test("a new link opens a chat where it is read, and says there why it could not be", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "dark", "one add runs at a time")
    await page.goto("/jobs")
    const card = page.getByRole("region", { name: "Add a job" })
    await card
      .getByRole("textbox", { name: "A link to a job, or its posting" })
      .fill("https://localhost/jobs/88")
    await card.getByRole("button", { name: "Add", exact: true }).click()
    await expect(page).toHaveURL(chatAddress, { timeout: 30_000 })
    await expect(
      page.getByRole("main").getByText("Add this job: https://localhost/jobs/88").last(),
    ).toBeVisible()
    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 60_000 })
    await page.screenshot({ path: `e2e/shots/${info.project.name}-chat-add-failed.png` })
  })

  test("several links show what is found and the cost of the rest first, and a link that fails says why", async ({
    page,
  }, info) => {
    test.skip(info.project.name === "dark", "one add runs at a time")
    await page.goto("/jobs")
    const card = page.getByRole("region", { name: "Add a job" })
    await card
      .getByRole("textbox", { name: "A link to a job, or its posting" })
      .fill("https://example.com/jobs/2?utm_source=friend\nhttps://localhost/jobs/77")
    await card.getByRole("button", { name: "Add", exact: true }).click()
    const waiting = card.getByRole("region", { name: "Waiting for your Go" })
    await expect(waiting.getByText("localhost/jobs/77")).toBeVisible({ timeout: 30_000 })
    await expect(waiting.getByText("Cost not known")).toBeVisible()
    await expect(card.getByRole("heading", { name: "Already found" })).toBeVisible()
    await expect(
      card.getByRole("button", { name: /Design Systems Engineer/ }).first(),
    ).toBeVisible()
    await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-add-several.png` })
    await expectNoViolations(page)

    await waiting.getByRole("button", { name: "Go" }).click()
    const added = card.getByRole("list", { name: "Links added" })
    await expect(added.getByRole("alert")).toBeVisible({ timeout: 30_000 })
    await expect(card.getByText("1 already found, 1 not added. Nothing was spent")).toBeVisible({
      timeout: 30_000,
    })
    await expect(added.getByRole("button", { name: /Design Systems Engineer/ })).toBeVisible()
    await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-added-several.png` })
    await expectNoViolations(page)
  })
})

test("several links wait for Go, and Cancel reads nothing", async ({ page }, info) => {
  await page.goto("/jobs")
  const card = page.getByRole("region", { name: "Add a job" })
  const field = card.getByRole("textbox", { name: "A link to a job, or its posting" })
  const waiting = card.getByRole("region", { name: "Waiting for your Go" })
  const links = `https://localhost/${info.project.name}/1\nhttps://localhost/${info.project.name}/2`
  await expect(async () => {
    await field.fill(links)
    await card.getByRole("button", { name: "Add", exact: true }).click()
    await expect(waiting).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 60_000 })
  await expect(waiting.getByRole("listitem")).toHaveCount(2)
  await expect(waiting.getByText("Total not known")).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-jobs-add-go.png` })
  await waiting.getByRole("button", { name: "Cancel" }).click()
  await expect(waiting).toHaveCount(0)
  await expect(
    card.getByRole("list", { name: "Links added" }).getByText(`localhost/${info.project.name}/1`),
  ).toHaveCount(0)
  await expect(field).toHaveValue(links)
})

test("a morning report's job opens its chat, and one from an older report is a plain row", async ({
  page,
}) => {
  await page.goto("/chat/33333333-3333-4333-8333-333333333302")
  const report = page.getByRole("main")
  await expect(report.getByText("Design Systems Engineer")).toBeVisible()
  await expect(report.getByRole("button", { name: /Design Systems Engineer/ })).toHaveCount(0)
  await report
    .getByRole("button", { name: /Senior Frontend Engineer/ })
    .first()
    .click()
  await expect(page).toHaveURL(chatAddress)
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Frontend Engineer", exact: true }),
  ).toBeVisible()
})

test("a job in a chat's card opens its chat", async ({ page }) => {
  await page.goto(seededChat)
  await page
    .getByRole("main")
    .getByRole("button", { name: /React Developer/ })
    .first()
    .click()
  await expect(page).toHaveURL(chatAddress)
  await expect(
    page.getByRole("heading", { level: 1, name: "React Developer", exact: true }),
  ).toBeVisible()
})

test("a next step that names a card's job runs in that job's chat and goes there", async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  await page.goto(seededChat)
  await page.getByRole("button", { name: "Write a resume for it" }).click()
  await expect(page).toHaveURL(chatAddress)
  await expect(
    page.getByRole("heading", { level: 1, name: "Senior Frontend Engineer", exact: true }),
  ).toBeVisible()
  await expect(
    page
      .getByRole("main")
      .getByText(/Write a resume for "Senior Frontend Engineer" at Quillstack/)
      .last(),
  ).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-chip-in-job-chat.png` })
})

test("a job's old address, under the search that found it, moves for good to the job's own", async ({
  request,
}) => {
  const answer = await request.get("/jobs/Frontend/22222222-2222-4222-8222-222222222201", {
    maxRedirects: 0,
  })
  expect(answer.status()).toBe(308)
  expect(answer.headers().location).toBe("/jobs/22222222-2222-4222-8222-222222222201")
})

test("Enter adds a suggested position and never starts the search", async ({ page }) => {
  await page.goto(seededChat)
  const card = page.locator("section").filter({ hasText: "Suggested positions" }).first()
  const field = card.getByRole("textbox", { name: "Add a position" })
  await field.fill("Team Lead")
  await field.press("Enter")
  await expect(card.getByRole("textbox", { name: "Position 3" })).toHaveValue("Team Lead")
  await expect(field).toHaveValue("")
  await expect(field).toBeFocused()
  await field.fill("Staff Engineer, Tech Lead")
  await card.getByRole("button", { name: "Add", exact: true }).click()
  await expect(card.getByRole("textbox", { name: "Position 5" })).toHaveValue("Tech Lead")
  await expect(card.getByRole("button", { name: "Search these 5 positions" })).toBeEnabled()
  await expect(page.getByText(/^Search "Frontend roles" for these positions/)).toHaveCount(0)
})

const mapNodes = {
  light: {
    rename: ["Design", "Figma", "Figma design"],
    spell: ["Infrastructure", "Docker", "containers"],
    merge: ["Testing", "Jest", "Playwright"],
    hide: ["Infrastructure", "GitHub Actions"],
    show: ["Frontend", "Sass"],
    gap: ["Infrastructure", "Kubernetes"],
    no: "Kafka",
    fact: [
      "Languages",
      "Python",
      "Wrote data scripts in Python for the finance team.",
      "Wrote data scripts in Python for the finance and payroll teams.",
    ],
    ask: ["Languages", "TypeScript"],
  },
  dark: {
    rename: ["Data", "Redis", "Redis cache"],
    spell: ["Data", "PostgreSQL", "psql"],
    merge: ["Testing", "Cypress", "Vitest"],
    hide: ["Backend", "Node.js"],
    show: ["Frontend", "Webpack"],
    gap: ["Infrastructure", "Terraform"],
    no: "Rust",
    fact: [
      "Frontend",
      "D3",
      "Built charts with D3 for the payouts dashboard.",
      "Built charts with D3 for the payouts and invoicing dashboards.",
    ],
    ask: ["Backend", "GraphQL"],
  },
}
const nodesFor = (theme: string) => mapNodes[theme as keyof typeof mapNodes]

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const clusterNamed = (cluster: string) => new RegExp(`^${escaped(cluster)}\\s*\\d+$`)
const nodeNamed = (name: string) => new RegExp(`^${escaped(name)}`)

async function openNode(page: Page, cluster: string, name: string) {
  await page.goto("/memory")
  const pane = page.getByRole("main")
  await pane.getByRole("button", { name: clusterNamed(cluster) }).click()
  await pane.getByRole("button", { name: nodeNamed(name) }).click()
  return pane.getByRole("region", { name, exact: true })
}

async function listed(page: Page, cluster: string, name: string) {
  await page.goto("/memory")
  const pane = page.getByRole("main")
  await pane.getByRole("button", { name: clusterNamed(cluster) }).click()
  return pane.getByRole("button", { name: nodeNamed(name) })
}

test("Memory draws the map and lists its nodes, and a node opens with its facts, connections and proof", async ({
  page,
}, info) => {
  await page.goto("/memory")
  const map = page.getByRole("img", { name: "Profile map" })
  await expect(map).toBeVisible()
  for (const name of ["React", "TypeScript", "ledger-ui", "Senior Frontend Engineer at Ledgerly"])
    await expect(map.getByText(name, { exact: true })).toBeVisible()

  const card = await openNode(page, "Frontend", "React")
  await expect(
    card.getByText(
      "Led the design system at Ledgerly used by six product teams, built in React and TypeScript.",
    ),
  ).toBeVisible()
  await expect(card.getByText("Proves 1 requirement across 1 job")).toBeVisible()
  await expect(card.getByRole("list", { name: "Connected to" })).toContainText("TypeScript")
  await page.screenshot({ path: `e2e/shots/${info.project.name}-memory-node.png`, fullPage: true })

  await page.goto("/memory")
  await map.getByText("Mentoring", { exact: true }).click()
  await expect(page.getByRole("region", { name: "Mentoring", exact: true })).toBeVisible()
})

test("Memory below the narrow breakpoint lists its nodes without the map, and a node opens", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 767, height: 900 })
  const card = await openNode(page, "Frontend", "React")
  await expect(card.getByText("Proves 1 requirement across 1 job")).toBeVisible()
  await expect(card.getByRole("list", { name: "Connected to" })).toContainText("TypeScript")
  for (const action of ["Rename", "Merge into", "Hide", "Ask in chat"])
    await expect(card.getByRole("button", { name: action, exact: true })).toBeVisible()
  await expect(page.locator('svg[aria-label="Profile map"]')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(767)
  await page.screenshot({ path: `e2e/shots/${info.project.name}-memory-narrow.png` })

  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.length }))).toEqual([])

  await page.setViewportSize({ width: 768, height: 900 })
  await expect(page.getByRole("img", { name: "Profile map" })).toBeVisible()
})

test("a node renamed, re-spelled, merged and hidden on Memory stays so after a reload", async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const nodes = nodesFor(info.project.name)
  const pane = page.getByRole("main")

  const [renameIn, renamed, newName] = nodes.rename
  let card = await openNode(page, renameIn, renamed)
  await card.getByRole("button", { name: "Rename" }).click()
  await card.getByRole("textbox", { name: "Name" }).fill(newName)
  await card.getByRole("button", { name: "Save" }).click()
  await expect(pane.getByRole("status")).toHaveText("Saved")
  await expect(await listed(page, renameIn, newName)).toBeVisible()

  const [spellIn, spelled, spelling] = nodes.spell
  card = await openNode(page, spellIn, spelled)
  await card.getByRole("button", { name: "Spellings" }).click()
  const field = card.getByRole("textbox", { name: "Spellings, separated by commas" })
  await field.fill(`${await field.inputValue()}, ${spelling}`)
  await card.getByRole("button", { name: "Save" }).click()
  await expect(pane.getByRole("status")).toHaveText("Saved")
  card = await openNode(page, spellIn, spelled)
  await expect(card).toContainText(spelling)

  const [mergeIn, merged, into] = nodes.merge
  card = await openNode(page, mergeIn, merged)
  await card.getByRole("button", { name: "Merge into" }).click()
  await card.getByRole("textbox", { name: "Merge into" }).fill(into)
  await card.getByRole("button", { name: "Save" }).click()
  await expect(pane.getByRole("region", { name: merged, exact: true })).toHaveCount(0)
  await expect(await listed(page, mergeIn, merged)).toHaveCount(0)
  card = await openNode(page, mergeIn, into)
  await expect(card).toContainText(merged)

  const [hideIn, hidden] = nodes.hide
  card = await openNode(page, hideIn, hidden)
  await card.getByRole("button", { name: "Hide" }).click()
  await expect(card).toBeHidden()
  await expect(await listed(page, hideIn, hidden)).toHaveCount(0)
  await expect(await listed(page, "Hidden", hidden)).toBeVisible()
  await expect(
    page.getByRole("img", { name: "Profile map" }).getByText(hidden, { exact: true }),
  ).toHaveCount(0)

  const [showIn, shown] = nodes.show
  await listed(page, "Hidden", shown)
  await pane
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: nodeNamed(shown) }) })
    .getByRole("button", { name: "Show" })
    .click()
  await expect(
    page.getByRole("img", { name: "Profile map" }).getByText(shown, { exact: true }),
  ).toBeVisible()
  await expect(await listed(page, showIn, shown)).toBeVisible()
})

test("a node's panel offers the spellings its facts keep proving and lists its retrieval boosts", async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const [phrase, other] =
    info.project.name === "light"
      ? ["data layers", "query language"]
      : ["query language", "data layers"]
  const boost =
    'Offer "Built GraphQL data layers for the invoicing and payouts products at Ledgerly." when a message mentions "payouts"'
  let card = await openNode(page, "Backend", "GraphQL")
  await expect(card.getByText(boost)).toBeVisible()
  await expect(card.getByRole("button", { name: "Switch off" })).toBeVisible()
  const suggested = (text: string) =>
    card.getByRole("listitem").filter({ hasText: "proved by its facts" }).filter({ hasText: text })
  const row = suggested(phrase)
  await expect(row).toContainText("proved by its facts in 3 jobs")
  await page.screenshot({ path: `e2e/shots/${info.project.name}-memory-suggested.png` })
  await row.getByRole("button", { name: info.project.name === "light" ? "Add" : "Dismiss" }).click()
  await expect(suggested(phrase)).toHaveCount(0)
  card = await openNode(page, "Backend", "GraphQL")
  if (info.project.name === "light") await expect(card).toContainText(`Also ${phrase}`)
  else await expect(card).not.toContainText(`Also ${phrase}`)
  await expect(suggested(phrase)).toHaveCount(0)
  await expect(suggested(other).or(card.getByText(`Also ${other}`))).not.toHaveCount(0)

  const learning = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: boost })
    .filter({ hasText: "Offered first" })
  await expect(learning.getByText("Offered first")).toBeVisible()
  await expect(
    learning.getByText(
      "Fact: Built GraphQL data layers for the invoicing and payouts products at Ledgerly.",
    ),
  ).toBeVisible()
})

test("Not proof beside a cited fact leaves the requirement open, saying why", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "light", "corrected once")
  await page.goto("/jobs/22222222-2222-4222-8222-222222222205")
  const requirement = page.getByRole("listitem").filter({ hasText: "Container deployments" })
  await expect(
    requirement.getByText("Deployed Node.js services with Docker and GitHub Actions."),
  ).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-not-proof.png` })
  const button = requirement.getByRole("button", { name: "Not proof of Container deployments" })
  await button.click()
  await expect(requirement.getByText("You said the facts shown do not prove it.")).toBeVisible()
  await page.reload()
  const corrected = page.getByRole("listitem").filter({ hasText: "Container deployments" })
  await expect(corrected.getByText("You said the facts shown do not prove it.")).toBeVisible()
  await expect(corrected.getByText("open", { exact: true })).toBeVisible()
})

test("a fact edited in a node's card changes on Profile", async ({ page }, info) => {
  test.setTimeout(90_000)
  const [cluster, name, before, after] = nodesFor(info.project.name).fact
  const card = await openNode(page, cluster, name)
  await card.getByRole("button", { name: nodeNamed(before) }).click()
  await card.getByRole("textbox", { name: "Fact" }).fill(after)
  await card.getByRole("button", { name: "Save" }).click()
  await expect(card.getByText(after, { exact: true })).toBeVisible({ timeout: 60_000 })
  await page.goto("/profile")
  await expect(page.getByText(after, { exact: true })).toBeVisible()
  await expect(page.getByText(before, { exact: true })).toHaveCount(0)
})

test("an amber node opens its gap question: Yes says what it saved, Undo takes it back, and a yes makes it an ordinary node", async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const [cluster, term] = nodesFor(info.project.name).gap
  const question = `Have you worked with ${term}?`
  const fact = `Has worked with ${term}`
  const pane = page.getByRole("main")
  const map = page.getByRole("img", { name: "Profile map" })
  const drawn = () => map.getByText(term, { exact: true })
  const opened = async () => {
    await page.goto("/memory")
    await expect(drawn()).toHaveClass(/fill-open-ink/)
    await drawn().click()
    return pane.getByRole("region", { name: term, exact: true })
  }

  await page.goto("/memory")
  await expect(drawn()).toBeVisible()
  await expect(
    pane.getByRole("listitem").filter({ hasText: question }).getByRole("button", { name: "Yes" }),
  ).toHaveCount(0)
  let node = await opened()
  await node.getByRole("button", { name: "Yes" }).click()
  const saved = node.getByRole("status").filter({ hasText: `Saved to your profile: ${fact}` })
  await expect(saved).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: `e2e/shots/${info.project.name}-gap-saved.png` })

  await node.getByRole("button", { name: "Undo" }).click()
  await expect(node.getByText(question, { exact: true })).toBeVisible()
  await page.goto("/profile")
  await expect(page.getByText(fact, { exact: true })).toHaveCount(0)

  node = await opened()
  await node.getByRole("button", { name: "Yes" }).click()
  await expect(saved).toBeVisible({ timeout: 60_000 })
  await expect(saved).toHaveCount(0, { timeout: 15_000 })
  await expect(drawn()).not.toHaveClass(/fill-open-ink/)
  const card = await openNode(page, cluster, term)
  await expect(card).toContainText(fact)
})

test("No on an amber node takes it off the map for good, and questions that name no term stay beside it", async ({
  page,
}, info) => {
  const term = nodesFor(info.project.name).no
  await page.goto("/memory")
  const pane = page.getByRole("main")
  const map = page.getByRole("img", { name: "Profile map" })
  await expect(
    pane
      .getByRole("listitem")
      .filter({ hasText: "Can you work across time zones?" })
      .getByRole("button", { name: "Yes" }),
  ).toBeVisible()
  await expect(map.getByText(term, { exact: true })).toBeVisible()
  await expect(map.getByText("Elixir", { exact: true })).toHaveCount(0)
  await page.screenshot({ path: `e2e/shots/${info.project.name}-memory-gaps.png`, fullPage: true })

  await map.getByText(term, { exact: true }).click()
  const node = pane.getByRole("region", { name: term, exact: true })
  await node.getByRole("button", { name: "No" }).click()
  await expect(map.getByText(term, { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(map.getByText("React", { exact: true })).toBeVisible()
  await expect(map.getByText(term, { exact: true })).toHaveCount(0)
  await expect(pane.getByText(`Have you worked with ${term}?`)).toHaveCount(0)
})

test("a posting that asks for a link the user lacks asks them to add it; instructions are never asked", async ({
  page,
}) => {
  await page.goto("/")
  const today = page.getByRole("complementary", { name: "Today" })
  const prompt = today.getByRole("listitem").filter({ hasText: "Add your LinkedIn profile" })
  await expect(prompt).toBeVisible()
  await expect(today.getByText(/Add your GitHub|GitHub profile/)).toHaveCount(0)
  await expect(today.getByText(/cover letter/i)).toHaveCount(0)
  await prompt.getByRole("link", { name: "Add" }).click()
  await expect(page).toHaveURL(/\/profile#links$/)
  await expect(page.locator("#links").getByText("Links", { exact: true })).toBeVisible()
})

test("Ask in chat on a node opens a chat holding the node's card", async ({ page }, info) => {
  test.setTimeout(150_000)
  const [cluster, name] = nodesFor(info.project.name).ask
  const card = await openNode(page, cluster, name)
  await card.getByRole("button", { name: "Ask in chat" }).click()
  await expect(page).toHaveURL(chatAddress, { timeout: 30_000 })
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()
  const pane = page.getByRole("main")
  await expect(pane.getByText(`What do you know about ${name}?`)).toBeVisible()
  await expect(pane.getByRole("region", { name, exact: true })).toBeVisible()
  await page.screenshot({ path: `e2e/shots/${info.project.name}-memory-ask.png` })
})

for (const [width, name] of [
  [1512, "wide"],
  [375, "phone"],
] as const)
  test(`a failure's words never run under its buttons, ${name}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(failedChat)
    const alert = page.getByRole("alert").filter({ hasText: "turning requests down" })
    const words = (await alert.locator('[data-slot="alert-description"]').boundingBox())!
    const buttons = alert.getByRole("button")
    await expect(buttons).toHaveCount(2)
    for (const button of await buttons.all()) {
      const box = (await button.boundingBox())!
      const apart =
        box.x >= words.x + words.width ||
        words.x >= box.x + box.width ||
        box.y >= words.y + words.height ||
        words.y >= box.y + box.height
      expect(apart, `${await button.textContent()} overlaps the words`).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    await alert.screenshot({ path: `e2e/shots/${info.project.name}-chat-failed-${name}.png` })
  })

test("an ATS check with no resume waits behind the resume on one card, with both costs and Go", async ({
  page,
}) => {
  await page.goto(behindChat)
  const card = page.getByRole("region", { name: "Waiting for your Go" })
  await expect(page.getByRole("region", { name: "Needs you", exact: true })).toHaveCount(1)
  const rows = card.getByRole("listitem")
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText("Write a resume")
  await expect(rows.nth(0)).toContainText("about $0.039")
  await expect(rows.nth(1)).toContainText("Run the ATS check")
  await expect(rows.nth(1)).toContainText("under $0.001")
  await expect(rows.nth(1)).not.toContainText("about")
  await expect(card.getByText("About $0.039 in all")).toBeVisible()
  await expect(card.getByRole("button", { name: "Go" })).toBeVisible()
  await expect(card.getByRole("button", { name: "Cancel" })).toBeVisible()
})

test("ATS check pressed on a job with no resume opens its chat, where the resume and the check wait for Go", async ({
  page,
}, info) => {
  const job = info.project.name === "light" ? "203" : "204"
  await page.goto(`/jobs/22222222-2222-4222-8222-222222222${job}`)
  await page.getByRole("button", { name: "ATS check" }).click()
  await expect(page).toHaveURL(chatAddress)
  const rows = page.getByRole("region", { name: "Waiting for your Go" }).getByRole("listitem")
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText("Write a resume")
  await expect(rows.nth(1)).toContainText("Run the ATS check")
  await page.screenshot({ path: `e2e/shots/${info.project.name}-chat-ats-pressed.png` })
})

test("a written resume's PDF is one page in the template, and its text reads back cleanly", async ({
  page,
}, info) => {
  const pdf = `/api/documents?jobId=22222222-2222-4222-8222-222222222201&kind=resume`
  const bytes = await (await page.request.get(pdf)).body()
  const read = await extractText(new Uint8Array(bytes), { mergePages: false })
  expect(read.totalPages).toBe(1)
  const text = read.text[0]
  for (const heading of ["SUMMARY", "TECHNICAL SKILLS", "EXPERIENCE", "PROJECTS", "EDUCATION"])
    expect(text).toContain(heading)
  expect(text).toContain("Senior Frontend Engineer 2021 – 2024")
  expect(text).toContain("• Led the design system used by six product teams")
  expect(text).toContain("github.com/jordanrivera")

  await page.route("**/__pdfjs.mjs", (route) =>
    route.fulfill({ path: "node_modules/unpdf/dist/pdfjs.mjs", contentType: "text/javascript" }),
  )
  await page.route("**/__pdf-page", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Resume PDF</title><body style="margin:0;background:#888">
<canvas id="page" style="display:block;margin:16px auto;background:#fff"></canvas>
<script type="module">
  const pdfjs = await import("/__pdfjs.mjs")
  const data = new Uint8Array(await (await fetch(${JSON.stringify(pdf)})).arrayBuffer())
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
  const first = await doc.getPage(1)
  const viewport = first.getViewport({ scale: 1.5 })
  const canvas = document.getElementById("page")
  canvas.width = viewport.width
  canvas.height = viewport.height
  await first.render({ canvasContext: canvas.getContext("2d"), viewport }).promise
  document.body.dataset.drawn = "yes"
</script></body></html>`,
    }),
  )
  await page.setViewportSize({ width: 960, height: 1220 })
  await page.goto("/__pdf-page")
  await expect(page.locator("body[data-drawn=yes]")).toBeAttached({ timeout: 15_000 })
  await page.screenshot({ path: `e2e/shots/${info.project.name}-resume-pdf.png` })
})

test("a written resume's card shows each role with its dates and bullets, and what was removed", async ({
  page,
}, info) => {
  await page.goto(resumeChat)
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Resume", exact: true }),
  })
  await expect(card.getByText("Senior Frontend Engineer", { exact: true })).toBeVisible()
  await expect(card.getByText("2021 – 2024")).toBeVisible()
  await expect(card.getByText("Ledgerly, Lisbon, Portugal")).toBeVisible()
  await expect(card.getByText("1 line removed")).toBeVisible()
  await card.screenshot({ path: `e2e/shots/${info.project.name}-resume-card.png` })
})
