import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

// connection() only tells Next the route is dynamic; outside a request it throws.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const ask = (headers: Record<string, string> = {}) => GET(new NextRequest("http://localhost/api/suite/apps", { headers }));

describe("GET /api/suite/apps", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("answers { apps: null } without the suite sign-in or without a token, and is never cached", async () => {
    vi.stubEnv("SUITE_ISSUER", "");
    vi.stubEnv("SUITE_CLIENT_SECRET", "");
    const off = await ask({ authorization: "Bearer t" });
    expect(await off.json()).toEqual({ apps: null });
    expect(off.headers.get("cache-control")).toBe("no-store");
    vi.stubEnv("SUITE_ISSUER", "https://identity.example.dev/realms/suite");
    vi.stubEnv("SUITE_CLIENT_SECRET", "s3cret");
    expect(await (await ask()).json()).toEqual({ apps: null });
    expect(await (await ask({ authorization: "Basic t" })).json()).toEqual({ apps: null });
  });
});
