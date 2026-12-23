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
import { randomUUID } from "node:crypto";
import { signOrgCredential } from "../src/lib/suite/org-credential.ts";
import { localStack, rpc as call, signIn, startIssuer } from "./lib/suite-test-issuer.mjs";

const stack = localStack();
const issuer = await startIssuer();

try {
  const sub = randomUUID();
  const organization = { acme: { id: randomUUID(), resource_access: { sprintdeck: { roles: ["member"] } } } };
  const body = await signIn(stack, issuer.idToken({ sub, name: "Identity Check", organization }));
  const identity = (body.user.identities ?? []).find((i) => i.provider === "keycloak");
  if (!identity) throw new Error("the user has no keycloak identity");
  if (identity.id !== sub) throw new Error(`the identity's provider id is not the token's sub (${identity.id})`);
  console.log("ok: the keycloak identity's provider id is the ID token's sub");
  const kept = (where, data) => console.log(`${where}: organization ${data && "organization" in data ? "KEPT" : "not kept"}`);
  kept("identity_data", identity.identity_data);
  kept("user_metadata", body.user.user_metadata);
  kept("app_metadata", body.user.app_metadata);

  const secret = process.env.SPRINTDECK_ORG_SECRET || "local-only-sprintdeck-org-secret-not-for-production";
  const rpc = (name, args) => call(stack, body.access_token, name, args);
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
  issuer.close();
}
