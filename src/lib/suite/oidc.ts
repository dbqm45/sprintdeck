/**
 * Sign-in through the suite's identity service (DI Identity, Keycloak realm `suite`; dbqm45/pdi
 * docs/plan-pokoj-sprintdeck.md). Server-side only: it holds the client secret.
 *
 * Supabase Auth's own Keycloak redirect always asks for `profile email openid`, and the realm gives `email` only to
 * applications that need it (DI3), so that flow fails with `invalid_scope`. Instead this app runs the code flow itself
 * (PKCE, scope `openid organization:*`), then hands the ID token to Supabase Auth (`grant_type=id_token`, provider `keycloak`,
 * `email_optional`), which checks the signature, issuer, audience and nonce and opens a non-anonymous session.
 * Only a person with the role `member` of the `sprintdeck` client in at least one organization gets that session; the
 * check runs before Supabase sees the token, so nobody else gets an account there. Right after it the server signs the
 * person's organizations for the database (org-credential.ts, docs/plan-wielodostepnosc.md, decision 4).
 *
 * The realm gives roles per organization (dbqm45/di-identity docs/plan-role-per-organizacja.md, step 6): the
 * `organization` claim is an object keyed by alias, each with its own `resource_access`. The top-level
 * `resource_access` is never read. A list of aliases proves membership but carries no roles.
 */

import { createHash, randomBytes } from "node:crypto";
import { clientOrganizations, memberAliases, ORGANIZATION, type Organizations } from "./org-credential";

export interface SuiteConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** SUITE_ORGANIZATION: the organization chosen first and the one older rooms went to; "" when not set. */
  organization: string;
  /** SPRINTDECK_ORG_SECRET: signs the organization credential (the same value as the Vault secret); "" when not set. */
  orgSecret: string;
  supabaseUrl: string;
  supabaseKey: string;
}

export interface Login {
  state: string;
  verifier: string;
  /** Raw nonce for Supabase Auth; Keycloak gets its SHA-256 (hex), which Supabase compares. */
  nonce: string;
  next: string;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "host.docker.internal"]);

/** The suite settings, or null when the suite sign-in is off (no issuer and no secret). */
export function suiteConfig(env: Record<string, string | undefined>): SuiteConfig | null {
  const issuer = env.SUITE_ISSUER?.trim().replace(/\/+$/, "");
  const clientSecret = env.SUITE_CLIENT_SECRET?.trim();
  if (!issuer && !clientSecret) return null;
  const need = (name: string, value: string | undefined) => {
    if (!value?.trim()) throw new Error(`${name} is not set (the suite sign-in needs it)`);
    return value.trim();
  };
  const url = new URL(need("SUITE_ISSUER", issuer));
  if (!(url.protocol === "https:" || (url.protocol === "http:" && LOCAL.has(url.hostname)))) {
    throw new Error("SUITE_ISSUER must be https:// (http only for a local Keycloak)");
  }
  return {
    issuer: issuer!,
    clientId: env.SUITE_CLIENT_ID?.trim() || "sprintdeck",
    clientSecret: need("SUITE_CLIENT_SECRET", clientSecret),
    organization: defaultOrganization(env.SUITE_ORGANIZATION),
    orgSecret: orgSecret(env.SPRINTDECK_ORG_SECRET),
    supabaseUrl: need("NEXT_PUBLIC_SUPABASE_URL", env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, ""),
    supabaseKey: need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  };
}

function defaultOrganization(value: string | undefined): string {
  const alias = value?.trim() ?? "";
  if (alias && !ORGANIZATION.test(alias)) throw new Error("SUITE_ORGANIZATION must be an organization alias");
  return alias;
}

/** "" when not set: only the callback needs it, and refuses the sign-in without it. A short one stops the start. */
function orgSecret(value: string | undefined): string {
  const secret = value?.trim() ?? "";
  if (secret && secret.length < 32) throw new Error("SPRINTDECK_ORG_SECRET must have at least 32 characters");
  return secret;
}

const random = () => randomBytes(32).toString("base64url");

