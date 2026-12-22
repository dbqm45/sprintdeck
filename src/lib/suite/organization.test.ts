import { describe, expect, it } from "vitest";
import { ORGANIZATION as SERVER_ORGANIZATION } from "./org-credential";
import { memberOrganizations, ORGANIZATION, pickOrganization } from "./organization";

describe("the organization chosen on the page (docs/plan-wielodostepnosc.md, decision 5)", () => {
  it("checks aliases with the same pattern as the server, without node:crypto in the browser", () => {
    expect(ORGANIZATION.source).toBe(SERVER_ORGANIZATION.source);
  });

  it("offers only organizations where the person is a member", () => {
    const answer = [
      { organization: "globex", roles: ["member"] },
      { organization: "acme", roles: ["member", "viewer"] },
      { organization: "initech", roles: ["viewer"] },
      { organization: "Bad Alias", roles: ["member"] },
      { organization: 7, roles: ["member"] },
      null,
    ];
    expect(memberOrganizations(answer)).toEqual(["acme", "globex"]);
    expect(memberOrganizations({ organization: "acme" })).toEqual([]);
  });

  it("keeps the stored choice while it holds, else takes the first", () => {
    expect(pickOrganization(["acme", "globex"], "globex")).toBe("globex");
    expect(pickOrganization(["acme", "globex"], "initech")).toBe("acme");
    expect(pickOrganization(["acme"], null)).toBe("acme");
    expect(pickOrganization([], "acme")).toBeNull();
  });
});
