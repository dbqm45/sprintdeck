// What Supabase Auth keeps from a suite ID token (docs/plan-wielodostepnosc.md, step 1). Runs a throwaway OIDC
// issuer on port 8180 for the address in SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL (the local stack must have been started
// with that variable: `npm run db:start`), signs an ID token with an `organization` claim, signs in with it
// (`grant_type=id_token`, provider `keycloak`, as `supabaseSession()` does) and reads the identity back.
//
// Fails when the one thing the organization check relies on breaks: the identity's provider id must be the token's
// `sub`. Reports, without failing, whether the `organization` claim is kept: Supabase Auth v2.198 drops it, which is
// why rooms take organizations from a credential signed by the Sprintdeck server instead.
//
// Then it checks that credential end to end (step 3): signed by src/lib/suite/org-credential.ts, the server's own code,
// with the local secret the seed puts in Vault (SPRINTDECK_ORG_SECRET may name another), handed to
// `set_suite_organizations` with the new session, and read back from `get_my_organizations`. So a change to the format on
// either side fails here, not on the server.
import { execFileSync } from "node:child_process";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { signOrgCredential } from "../src/lib/suite/org-credential.ts";

const issuer = process.env.SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL;
if (!issuer) {
  console.error("Set SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL (e.g. http://host.docker.internal:8180/realms/suite) and start the stack with it.");
  process.exit(2);
}
const issuerPath = new URL(issuer).pathname;
const status = JSON.parse(execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
if (!status.API_URL || !status.PUBLISHABLE_KEY) {
  console.error("Local Supabase is not running — start it with `npm run db:start`.");
  process.exit(2);
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "check", use: "sig", alg: "RS256" };
const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function idToken(claims) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: issuer, aud: "sprintdeck", azp: "sprintdeck", iat: now, exp: now + 300, ...claims };
  const head = `${part({ alg: "RS256", typ: "JWT", kid: "check" })}.${part(body)}`;
  return `${head}.${createSign("RSA-SHA256").update(head).sign(privateKey).toString("base64url")}`;
}

const server = createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://local").pathname;
  res.setHeader("content-type", "application/json");
  if (path === `${issuerPath}/.well-known/openid-configuration`) {
    res.end(JSON.stringify({
      issuer,
      jwks_uri: `${issuer}/protocol/openid-connect/certs`,
      authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
      token_endpoint: `${issuer}/protocol/openid-connect/token`,
      id_token_signing_alg_values_supported: ["RS256"],
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
    }));
  } else if (path === `${issuerPath}/protocol/openid-connect/certs`) {
    res.end(JSON.stringify({ keys: [jwk] }));
  } else {
    res.statusCode = 404;
    res.end("{}");
  }
});
await new Promise((resolve) => server.listen(Number(new URL(issuer).port || 80), "0.0.0.0", resolve));

try {
  const sub = randomUUID();
  const organization = { acme: { id: randomUUID(), resource_access: { sprintdeck: { roles: ["member"] } } } };
  const res = await fetch(`${status.API_URL}/auth/v1/token?grant_type=id_token`, {
    method: "POST",
    headers: { apikey: status.PUBLISHABLE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ provider: "keycloak", id_token: idToken({ sub, name: "Identity Check", organization }) }),
  });
  const body = await res.json();
  if (!res.ok || !body.user) throw new Error(`sign-in refused: ${res.status} ${body.error_code ?? body.msg ?? ""}`);
  const identity = (body.user.identities ?? []).find((i) => i.provider === "keycloak");
  if (!identity) throw new Error("the user has no keycloak identity");
  if (identity.id !== sub) throw new Error(`the identity's provider id is not the token's sub (${identity.id})`);
  console.log("ok: the keycloak identity's provider id is the ID token's sub");
  const kept = (where, data) => console.log(`${where}: organization ${data && "organization" in data ? "KEPT" : "not kept"}`);
  kept("identity_data", identity.identity_data);
  kept("user_metadata", body.user.user_metadata);
  kept("app_metadata", body.user.app_metadata);

  const secret = process.env.SPRINTDECK_ORG_SECRET || "local-only-sprintdeck-org-secret-not-for-production";
  const rpc = async (name, args) => {
    const r = await fetch(`${status.API_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: status.PUBLISHABLE_KEY, authorization: `Bearer ${body.access_token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
    });
    return { ok: r.ok, status: r.status, value: await r.json() };
  };
  const orgs = { acme: ["member"], globex: ["viewer"] };
  const stored = await rpc("set_suite_organizations", { p_credential: signOrgCredential(sub, orgs, secret) });
  if (!stored.ok) throw new Error(`set_suite_organizations refused the credential: ${stored.status} ${stored.value?.message ?? ""}`);
  const mine = await rpc("get_my_organizations", {});
  const got = Object.fromEntries((mine.value ?? []).map((o) => [o.organization, o.roles]));
  if (JSON.stringify(got) !== JSON.stringify(orgs)) throw new Error(`get_my_organizations gave ${JSON.stringify(got)}`);
  const other = await rpc("set_suite_organizations", { p_credential: signOrgCredential(randomUUID(), orgs, secret) });
  if (other.ok || other.value?.message !== "credential_not_yours") throw new Error("a credential for another person was not refused");
  console.log("ok: the server's organization credential is accepted by the database, and only for its own person");
} catch (error) {
  console.error(`check failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  server.close();
}
