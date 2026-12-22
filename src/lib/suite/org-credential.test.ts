import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientOrganizations, memberAliases, ORG_CREDENTIAL_TTL, signOrgCredential } from "./org-credential";

const SECRET = "local-only-sprintdeck-org-secret-not-for-production";
const roles = (r: unknown) => ({ resource_access: { sprintdeck: { roles: r }, other: { roles: ["admin"] } } });

describe("organization credential (docs/plan-wielodostepnosc.md, decision 4)", () => {
  it("takes the organizations with roles of this client only", () => {
    const claim = { acme: roles(["member", "member"]), globex: roles([]), initech: roles(["viewer", 7, "Bad Role"]), "No Alias": roles(["member"]) };
    expect(clientOrganizations(claim, "sprintdeck")).toEqual({ acme: ["member"], initech: ["viewer"] });
    expect(clientOrganizations(["acme"], "sprintdeck")).toEqual({});
    expect(clientOrganizations(null, "sprintdeck")).toEqual({});
  });

  it("enters rooms only where the role is member, in a stable order", () => {
    expect(memberAliases({ globex: ["member"], acme: ["member", "viewer"], initech: ["viewer"] })).toEqual(["acme", "globex"]);
  });

  it("signs v1.<payload>.<HMAC-SHA256> the way the database function checks it", () => {
    const credential = signOrgCredential("kc-1", { acme: ["member"] }, SECRET, 1_000);
    const [version, payload, signature] = credential.split(".");
    expect(version).toBe("v1");
    expect(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))).toEqual({ sub: "kc-1", orgs: { acme: ["member"] }, iat: 1_000, exp: 1_000 + ORG_CREDENTIAL_TTL });
    expect(signature).toBe(createHmac("sha256", SECRET).update(`v1.${payload}`).digest("base64url"));
    expect(credential).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("refuses a short secret and a missing sub", () => {
    expect(() => signOrgCredential("kc-1", {}, "short")).toThrow(/32/);
    expect(() => signOrgCredential("", {}, SECRET)).toThrow(/sub/);
  });
});
