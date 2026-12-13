import { describe, expect, it } from "vitest";
import { suiteAccountName } from "./account";

const suite = (user_metadata: Record<string, unknown>) => ({
  is_anonymous: false,
  app_metadata: { provider: "keycloak", providers: ["keycloak"] },
  user_metadata,
});

describe("suiteAccountName", () => {
  it("names a person signed in through the suite", () => {
    expect(suiteAccountName(suite({ name: "Ada Lovelace", preferred_username: "ada" }))).toBe("Ada Lovelace");
    expect(suiteAccountName(suite({ name: " ", preferred_username: "ada" }))).toBe("ada");
    expect(suiteAccountName(suite({}))).toBe("Suite user");
    expect(suiteAccountName(suite({ name: "x".repeat(40) }))).toHaveLength(32);
  });

  it("is null without a session and for the anonymous session of a room", () => {
    expect(suiteAccountName(null)).toBeNull();
    expect(suiteAccountName(undefined)).toBeNull();
    expect(suiteAccountName({ is_anonymous: true, app_metadata: {}, user_metadata: {} })).toBeNull();
    expect(suiteAccountName({ is_anonymous: false, app_metadata: { provider: "email" }, user_metadata: { name: "Bo" } })).toBeNull();
  });
});
