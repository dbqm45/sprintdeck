import { expect, test } from "@playwright/test";

// supabase-js keeps the session under sb-<first label of the Supabase host>-auth-token; the e2e stack is 127.0.0.1.
const STORAGE_KEY = "sb-127-auth-token";

/** A session as Supabase Auth gives it after the suite's sign-in (provider keycloak, the ID token's claims). */
function suiteSession() {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: "e2e-not-a-real-token",
    refresh_token: "e2e-not-a-real-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: false,
      app_metadata: { provider: "keycloak", providers: ["keycloak"] },
      user_metadata: { name: "Ada Lovelace", preferred_username: "ada" },
      created_at: new Date().toISOString(),
    },
  };
}

test("a person signed in through the suite sees their name and can sign out", async ({ page }) => {
  await page.addInitScript(
    ([key, value]) => {
      // Only on the first load: after Sign out the session must stay gone.
      if (!sessionStorage.getItem("e2e-seeded")) {
        sessionStorage.setItem("e2e-seeded", "1");
        localStorage.setItem(key, value);
      }
    },
    [STORAGE_KEY, JSON.stringify(suiteSession())],
  );
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await expect(nav.getByText("Ada Lovelace")).toBeVisible();
  await nav.getByRole("button", { name: "Sign out" }).click();
  await expect(nav.getByText("Ada Lovelace")).toBeHidden();
  await expect(nav.getByRole("button", { name: "Sign out" })).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();
  await page.reload();
  await expect(nav.getByRole("link", { name: "Simulator" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Sign out" })).toBeHidden();
});

test("the anonymous session of a room is not shown as an account", async ({ page }) => {
  const anonymous = suiteSession();
  anonymous.user.is_anonymous = true;
  anonymous.user.app_metadata = { provider: "anonymous", providers: ["anonymous"] };
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(anonymous)]);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Simulator" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
});
