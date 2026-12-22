/**
 * The suite's app switcher (di-contract 0.38.0, `applications.schema.json`, pinned in ./contract/): the applications
 * of one person in SUITE_ORGANIZATION, from the suite's identity service, `GET <issuer origin>/api/suite/applications
 * ?organization=<alias>&sub=<person>`, with this app's own service token (client credentials of the `sprintdeck`
 * client; the role di-identity:applications-reader comes from di-identity's realm). Server-side only: it holds the
 * client secret. The identity API shares the issuer's host, so no address comes from a request.
 *
 * Who asks: the browser sends its Supabase access token; Supabase Auth says whose it is, and only a person signed in
 * through the suite (provider `keycloak`, not the anonymous session of a room) has a suite `sub`. A list is kept
 * 5 minutes, a failure 1 minute; a failure is logged with its reason (never a token or a value from an answer), and
 * the page shows no menu. Nothing here throws to the caller.
 */

import type { SuiteConfig } from "./oidc";

export interface SuiteApp {
  app: string;
  name: string;
  url: string | null;
  access: boolean;
}

export interface SuiteAppsList {
  organization: string;
  applications: SuiteApp[];
}

export interface SuiteAppsOptions {
  fetch?: typeof fetch;
  now?: () => number;
  log?: (reason: string) => void;
}

const TIMEOUT_MS = 3000;
const MAX_BYTES = 64 * 1024;
export const SUITE_APPS_CACHE_MS = 5 * 60_000;
export const SUITE_APPS_FAILURE_MS = 60_000;
const TOKEN_MARGIN_MS = 30_000;
const MAX_PEOPLE = 500;
const SUB = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ORGANIZATION = /^[a-z0-9][a-z0-9-]{0,62}$/;
const APP_ID = /^[a-z][a-z0-9-]{1,40}$/;
const GENERATED_AT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
const APP_URL = /^(https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?)(\/[A-Za-z0-9._~/-]*)?$/;
/** The patterns of applications.schema.json (0.38.0); apps.test.ts compares them with the pinned schema. */
export const CONTRACT_PATTERNS = { organization: ORGANIZATION, generated_at: GENERATED_AT, app: APP_ID, url: APP_URL };
const APP_KEYS = ["access", "app", "name", "url"];
const LIST_KEYS = ["applications", "generated_at", "organization"];

class SuiteAppsError extends Error {}

/** Length in code points, as JSON Schema's maxLength counts it. */
const codePoints = (text: string) => Array.from(text).length;
const keysAre = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).sort().join() === keys.join();
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The answer checked against the contract's applications schema (0.38.0); throws naming the first broken rule. */
export function parseApplications(v: unknown): SuiteAppsList {
  if (!isRecord(v) || !keysAre(v, LIST_KEYS)) throw new SuiteAppsError("the applications list has other fields than the contract");
  if (typeof v.organization !== "string" || !ORGANIZATION.test(v.organization)) throw new SuiteAppsError("organization breaks the contract");
  if (typeof v.generated_at !== "string" || !GENERATED_AT.test(v.generated_at)) throw new SuiteAppsError("generated_at breaks the contract");
  if (!Array.isArray(v.applications) || v.applications.length > 30) throw new SuiteAppsError("applications is not a list of at most 30");
  const applications = v.applications.map((a: unknown, i): SuiteApp => {
    const bad = (what: string) => new SuiteAppsError(`applications[${i}].${what} breaks the contract`);
    if (!isRecord(a) || !keysAre(a, APP_KEYS)) throw new SuiteAppsError(`applications[${i}] has other fields than the contract`);
    if (typeof a.app !== "string" || !APP_ID.test(a.app)) throw bad("app");
    if (typeof a.name !== "string" || a.name.length < 1 || codePoints(a.name) > 60) throw bad("name");
    if (a.url !== null && (typeof a.url !== "string" || codePoints(a.url) > 300 || !APP_URL.test(a.url))) throw bad("url");
    if (typeof a.access !== "boolean") throw bad("access");
    return { app: a.app, name: a.name, url: a.url as string | null, access: a.access };
  });
  return { organization: v.organization, applications };
}

/**
 * The suite `sub` of a Supabase user, or null: only a non-anonymous user whose `keycloak` identity comes from this
 * suite's issuer. Supabase Auth keeps the ID token's claims in the identity's `identity_data`.
 */
export function suiteSubOf(user: unknown, issuer: string): string | null {
  if (!isRecord(user) || user.is_anonymous === true) return null;
  const identities = Array.isArray(user.identities) ? user.identities : [];
  for (const identity of identities) {
    if (!isRecord(identity) || identity.provider !== "keycloak" || !isRecord(identity.identity_data)) continue;
    const data = identity.identity_data;
    if (typeof data.iss === "string" && data.iss.replace(/\/+$/, "") !== issuer) continue;
    if (typeof data.sub === "string" && SUB.test(data.sub)) return data.sub;
  }
  return null;
}

