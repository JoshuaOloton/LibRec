import { expect, test, type Page } from "@playwright/test";
import { STAFF_EMAIL, STAFF_PASSWORD } from "./staff-account";

/** Staff pages (FR10, FR11): the sidebar, the books table with its side panel, and Statistics with its range switch. */

async function logInAsStaff(page: Page) {
  // No page-in or scroll-reveal motion: full-page screenshots show every panel, and the reduced-motion path is used.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login?callbackUrl=%2Fadmin%2Fbooks");
  await page.getByLabel("Email").fill(STAFF_EMAIL);
  await page.getByLabel("Password").fill(STAFF_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/admin\/books/);
}

test("Manage books: table, add panel and edit panel with remove", async ({ page }, info) => {
  await logInAsStaff(page);
  const staffNav = page.getByRole("navigation", { name: "Staff" });
  await expect(staffNav.getByRole("link", { name: "Manage books" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Manage books" })).toBeVisible();
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(7); // header + six fixture books
  const page0 = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(page0[0]).toBeLessThanOrEqual(page0[1]); // only the table scrolls sideways on a phone, never the page

  await page.getByRole("link", { name: "Add a book" }).click();
  await expect(page.getByRole("heading", { name: "Add a book" })).toBeVisible();
  await expect(page.getByLabel("Title")).toBeVisible();
  await page.screenshot({ path: info.outputPath("manage-books-add.png"), fullPage: true });

  await page.getByRole("link", { name: /^Remove / }).first().click();
  await expect(page.getByRole("heading", { name: "Book details" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toContainText("can’t be undone");
  // Only the table scrolls sideways on a phone, never the page.
  const withPanel = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(withPanel[0]).toBeLessThanOrEqual(withPanel[1]);
  await page.getByRole("button", { name: "Keep book" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.getByRole("link", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "Book details" })).toHaveCount(0);
});

test("Statistics: KPI tiles, panels and the range switch", async ({ page }, info) => {
  await logInAsStaff(page);
  await page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Statistics" }).click();
  await expect(page.getByRole("heading", { name: "Statistics", level: 1 })).toBeVisible();
  for (const name of ["Activity over time", "Most borrowed", "Most rated", "What members are being shown", "Not borrowed or rated yet"]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  const range = page.getByRole("navigation", { name: "Time range" });
  await expect(range.getByRole("link", { name: "All time" })).toHaveAttribute("aria-current", "true");
  // The all-time chart spans many months; its axis labels must not widen the page past the screen.
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1]);
  await page.screenshot({ path: info.outputPath("statistics-all.png"), fullPage: true });

  await range.getByRole("link", { name: "This year" }).click();
  await expect(page).toHaveURL(/range=year/);
  await expect(range.getByRole("link", { name: "This year" })).toHaveAttribute("aria-current", "true");
});

test("staff dark mode switch sits in the sidebar and is remembered", async ({ page }) => {
  await logInAsStaff(page);
  const toggle = page.locator("aside.side").getByRole("button", { name: /mode/ });
  const before = await page.evaluate(() => document.documentElement.classList.contains("dark"));
  await toggle.click();
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!before);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(!before);
});
