import { expect, test, type Page } from "@playwright/test";

/**
 * TC15 / NFR2: a first-time patron gets a recommendation within three interactions of landing.
 * "Landing" is the onboarding screen a new account arrives on; an interaction is one click on it
 * (a subject chip, a star rating, or the button that goes to Your shelf).
 */

let counter = 0;

async function register(page: Page) {
  const email = `tc15-${Date.now()}-${counter++}@example.com`;
  await page.goto("/register");
  await page.getByLabel("Name").fill("Test Patron");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
}

async function expectShelfWithReasons(page: Page, reason: RegExp) {
  await expect(page).toHaveURL(/\/recommendations$/);
  await expect(page.getByRole("heading", { name: "Your shelf" })).toBeVisible();
  // The top pick, then one card per further pick; every one carries a reason note.
  const top = page.locator("section[aria-labelledby='top-pick']");
  await expect(top).toBeVisible();
  await expect(page.getByText("Top pick")).toBeVisible();
  const picks = page.getByRole("list", { name: "More picks" }).getByRole("listitem");
  const total = 1 + (await picks.count());
  await expect(page.locator("main [data-reason]")).toHaveCount(total);
  await expect(top.locator("[data-reason]")).toHaveText(reason);
}

test("TC15: picking subjects gives a recommendation within 3 interactions", async ({ page }) => {
  await register(page);
  let interactions = 0;

  await page.locator("label", { hasText: /^Fantasy$/ }).click();
  interactions++;
  await page.locator("label", { hasText: /^Science fiction$/ }).click();
  interactions++;
  await page.getByRole("button", { name: "See my shelf" }).click();
  interactions++;

  await expectShelfWithReasons(page, /^Matches your interest in /);
  expect(interactions).toBeLessThanOrEqual(3);
});

test("TC15: rating a book gives a recommendation within 3 interactions", async ({ page }) => {
  await register(page);
  let interactions = 0;

  await page.getByRole("tab", { name: "Rate books I've read" }).click();
  interactions++;
  // The rating buttons are disabled until the page has hydrated, so Playwright's click waits instead of being lost.
  await page.getByRole("radiogroup").first().getByRole("radio", { name: "4 stars" }).click();
  interactions++;
  await expect(page.getByRole("status")).toContainText("Rated 4★");
  await page.getByRole("link", { name: "See my shelf" }).click();
  interactions++;

  await expectShelfWithReasons(page, /^Because you rated /);
  expect(interactions).toBeLessThanOrEqual(3);
});

test("star ratings are disabled until the page can handle a tap (no taps are silently lost)", async ({ page, browser }) => {
  await register(page);
  const state = await page.context().storageState();

  // Without JavaScript the page never hydrates: the server-rendered stars must already be disabled. (The book page:
  // onboarding's rating tab can't be opened without JavaScript.)
  // Fixture book ids aren't fixed, so take a book's address from the catalogue (which needs JavaScript to stream in).
  await page.goto("/catalogue");
  const bookPath = await page.locator("main a.card").first().getAttribute("href");
  const noJs = await browser.newContext({ storageState: state, javaScriptEnabled: false });
  const bare = await noJs.newPage();
  await bare.goto(new URL(bookPath!, page.url()).toString());
  const stars = bare.getByRole("radiogroup", { name: "Rate this book" }).getByRole("radio");
  await expect(stars).toHaveCount(5);
  for (const star of await stars.all()) await expect(star).toBeDisabled();
  await noJs.close();

  // With JavaScript they become usable once hydrated, on the book page and on onboarding.
  await page.goto(bookPath!);
  await expect(page.getByRole("radiogroup", { name: "Rate this book" }).getByRole("radio", { name: "3 stars" })).toBeEnabled();
  await page.goto("/onboarding");
  await page.getByRole("tab", { name: "Rate books I've read" }).click();
  await expect(page.getByRole("radiogroup").first().getByRole("radio", { name: "3 stars" })).toBeEnabled();
});

test("a patron with no history who opens Your shelf is sent to onboarding", async ({ page }) => {
  await register(page);
  await page.goto("/recommendations");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "What do you like to read?" })).toBeVisible();
});

test("the book page shows More like this with a reason note on each book", async ({ page }) => {
  await page.goto("/catalogue");
  await page.locator("main a.card").first().click();
  await expect(page.getByRole("heading", { name: "More like this" })).toBeVisible();
  const section = page.locator("section[aria-labelledby='more-like-this']");
  const notes = section.locator("[data-reason]");
  await expect(notes.first()).toHaveText(/^Similar to /);
  expect(await notes.count()).toBe(await section.locator("a.card").count());
});
