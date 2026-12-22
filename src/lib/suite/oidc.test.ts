import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkClaims, decodeClaims, loginUrl, safeNext, startLogin, suiteConfig, type SuiteConfig } from "./oidc";

const CFG: SuiteConfig = {
  issuer: "http://host.docker.internal:8180/realms/suite",
  clientId: "sprintdeck",
  clientSecret: "secret",
  organization: "acme",
  orgSecret: "local-only-sprintdeck-org-secret-not-for-production",
  supabaseUrl: "http://127.0.0.1:54321",
  supabaseKey: "sb_publishable_x",
};

const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;

describe("suite sign-in (dbqm45/pdi docs/plan-pokoj-sprintdeck.md)", () => {
  it("is on only with the issuer, the client secret, the organization secret and Supabase", () => {
    expect(suiteConfig({})).toBeNull();
    const env = {
      SUITE_ISSUER: "http://host.docker.internal:8180/realms/suite/",
      SUITE_CLIENT_SECRET: "secret",
      SUITE_ORGANIZATION: "acme",
      SPRINTDECK_ORG_SECRET: "local-only-sprintdeck-org-secret-not-for-production",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    };
    expect(suiteConfig(env)).toEqual(CFG);
    expect(() => suiteConfig({ ...env, SUITE_ISSUER: "http://id.example.com/realms/suite" })).toThrow(/https/);
    // SUITE_ORGANIZATION is only the organization chosen first now.
    expect(suiteConfig({ ...env, SUITE_ORGANIZATION: "" })).toEqual({ ...CFG, organization: "" });
    expect(() => suiteConfig({ ...env, SUITE_ORGANIZATION: "Acme Inc" })).toThrow(/alias/);
    // Only the callback needs the organization secret: without it the rest of the suite sign-in still answers.
    expect(suiteConfig({ ...env, SPRINTDECK_ORG_SECRET: undefined })).toEqual({ ...CFG, orgSecret: "" });
    expect(() => suiteConfig({ ...env, SPRINTDECK_ORG_SECRET: "short" })).toThrow(/32/);
  });

  it("asks Keycloak for the code with PKCE, scope openid organization:* and the hash of the nonce", () => {
    const login = startLogin("/from-pdi");
    expect(login.state).toMatch(/^[\w-]{32,}$/);
    const url = new URL(loginUrl(CFG, login, "http://127.0.0.1:3000/auth/suite/callback"));
    expect(url.origin + url.pathname).toBe(`${CFG.issuer}/protocol/openid-connect/auth`);
    const q = Object.fromEntries(url.searchParams);
    expect(q).toMatchObject({ client_id: "sprintdeck", response_type: "code", scope: "openid organization:*", state: login.state, code_challenge_method: "S256" });
    expect(q.code_challenge).toBe(createHash("sha256").update(login.verifier).digest("base64url"));
    expect(q.nonce).toBe(createHash("sha256").update(login.nonce).digest("hex"));
    expect(login.next).toBe("/from-pdi");
  });

  it("goes back only to a path of this app", () => {
    expect(safeNext("/from-pdi")).toBe("/from-pdi");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });

  it("lets in a person with the role member in some organization, and says why not otherwise", () => {
    const ok = { sub: "kc-1", organization: { acme: { resource_access: { sprintdeck: { roles: ["member"] } } } }, name: "Ola Test" };
    expect(checkClaims(decodeClaims(jwt(ok)), CFG)).toEqual({ ok: true, name: "Ola Test", sub: "kc-1", organizations: { acme: ["member"] }, members: ["acme"] });
    expect(checkClaims({ ...ok, organization: [] }, CFG)).toEqual({ ok: false, reason: "not-member" });
    expect(checkClaims({ ...ok, organization: ["other"] }, CFG)).toEqual({ ok: false, reason: "no-role" });
    expect(checkClaims({ ...ok, organization: { acme: { resource_access: {} } } }, CFG)).toEqual({ ok: false, reason: "no-role" });
    expect(checkClaims({ ...ok, name: undefined, preferred_username: "ola" }, CFG)).toMatchObject({ ok: true, name: "ola" });
    expect(checkClaims({ ...ok, sub: undefined }, CFG)).toEqual({ ok: false, reason: "no-role" });
  });

  describe("roles per organization (dbqm45/di-identity docs/plan-role-per-organizacja.md)", () => {
    const nested = (roles: unknown) => ({ resource_access: { sprintdeck: { roles } }, groups: ["/sprintdeck/member"] });

    it("takes every organization with a role of this client, and enters only those with member", () => {
      const claims = { sub: "kc-1", organization: { acme: nested(["member"]), globex: nested(["viewer"]), initech: { groups: [] } } };
      expect(checkClaims(claims, CFG)).toMatchObject({ ok: true, organizations: { acme: ["member"], globex: ["viewer"] }, members: ["acme"] });
    });

    it("lets in a person who is a member in two organizations", () => {
      const claims = { sub: "kc-1", organization: { globex: nested(["member"]), acme: nested(["member"]) } };
      expect(checkClaims(claims, CFG)).toMatchObject({ ok: true, members: ["acme", "globex"] });
    });

    it("never reads the top-level roles", () => {
      const top = { sub: "kc-1", resource_access: { sprintdeck: { roles: ["member"] } }, name: "Ola Test" };
      expect(checkClaims({ ...top, organization: ["acme"] }, CFG)).toEqual({ ok: false, reason: "no-role" });
      expect(checkClaims({ ...top, organization: { acme: { groups: [] } } }, CFG)).toEqual({ ok: false, reason: "no-role" });
      expect(checkClaims({ ...top, organization: { acme: nested([]) } }, CFG)).toEqual({ ok: false, reason: "no-role" });
    });

    it("refuses unexpected shapes instead of trusting them", () => {
      expect(checkClaims({ sub: "kc-1", organization: "acme", resource_access: { sprintdeck: { roles: ["member"] } } }, CFG)).toEqual({ ok: false, reason: "not-member" });
      expect(checkClaims({ sub: "kc-1", organization: null }, CFG)).toEqual({ ok: false, reason: "not-member" });
      expect(checkClaims({ sub: "kc-1", organization: { acme: "member" } }, CFG)).toEqual({ ok: false, reason: "no-role" });
      expect(checkClaims({ sub: "kc-1", organization: { acme: { resource_access: { sprintdeck: { roles: "member" } } } } }, CFG)).toEqual({ ok: false, reason: "no-role" });
      expect(checkClaims({ sub: "kc-1", organization: { acme: { resource_access: { sprintdeck: { roles: [1] } } } } }, CFG)).toEqual({ ok: false, reason: "no-role" });
      expect(checkClaims({ sub: "kc-1", organization: { "Not An Alias": nested(["member"]) } }, CFG)).toEqual({ ok: false, reason: "no-role" });
    });
  });
});
