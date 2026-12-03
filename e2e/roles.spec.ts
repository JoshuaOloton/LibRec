import { expect, test } from "@playwright/test";
import { STAFF_EMAIL, STAFF_PASSWORD } from "./staff-account";

/** Staff and members keep to their own areas (lib/roles.ts). */

test("staff land in the staff pages and can't open the member pages", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(STAFF_EMAIL);
  await page.getByLabel("Password").fill(STAFF_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/admin\/books$/);

  for (const path of ["/recommendations", "/onboarding", "/loans", "/login"]) {
    await page.goto(path);
    await expect(page, `${path} sends staff back`).toHaveURL(/\/admin\/books$/);
  }

  // The public Book page shows a staff note in place of Borrow and rating.
  await page.goto("/catalogue");
  await page.locator("a.card").first().click();
  await expect(page.getByRole("heading", { name: "Staff view" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Borrow/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Your shelf" })).toHaveCount(0);

  await page.goto("/admin/books");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin/books");
  await expect(page).toHaveURL(/\/login/);
});

test("members can't open the staff pages", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Name").fill("Role Check");
  await page.getByLabel("Email").fill(`roles-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.getByLabel("Password").fill("e2e-member-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/);

  for (const path of ["/admin", "/admin/books", "/admin/statistics"]) {
    await page.goto(path);
    await expect(page, `${path} sends members back`).toHaveURL(/\/catalogue$/);
  }
});
