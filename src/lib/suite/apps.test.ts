import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTRACT_PATTERNS, parseApplications, SUITE_APPS_CACHE_MS, SUITE_APPS_FAILURE_MS, SuiteApps, suiteSubOf } from "./apps";

const schema = JSON.parse(readFileSync(new URL("./contract/applications.v0.38.0.schema.json", import.meta.url), "utf8"));
const ISSUER = "https://identity.example.dev/realms/suite";
const SUB = "4f1c2b3a-1111-4222-8333-944455556666";
const config = {
  issuer: ISSUER,
  clientId: "sprintdeck",
  clientSecret: "s3cret",
  organization: "acme",
  supabaseUrl: "https://ref.supabase.co",
  supabaseKey: "anon-key",
};

const list = (over: Record<string, unknown> = {}) => ({
  organization: "acme",
  generated_at: "2026-12-13T10:00:00Z",
  applications: [
    { app: "sprintdeck", name: "Sprintdeck", url: "https://sprintdeck.example.dev", access: true },
    { app: "di-release", name: "DI Release", url: "https://release.example.dev/ui", access: false },
    { app: "di-channels", name: "DI Channels", url: null, access: true },
  ],
  ...over,
});

const suiteUser = (identity_data: Record<string, unknown> = { sub: SUB, iss: ISSUER }) => ({
  id: "00000000-0000-4000-8000-000000000001",
  is_anonymous: false,
  identities: [{ provider: "keycloak", identity_data }],
});

describe("parseApplications", () => {
  it("uses the pinned schema's patterns", () => {
    const app = schema.$defs.application.properties;
    expect(CONTRACT_PATTERNS.organization.source).toBe(schema.properties.organization.pattern);
    expect(CONTRACT_PATTERNS.generated_at.source).toBe(schema.properties.generated_at.pattern);
    expect(CONTRACT_PATTERNS.app.source).toBe(app.app.pattern);
    expect(CONTRACT_PATTERNS.url.source.replaceAll("\\/", "/")).toBe(app.url.pattern);
    expect(schema.properties.applications.maxItems).toBe(30);
    expect([app.name.maxLength, app.url.maxLength]).toEqual([60, 300]);
    expect(Object.keys(schema.properties).sort()).toEqual(["applications", "generated_at", "organization"]);
    expect(Object.keys(app).sort()).toEqual(["access", "app", "name", "url"]);
  });

  it("takes a list in the contract's shape", () => {
    const parsed = parseApplications(list());
    expect(parsed.organization).toBe("acme");
    expect(parsed.applications.map((a) => a.app)).toEqual(["sprintdeck", "di-release", "di-channels"]);
  });

  it("refuses what breaks the contract", () => {
    const app = (a: Record<string, unknown>) => list({ applications: [{ app: "di-team", name: "DI Team", url: null, access: true, ...a }] });
    for (const bad of [
      null,
      [],
      list({ extra: 1 }),
      list({ organization: "Acme" }),
      list({ generated_at: "2026-12-13" }),
      list({ applications: Array(31).fill({ app: "di-team", name: "DI Team", url: null, access: true }) }),
      app({ app: "X" }),
      app({ name: "" }),
      app({ name: "x".repeat(61) }),
      app({ url: "http://example.dev" }),
      app({ url: "https://user@example.dev" }),
      app({ url: "https://example.dev/?q=1" }),
      app({ url: `https://example.dev/${"a".repeat(300)}` }),
      app({ access: "yes" }),
      app({ role: "admin" }),
    ]) {
      expect(() => parseApplications(bad)).toThrow();
    }
    expect(() => parseApplications(app({ url: "http://localhost:3000/x" }))).not.toThrow();
  });
});

describe("suiteSubOf", () => {
  it("gives the sub of a person signed in through this suite", () => {
    expect(suiteSubOf(suiteUser(), ISSUER)).toBe(SUB);
    expect(suiteSubOf(suiteUser({ sub: SUB, iss: `${ISSUER}/` }), ISSUER)).toBe(SUB);
    expect(suiteSubOf(suiteUser({ sub: SUB }), ISSUER)).toBe(SUB);
  });

  it("is null for anyone else", () => {
    expect(suiteSubOf(null, ISSUER)).toBeNull();
    expect(suiteSubOf({ ...suiteUser(), is_anonymous: true }, ISSUER)).toBeNull();
    expect(suiteSubOf(suiteUser({ sub: SUB, iss: "https://other.example.dev/realms/suite" }), ISSUER)).toBeNull();
    expect(suiteSubOf(suiteUser({ sub: "not-a-uuid", iss: ISSUER }), ISSUER)).toBeNull();
    expect(suiteSubOf({ is_anonymous: false, identities: [{ provider: "github", identity_data: { sub: SUB } }] }, ISSUER)).toBeNull();
  });
});

type Answer = { status: number; body: unknown };

