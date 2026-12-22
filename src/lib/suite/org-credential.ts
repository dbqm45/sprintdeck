/**
 * The organization credential (docs/plan-wielodostepnosc.md, decision 4). Supabase Auth keeps no organization claim,
 * so right after a suite sign-in the server signs the person's organizations, and the database function
 * `public.set_suite_organizations` checks the signature with the same secret (Supabase Vault `sprintdeck_org_secret`)
 * and that `sub` is the caller's keycloak identity:
 * `v1.<base64url JSON { sub, orgs: { <alias>: [<role>] }, iat, exp }>.<base64url HMAC-SHA256 of "v1.<payload>">`.
 *
 * No path aliases and only node:crypto here: scripts/check-suite-identity.mjs imports this file as it is, so CI checks
 * it against the real database function.
 */

import { createHmac } from "node:crypto";

/** An organization alias as the suite's contract has it. */
export const ORGANIZATION = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ROLE = /^[a-z][a-z0-9_-]{0,63}$/;
/** Seconds a credential lives; the database refuses more than 300. */
export const ORG_CREDENTIAL_TTL = 120;
const MAX_ORGANIZATIONS = 50;
const MAX_ROLES = 20;

export type Organizations = Record<string, string[]>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The organizations where the person has a role of this client, with those roles, from the ID token's `organization`
 * claim (an object keyed by alias, each with its own `resource_access`). A list-shaped claim gives none; the
 * top-level `resource_access` is never read.
 */
export function clientOrganizations(claim: unknown, clientId: string): Organizations {
  const out: Organizations = {};
  if (!isObject(claim)) return out;
  for (const [alias, value] of Object.entries(claim)) {
    if (!ORGANIZATION.test(alias) || !isObject(value) || !isObject(value.resource_access)) continue;
    const client = value.resource_access[clientId];
    if (!isObject(client) || !Array.isArray(client.roles)) continue;
    const roles = [...new Set(client.roles.filter((r): r is string => typeof r === "string" && ROLE.test(r)))].slice(0, MAX_ROLES);
    if (roles.length > 0) out[alias] = roles;
    if (Object.keys(out).length >= MAX_ORGANIZATIONS) break;
  }
  return out;
}

/** The aliases where the person may enter rooms: the role `member`. */
export function memberAliases(orgs: Organizations): string[] {
  return Object.keys(orgs)
    .filter((alias) => orgs[alias].includes("member"))
    .sort();
}

/** Signs the credential; the secret is SPRINTDECK_ORG_SECRET (at least 32 characters). */
export function signOrgCredential(sub: string, orgs: Organizations, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  if (secret.length < 32) throw new Error("SPRINTDECK_ORG_SECRET must have at least 32 characters");
  if (!sub) throw new Error("the ID token has no sub");
  const payload = Buffer.from(JSON.stringify({ sub, orgs, iat: nowSeconds, exp: nowSeconds + ORG_CREDENTIAL_TTL })).toString("base64url");
  const signature = createHmac("sha256", secret).update(`v1.${payload}`).digest("base64url");
  return `v1.${payload}.${signature}`;
}
