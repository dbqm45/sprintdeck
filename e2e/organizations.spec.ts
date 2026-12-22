import { expect, test, type Page } from "@playwright/test";

// The page side of docs/plan-wielodostepnosc.md, step 3: choosing an organization, rooms created in it and the suite's
// menu for it. The database side (who may enter which room) is checked by supabase/tests/organizations.test.sql and
// `npm run db:check-identity`; here the database answers are stubbed, as a suite sign-in needs the realm.

// supabase-js keeps the session under sb-<first label of the Supabase host>-auth-token; the e2e stack is 127.0.0.1.
const STORAGE_KEY = "sb-127-auth-token";

function suiteSession() {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: "e2e-not-a-real-token",
    refresh_token: "e2e-not-a-real-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: {
      id: "00000000-0000-4000-8000-000000000003",
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: false,
      app_metadata: { provider: "keycloak", providers: ["keycloak"] },
      user_metadata: { name: "Ada Lovelace" },
      created_at: new Date().toISOString(),
    },
  };
}

async function inOrganizations(page: Page, organizations: { organization: string; roles: string[] }[]) {
  const created: Record<string, unknown>[] = [];
  const menus: (string | null)[] = [];
  await page.route("**/rest/v1/rpc/get_my_organizations", (route) =>
    route.fulfill({ json: organizations.map((o) => ({ ...o, refreshed_at: new Date().toISOString() })) }),
  );
  await page.route("**/rest/v1/rpc/create_room", async (route) => {
    created.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 400, json: { code: "P0001", message: "rate_limited" } });
  });
  await page.route(/\/api\/suite\/apps(\?.*)?$/, async (route) => {
    const organization = new URL(route.request().url()).searchParams.get("organization");
    menus.push(organization);
    await route.fulfill({ json: { apps: null } });
  });
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(suiteSession())]);
  return { created, menus };
}

async function createRoom(page: Page) {
  await page.getByLabel("Room title").fill("Refinement");
  await page.getByLabel("Your name").fill("Ada");
  await page.getByRole("button", { name: "Create room" }).click();
  await expect(page.getByText("Too many attempts")).toBeVisible();
}

test("a person in two organizations chooses one; rooms and the suite's menu follow it", async ({ page }) => {
  const { created, menus } = await inOrganizations(page, [
    { organization: "acme", roles: ["member"] },
    { organization: "globex", roles: ["member"] },
    { organization: "initech", roles: ["viewer"] },
  ]);
  await page.goto("/");
  const choice = page.getByRole("navigation").getByLabel("Organization");
  await expect(choice).toHaveValue("acme");
  await expect(choice.locator("option")).toHaveText(["acme", "globex"]);
  await expect(page.getByText("For acme")).toBeVisible();
  await expect.poll(() => menus).toEqual(["acme"]);

  await createRoom(page);
  expect(created.at(-1)).toMatchObject({ p_title: "Refinement", p_organization: "acme" });

  await choice.selectOption("globex");
  await expect(page.getByText("For globex")).toBeVisible();
  await expect.poll(() => menus).toEqual(["acme", "globex"]);
  await createRoom(page);
  expect(created.at(-1)).toMatchObject({ p_organization: "globex" });

  // The choice stays in this browser.
  await page.reload();
  await expect(page.getByRole("navigation").getByLabel("Organization")).toHaveValue("globex");
});

test("a person in one organization creates its rooms without a choice to make", async ({ page }) => {
  const { created } = await inOrganizations(page, [{ organization: "acme", roles: ["member"] }]);
  await page.goto("/");
  await expect(page.getByText("For acme")).toBeVisible();
  await expect(page.getByRole("navigation").getByLabel("Organization")).toHaveCount(0);
  await createRoom(page);
  expect(created.at(-1)).toMatchObject({ p_organization: "acme" });
});
