import { connection, type NextRequest } from "next/server";
import { SuiteApps } from "@/lib/suite/apps";
import { suiteConfig, type SuiteConfig } from "@/lib/suite/oidc";
import { ORGANIZATION } from "@/lib/suite/org-credential";

/** This app's client id in the suite: the switcher marks its own tile as the current one. */
const CURRENT = "sprintdeck";

let shared: { config: SuiteConfig; apps: SuiteApps } | undefined;

/** One SuiteApps per process, so its cache and service token outlive a request. */
function appsFor(config: SuiteConfig): SuiteApps {
  if (!shared || shared.config.issuer !== config.issuer || shared.config.clientSecret !== config.clientSecret) {
    shared = { config, apps: new SuiteApps(config, { log: (reason) => console.error(`suite apps: ${reason}`) }) };
  }
  return shared.apps;
}

const answer = (body: unknown) => Response.json(body, { headers: { "cache-control": "no-store" } });

/**
 * The suite's app switcher for the person holding the Supabase access token in `Authorization: Bearer`, in the
 * organization of `?organization=<alias>` (the one chosen on the page; default SUITE_ORGANIZATION):
 * `{ organization, current, apps }`, or `{ apps: null }` without the suite sign-in, for anyone but a person signed in
 * through the suite, a non-member, or a failure (the page then shows no menu).
 */
export async function GET(request: NextRequest) {
  await connection();
  let config: SuiteConfig | null;
  try {
    config = suiteConfig(process.env);
  } catch {
    config = null;
  }
  const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const organization = request.nextUrl.searchParams.get("organization") ?? config?.organization ?? "";
  if (!config || !bearer || !ORGANIZATION.test(organization)) return answer({ apps: null });
  const list = await appsFor(config).forAccessToken(bearer, organization);
  return answer(list ? { organization: list.organization, current: CURRENT, apps: list.applications } : { apps: null });
}
