import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

const seen = (page: Page) =>
  page.waitForResponse(
    (answer) => answer.request().method() === "POST" && new URL(answer.url()).pathname === "/jobs",
  )

async function noViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(
    violations.map(({ id, nodes }) => ({ id, where: nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([])
}

test("jobs found since Jobs was last opened say New on that load only, and keep it through a filter", async ({
  page,
}) => {
  const opened = seen(page)
  await page.goto("/jobs")
  await opened
  const list = page.getByRole("region", { name: "Job list" })
  const row = (title: string) => list.getByRole("button", { name: new RegExp(title) })
  const marks = list.getByText("New", { exact: true })
  await expect(row("Senior Frontend Engineer")).toContainText("New")
  await expect(row("React Developer")).toContainText("New")
  await expect(row("Design Systems Engineer")).not.toContainText("New")
  await expect(marks).toHaveCount(2)

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /dark/ : /^(?!.*dark)/)
    await page.screenshot({ path: `e2e/shots/${colorScheme}-jobs-new.png` })
    await noViolations(page)
  }

  const filtered = seen(page)
  await page.getByRole("combobox", { name: "Sort" }).click()
  await page.getByRole("option", { name: "By date", exact: true }).click()
  await expect(page).toHaveURL(/sort=date/)
  await filtered
  await expect(marks).toHaveCount(2)

  await page.reload()
  await expect(row("Senior Frontend Engineer")).toBeVisible()
  await expect(marks).toHaveCount(0)
})
