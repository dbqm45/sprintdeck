// A throwaway OIDC issuer for the local Supabase stack (never a real one): it serves the discovery document and JWKS
// at the address in SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL and signs ID tokens, so a script can sign people in with
// `grant_type=id_token`, provider `keycloak`, as `supabaseSession()` does after a suite sign-in. The stack must have
// been started with that variable (`npm run db:start`). Used by check-suite-identity.mjs and qa-organizations.mjs.
import { execFileSync } from "node:child_process";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";

/** The local stack's API URL and publishable key; exits 2 when it is not running. */
export function localStack() {
  const status = JSON.parse(execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  if (!status.API_URL || !status.PUBLISHABLE_KEY) {
    console.error("Local Supabase is not running — start it with `npm run db:start`.");
    process.exit(2);
  }
  return { url: status.API_URL, key: status.PUBLISHABLE_KEY };
}

/** Starts the issuer; `idToken(claims)` signs a token for it, `close()` stops it. Exits 2 without the variable. */
export async function startIssuer() {
  const issuer = process.env.SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL;
  if (!issuer) {
    console.error("Set SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL (e.g. http://host.docker.internal:8180/realms/suite) and start the stack with it.");
    process.exit(2);
  }
  const issuerPath = new URL(issuer).pathname;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "check", use: "sig", alg: "RS256" };
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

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

  return {
    idToken(claims) {
      const now = Math.floor(Date.now() / 1000);
      const body = { iss: issuer, aud: "sprintdeck", azp: "sprintdeck", iat: now, exp: now + 300, ...claims };
      const head = `${part({ alg: "RS256", typ: "JWT", kid: "check" })}.${part(body)}`;
      return `${head}.${createSign("RSA-SHA256").update(head).sign(privateKey).toString("base64url")}`;
    },
    close: () => server.close(),
  };
}

/** Signs in with an ID token of the issuer: the session body of Supabase Auth, or an error naming the refusal. */
export async function signIn(stack, idToken) {
  const res = await fetch(`${stack.url}/auth/v1/token?grant_type=id_token`, {
    method: "POST",
    headers: { apikey: stack.key, "content-type": "application/json" },
    body: JSON.stringify({ provider: "keycloak", id_token: idToken }),
  });
  const body = await res.json();
  if (!res.ok || !body.user) throw new Error(`sign-in refused: ${res.status} ${body.error_code ?? body.msg ?? ""}`);
  return body;
}

/** Calls a database function as the person with this access token. */
export async function rpc(stack, token, name, args) {
  const r = await fetch(`${stack.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: stack.key, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  return { ok: r.ok, status: r.status, value: await r.json() };
}