/** A fake network: Supabase Auth, the token endpoint and the applications list, each with its queue of answers. */
function network(answers: { user?: Answer[]; token?: Answer[]; apps?: Answer[] }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const next = (queue: Answer[] | undefined, fallback: Answer) => (queue && queue.length > 1 ? queue.shift()! : (queue?.[0] ?? fallback));
  const fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const a = url.endsWith("/auth/v1/user")
      ? next(answers.user, { status: 200, body: suiteUser() })
      : url.endsWith("/protocol/openid-connect/token")
        ? next(answers.token, { status: 200, body: { access_token: "service-token", expires_in: 300 } })
        : next(answers.apps, { status: 200, body: list() });
    return new Response(JSON.stringify(a.body), { status: a.status });
  }) as typeof globalThis.fetch;
  return { fetch, calls, count: (end: string) => calls.filter((c) => new URL(c.url).pathname.endsWith(end)).length };
}

describe("SuiteApps", () => {
  it("asks Supabase Auth whose token it is, then the identity service with its own service token", async () => {
    const net = network({});
    const apps = new SuiteApps(config, { fetch: net.fetch });
    const got = await apps.forAccessToken("user-token");
    expect(got?.applications).toHaveLength(3);
    const [user, token, request] = net.calls;
    expect(user.url).toBe("https://ref.supabase.co/auth/v1/user");
    expect(user.init.headers).toMatchObject({ apikey: "anon-key", authorization: "Bearer user-token" });
    expect(token.url).toBe(`${ISSUER}/protocol/openid-connect/token`);
    expect(String(token.init.body)).toContain("grant_type=client_credentials");
    expect(request.url).toBe(`https://identity.example.dev/api/suite/applications?organization=acme&sub=${SUB}`);
    expect(request.init.headers).toMatchObject({ authorization: "Bearer service-token" });
    expect(request.init.redirect).toBe("error");
  });

  it("keeps a list 5 minutes and a failure 1 minute", async () => {
    let now = 0;
    const net = network({ apps: [{ status: 500, body: {} }, { status: 200, body: list() }] });
    const logged: string[] = [];
    const apps = new SuiteApps(config, { fetch: net.fetch, now: () => now, log: (r) => logged.push(r) });
    expect(await apps.forPerson(SUB)).toBeNull();
    expect(logged).toEqual(["the applications list answered HTTP 500"]);
    now += SUITE_APPS_FAILURE_MS - 1;
    expect(await apps.forPerson(SUB)).toBeNull();
    expect(net.count("/applications")).toBe(1);
    now += 1;
    expect(await apps.forPerson(SUB)).not.toBeNull();
    now += SUITE_APPS_CACHE_MS - 1;
    expect(await apps.forPerson(SUB)).not.toBeNull();
    expect(net.count("/applications")).toBe(2);
    // The service token outlives both: it is kept until shortly before it expires.
    expect(net.count("/token")).toBe(1);
  });

  it("is null for a person outside the organization, a list of another one, or a token of no suite person", async () => {
    expect(await new SuiteApps(config, { fetch: network({ apps: [{ status: 404, body: {} }] }).fetch }).forPerson(SUB)).toBeNull();
    const other = network({ apps: [{ status: 200, body: list({ organization: "other" }) }] });
    expect(await new SuiteApps(config, { fetch: other.fetch }).forPerson(SUB)).toBeNull();
    const anonymous = network({ user: [{ status: 200, body: { ...suiteUser(), is_anonymous: true } }] });
    expect(await new SuiteApps(config, { fetch: anonymous.fetch }).forAccessToken("t")).toBeNull();
    expect(anonymous.count("/applications")).toBe(0);
    const expired = network({ user: [{ status: 401, body: {} }] });
    expect(await new SuiteApps(config, { fetch: expired.fetch }).forAccessToken("t")).toBeNull();
    expect(expired.count("/token")).toBe(0);
    expect(await new SuiteApps(config, { fetch: network({}).fetch }).forAccessToken("")).toBeNull();
  });

  it("asks for the chosen organization and keeps each organization's list apart", async () => {
    const net = network({ apps: [{ status: 200, body: list({ organization: "globex" }) }, { status: 200, body: list() }] });
    const apps = new SuiteApps(config, { fetch: net.fetch });
    expect((await apps.forAccessToken("t", "globex"))?.organization).toBe("globex");
    expect(net.calls.at(-1)?.url).toContain("organization=globex&");
    expect((await apps.forPerson(SUB))?.organization).toBe("acme");
    expect(net.count("/applications")).toBe(2);
    expect(await apps.forPerson(SUB, "Not An Alias")).toBeNull();
  });

  it("tries once more with a new service token after a 401", async () => {
    const net = network({ apps: [{ status: 401, body: {} }, { status: 200, body: list() }] });
    expect(await new SuiteApps(config, { fetch: net.fetch }).forPerson(SUB)).not.toBeNull();
    expect(net.count("/token")).toBe(2);
    expect(net.count("/applications")).toBe(2);
  });

  it("never throws and never logs a token", async () => {
    const logged: string[] = [];
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const apps = new SuiteApps(config, { fetch: down, log: (r) => logged.push(r) });
    expect(await apps.forAccessToken("user-token")).toBeNull();
    expect(await apps.forPerson(SUB)).toBeNull();
    const broken = network({ apps: [{ status: 200, body: { ...list(), extra: "x" } }] });
    expect(await new SuiteApps(config, { fetch: broken.fetch, log: (r) => logged.push(r) }).forPerson(SUB)).toBeNull();
    expect(logged).toHaveLength(3);
    expect(logged.join(" ")).not.toMatch(/user-token|service-token|s3cret/);
  });
});
