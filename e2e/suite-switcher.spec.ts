import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// supabase-js keeps the session under sb-<first label of the Supabase host>-auth-token; the e2e stack is 127.0.0.1.
const STORAGE_KEY = "sb-127-auth-token";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** A session as Supabase Auth gives it after the suite's sign-in (provider keycloak). */
function session(anonymous = false) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: "e2e-not-a-real-token",
    refresh_token: "e2e-not-a-real-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: {
      id: "00000000-0000-4000-8000-000000000002",
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: anonymous,
      app_metadata: anonymous ? { provider: "anonymous", providers: ["anonymous"] } : { provider: "keycloak", providers: ["keycloak"] },
      user_metadata: { name: "Ada Lovelace" },
      created_at: new Date().toISOString(),
    },
  };
}

/** What GET /api/suite/apps answers once the identity service gave the person's list. */
const APPS = {
  organization: "acme",
  current: "sprintdeck",
  apps: [
    { app: "di-decision", name: "DI Decision", url: "https://decision.example.dev", access: true },
    { app: "di-release", name: "DI Release", url: "https://release.example.dev", access: false },
    { app: "sprintdeck", name: "Sprintdeck", url: "https://sprintdeck.example.dev", access: true },
    { app: "di-channels", name: "DI Channels", url: null, access: true },
  ],
};

async function signedIn(page: Page, anonymous = false) {
  const asked: (string | null)[] = [];
  await page.route("**/api/suite/apps", async (route) => {
    asked.push(route.request().headers().authorization ?? null);
    await route.fulfill({ json: anonymous ? { apps: null } : APPS });
  });
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(session(anonymous))]);
  return asked;
}

test("a person signed in through the suite opens the app switcher", async ({ page }) => {
  const asked = await signedIn(page);
  await page.goto("/");
  const grid = page.getByRole("navigation").getByLabel("DI Suite applications");
  await expect(grid).toBeVisible();
  expect(asked).toEqual(["Bearer e2e-not-a-real-token"]);

  await grid.click();
  const menu = page.locator(".dis-switcher");
  await expect(menu).toBeVisible();
  await expect(menu.getByText("acme")).toBeVisible();
  await expect(menu.getByRole("link", { name: "DI Decision" })).toHaveAttribute("href", "https://decision.example.dev");
  await expect(menu.locator('[aria-current="page"]')).toContainText("Sprintdeck");
  await expect(menu.getByText("No access")).toBeVisible();
  await expect(menu.getByText("No page here")).toBeVisible();
  await expect(menu.getByRole("link", { name: "DI Release" })).toHaveCount(0);

  const { violations } = await new AxeBuilder({ page }).include(".dis-switcher").withTags(TAGS).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await grid.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(menu).toBeHidden();
});

test("the anonymous session of a room gets no app switcher and asks for none", async ({ page }) => {
  const asked = await signedIn(page, true);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Simulator" })).toBeVisible();
  await expect(page.getByLabel("DI Suite applications")).toHaveCount(0);
  expect(asked).toEqual([]);
});
