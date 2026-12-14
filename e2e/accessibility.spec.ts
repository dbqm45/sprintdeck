import AxeBuilder from "@axe-core/playwright";
import type { Page, TestInfo } from "@playwright/test";
import { addItem, card, createRoom, expect, joinRoom, person, test, view, violationsOf, watchViolations } from "./helpers";

// Every page in the suite's look (K2 of the suite redesign, dbqm45/pdi docs/plan-redesign-suity.md) checked the same
// way as the suite's other apps: axe-core (WCAG 2.0/2.1 A and AA) fails on a serious or critical problem and prints the
// rest, and there is no horizontal scroll, no script error and nothing the Content Security Policy blocks. Desktop and
// a phone; a screenshot of each goes into the report.

const PHONE = { width: 390, height: 844 };
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/**
 * Starts watching a page for policy violations and script errors; returns the error list. A refusal from Supabase's
 * API is the app's to handle (a visitor who has not joined yet gets a 403 and sees the join screen), so the browser's
 * "Failed to load resource" line for it is not an error here; any other failed load is.
 */
async function watch(page: Page) {
  await watchViolations(page);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const handled = message.text().startsWith("Failed to load resource") && /\/(rest|auth)\/v1\//.test(message.location().url);
    if (!handled) errors.push(`${message.text()} ${message.location().url}`);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function check(page: Page, errors: string[], name: string, testInfo: TestInfo) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  for (const v of violations.filter((v) => !blocking.includes(v))) {
    console.log(`${name}: ${v.impact} ${v.id} — ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  }
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  expect(
    blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    `${name}: axe`,
  ).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name}: horizontal scroll`).toBeLessThanOrEqual(0);
  expect(await violationsOf(page), `${name}: blocked by the policy`).toEqual([]);
  expect(errors, `${name}: script errors`).toEqual([]);
}

for (const [size, viewport] of [
  ["desktop", { width: 1280, height: 900 }],
  ["phone", PHONE],
] as const) {
  test(`the pages around the room pass the checks on a ${size}`, async ({ browser }, testInfo) => {
    const page = await person(browser, viewport);
    const errors = await watch(page);

    await page.goto("/");
    await expect(page.getByRole("button", { name: "Create room" })).toBeVisible();
    await check(page, errors, `${size} start`, testInfo);

    await page.goto("/simulator");
    await expect(view(page).getByText("Worth checking the differences in assumptions")).toBeVisible();
    await check(page, errors, `${size} simulator`, testInfo);
    if (size === "phone") {
      // The menu folds on a phone and opens without script.
      await expect(page.getByRole("link", { name: "Simulator" })).toBeHidden();
      await page.getByTitle("Menu").click();
      await expect(page.getByRole("link", { name: "Simulator" })).toBeVisible();
      await check(page, errors, `${size} simulator, menu open`, testInfo);
    }

    await page.goto("/auth/suite/done#error=not-member");
    // Next.js keeps an empty route announcer with role="alert" outside <main>.
    await expect(view(page).getByRole("alert")).toContainText("not a member");
    await expect(page.getByRole("link", { name: "Try again" })).toBeVisible();
    await check(page, errors, `${size} suite sign-in refused`, testInfo);

    await page.goto("/from-pdi");
    await expect(page.getByRole("link", { name: "Sign in with the suite" })).toBeVisible();
    await check(page, errors, `${size} room from DI Decision`, testInfo);
  });
}

// The narrowest phones still in use: the start page and the simulator fit without a sideways scroll (the longest
// verdict wraps), and the verdict pill stays inside its card.
for (const width of [320, 360]) {
  test(`the start page and the simulator fit a ${width} px phone`, async ({ browser }) => {
    const page = await person(browser, { width, height: 760 });
    for (const path of ["/", "/simulator"]) {
      await page.goto(path);
      await expect(page.locator("main .dis-pill").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width} px: horizontal scroll`).toBeLessThanOrEqual(0);
      const outside = await page.evaluate(() =>
        [...document.querySelectorAll("main .dis-pill")].filter((pill) => {
          const card = pill.closest(".overflow-hidden");
          return card !== null && pill.getBoundingClientRect().right > card.getBoundingClientRect().right;
        }).length,
      );
      expect(outside, `${path} at ${width} px: a pill wider than its card`).toBe(0);
    }
  });
}

test("the room passes the checks in every state, for the host on a desktop and a guest on a phone", async ({
  browser,
}, testInfo) => {
  const host = await person(browser, { width: 1280, height: 900 });
  const guest = await person(browser, PHONE);
  const hostErrors = await watch(host);
  const guestErrors = await watch(guest);
  const both = async (state: string) => {
    await check(host, hostErrors, `host, ${state}`, testInfo);
    await check(guest, guestErrors, `guest, ${state}`, testInfo);
  };

  const { slug } = await createRoom(host, "Accessibility refinement", "Anna");
  await guest.goto(`/r/${slug}`);
  await expect(guest.getByRole("button", { name: "Join room" })).toBeVisible();
  await check(guest, guestErrors, "guest, join screen", testInfo);

  await joinRoom(guest, slug, "Ben");
  await addItem(host, "Payment retries for failed cards");
  await addItem(host, "Refund flow");
  await expect(view(guest).getByText("Waiting for the host to start voting.")).toBeVisible();
  await both("before voting");

  await host.getByRole("button", { name: "Start voting" }).click();
  await card(host, "5").click();
  await expect(view(guest).getByText("Your card")).toBeVisible();
  await both("voting");

  await card(guest, "8").click();
  await expect(view(host).getByText("Everyone has voted")).toBeVisible();
  await host.getByRole("button", { name: "Reveal cards" }).click();
  await expect(view(guest).getByText("suggested ·", { exact: true })).toBeVisible();
  await both("revealed");

  await host.getByRole("button", { name: /^Confirm / }).click();
  await expect(guest.getByRole("heading", { name: "Refund flow" })).toBeVisible();
  await host.getByRole("button", { name: "Start voting" }).click();
  await card(host, "3").click();
  await card(guest, "3").click();
  await expect(view(host).getByText("Everyone has voted")).toBeVisible();
  await host.getByRole("button", { name: "Reveal cards" }).click();
  await host.getByRole("button", { name: "Confirm 3" }).click();
  await expect(view(host).getByText("Every item is estimated or skipped.")).toBeVisible();
  await both("every item done");

  await host.getByRole("button", { name: "End session" }).click();
  await expect(view(guest).getByText("This session has ended.")).toBeVisible();
  await both("summary");
});