type AppsConfig = Pick<SuiteConfig, "issuer" | "clientId" | "clientSecret" | "organization" | "supabaseUrl" | "supabaseKey">;

export class SuiteApps {
  private readonly http: typeof fetch;
  private readonly now: () => number;
  private readonly log: (reason: string) => void;
  private readonly applicationsUrl: string;
  private readonly cache = new Map<string, { value: SuiteAppsList | null; until: number }>();
  private token?: { value: string; until: number };

  constructor(
    private readonly config: AppsConfig,
    options: SuiteAppsOptions = {},
  ) {
    this.http = options.fetch ?? ((...args) => fetch(...args));
    this.now = options.now ?? Date.now;
    this.log = options.log ?? (() => {});
    this.applicationsUrl = `${new URL(config.issuer).origin}/api/suite/applications`;
  }

  /**
   * The list for the holder of a Supabase access token in an organization (default SUITE_ORGANIZATION), or null (not a
   * suite person, not a member of that organization, or a failure). The identity service itself says who is a member.
   */
  async forAccessToken(accessToken: string, organization = this.config.organization): Promise<SuiteAppsList | null> {
    if (!accessToken || accessToken.length > 4096) return null;
    let sub: string | null;
    try {
      sub = await this.personOf(accessToken);
    } catch (err) {
      this.log(err instanceof SuiteAppsError ? err.message : `${(err as Error)?.name ?? "error"}: Supabase Auth is not reachable`);
      return null;
    }
    return sub ? this.forPerson(sub, organization) : null;
  }

  /** The person's list in an organization (default SUITE_ORGANIZATION), or null (a bad sub, not a member, or a failure). */
  async forPerson(sub: string, organization = this.config.organization): Promise<SuiteAppsList | null> {
    if (!ORGANIZATION.test(organization) || !SUB.test(sub)) return null;
    const key = `${organization} ${sub}`;
    const hit = this.cache.get(key);
    if (hit && this.now() < hit.until) return hit.value;
    let value: SuiteAppsList | null = null;
    let ttl = SUITE_APPS_CACHE_MS;
    try {
      value = await this.fetchList(organization, sub);
    } catch (err) {
      ttl = SUITE_APPS_FAILURE_MS;
      this.log(err instanceof SuiteAppsError ? err.message : `${(err as Error)?.name ?? "error"}: the identity service is not reachable`);
    }
    if (this.cache.size >= MAX_PEOPLE) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { value, until: this.now() + ttl });
    return value;
  }

  private async request(url: string, init: RequestInit = {}) {
    const res = await this.http(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json", ...(init.headers as Record<string, string>) },
    });
    const text = await res.text();
    if (Buffer.byteLength(text) > MAX_BYTES) throw new SuiteAppsError(`${new URL(url).pathname} answered more than ${MAX_BYTES} bytes`);
    const json = () => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new SuiteAppsError(`${new URL(url).pathname} answered something other than JSON`);
      }
    };
    return { status: res.status, ok: res.ok, json };
  }

  /** Whose token it is, by Supabase Auth itself (it checks the signature and expiry); null for anyone but a suite person. */
  private async personOf(accessToken: string): Promise<string | null> {
    const res = await this.request(`${this.config.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: this.config.supabaseKey, authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new SuiteAppsError(`Supabase Auth answered HTTP ${res.status} for the user`);
    return suiteSubOf(res.json(), this.config.issuer);
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.now() < this.token.until) return this.token.value;
    const res = await this.request(`${this.config.issuer}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.config.clientId, client_secret: this.config.clientSecret }).toString(),
    });
    if (!res.ok) throw new SuiteAppsError(`the token endpoint answered HTTP ${res.status}`);
    const body = res.json();
    if (!isRecord(body) || typeof body.access_token !== "string" || !body.access_token) throw new SuiteAppsError("the token endpoint sent no access token");
    const seconds = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 60;
    this.token = { value: body.access_token, until: this.now() + Math.max(0, seconds * 1000 - TOKEN_MARGIN_MS) };
    return this.token.value;
  }

  private async fetchList(organization: string, sub: string): Promise<SuiteAppsList | null> {
    const url = `${this.applicationsUrl}?${new URLSearchParams({ organization, sub })}`;
    const ask = async () => this.request(url, { headers: { authorization: `Bearer ${await this.accessToken()}` } });
    let res = await ask();
    // A token the identity service no longer takes (restarted, key rotated): one more try with a new one.
    if (res.status === 401) {
      this.token = undefined;
      res = await ask();
    }
    if (res.status === 404) return null; // not a member of that organization
    if (!res.ok) throw new SuiteAppsError(`the applications list answered HTTP ${res.status}`);
    const list = parseApplications(res.json());
    if (list.organization !== organization) throw new SuiteAppsError("the applications list is for another organization");
    return list;
  }
}