/** Where to go after the sign-in: a path of this app only. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next.slice(0, 500) : "/";
}

export function startLogin(next: string | null | undefined): Login {
  return { state: random(), verifier: random(), nonce: random(), next: safeNext(next) };
}

export function loginUrl(cfg: SuiteConfig, login: Login, redirectUri: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: "code",
    // Never together with `organization:<alias>` (Keycloak answers invalid_scope).
    scope: "openid organization:*",
    redirect_uri: redirectUri,
    state: login.state,
    code_challenge: createHash("sha256").update(login.verifier).digest("base64url"),
    code_challenge_method: "S256",
    nonce: createHash("sha256").update(login.nonce).digest("hex"),
  });
  return `${cfg.issuer}/protocol/openid-connect/auth?${q}`;
}

/** The ID token's claims, read without a signature check: only for a token straight from the suite's token endpoint. */
export function decodeClaims(idToken: string): Record<string, unknown> {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("the ID token is not a JWT");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
}

export type ClaimsCheck =
  | { ok: true; name: string; sub: string; organizations: Organizations; members: string[] }
  | { ok: false; reason: "not-member" | "no-role" };

/** The organization aliases in the claim: an object keyed by alias (roles per organization) or a list of aliases (membership only). */
export function organizationAliases(claim: unknown): string[] {
  if (Array.isArray(claim)) return claim.filter((v): v is string => typeof v === "string");
  if (typeof claim === "object" && claim !== null) return Object.keys(claim);
  return [];
}

/**
 * Lets in a person with the role `member` of this client in at least one organization: `not-member` when the claim
 * names no organization, `no-role` when none gives that role. Returns every organization with a role of this client
 * (for the credential) and those with `member` (where the person may enter rooms).
 */
export function checkClaims(claims: Record<string, unknown>, cfg: Pick<SuiteConfig, "clientId">): ClaimsCheck {
  if (organizationAliases(claims.organization).length === 0) return { ok: false, reason: "not-member" };
  const organizations = clientOrganizations(claims.organization, cfg.clientId);
  const members = memberAliases(organizations);
  if (members.length === 0 || typeof claims.sub !== "string" || !claims.sub) return { ok: false, reason: "no-role" };
  const name = [claims.name, claims.preferred_username].find((v): v is string => typeof v === "string" && v.trim() !== "");
  return { ok: true, name: (name ?? "Suite user").trim().slice(0, 32), sub: claims.sub, organizations, members };
}

/** Code → ID token at the suite's token endpoint (client secret, PKCE verifier). */
export async function exchangeCode(cfg: SuiteConfig, code: string, login: Login, redirectUri: string, http: typeof fetch = fetch): Promise<string> {
  const res = await http(`${cfg.issuer}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code_verifier: login.verifier,
    }).toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`the suite token endpoint answered HTTP ${res.status}`);
  const body = (await res.json()) as { id_token?: unknown };
  if (typeof body.id_token !== "string") throw new Error("the suite gave no ID token");
  return body.id_token;
}

export interface SupabaseSession {
  access_token: string;
  refresh_token: string;
}

/** ID token → Supabase session (Supabase Auth verifies the token against the suite's keys). */
export async function supabaseSession(cfg: SuiteConfig, idToken: string, nonce: string, http: typeof fetch = fetch): Promise<SupabaseSession> {
  const res = await http(`${cfg.supabaseUrl}/auth/v1/token?grant_type=id_token`, {
    method: "POST",
    headers: { apikey: cfg.supabaseKey, "content-type": "application/json" },
    body: JSON.stringify({ provider: "keycloak", id_token: idToken, nonce }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<SupabaseSession> & { error_code?: string };
  if (!res.ok || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") {
    throw new Error(`Supabase Auth refused the suite ID token (HTTP ${res.status}${body.error_code ? `, ${body.error_code}` : ""})`);
  }
  return { access_token: body.access_token, refresh_token: body.refresh_token };
}

/** Hands the signed credential to the database with the person's own session; returns the aliases it stored. */
export async function setSuiteOrganizations(cfg: SuiteConfig, accessToken: string, credential: string, http: typeof fetch = fetch): Promise<string[]> {
  const res = await http(`${cfg.supabaseUrl}/rest/v1/rpc/set_suite_organizations`, {
    method: "POST",
    headers: { apikey: cfg.supabaseKey, authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ p_credential: credential }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok || !Array.isArray(body)) {
    const code = typeof body === "object" && body !== null && typeof (body as { message?: unknown }).message === "string" ? (body as { message: string }).message : "";
    throw new Error(`the database refused the organization credential (HTTP ${res.status}${/^[a-z_]{1,40}$/.test(code) ? `, ${code}` : ""})`);
  }
  return body.flatMap((o) => (typeof o === "object" && o !== null && typeof (o as { organization?: unknown }).organization === "string" ? [(o as { organization: string }).organization] : []));
}
