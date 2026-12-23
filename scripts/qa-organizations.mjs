// People and a room of an organization for the qa scenarios in qa/scenarios/organizations.feature
// (docs/plan-wielodostepnosc.md, step 5). Local stack only: it signs three people in through the throwaway issuer
// (scripts/lib/suite-test-issuer.mjs), gives them organizations with a credential signed by the server's own code and
// the local Vault secret (supabase/seed.sql), and lets the Acme member open one room of Acme:
//
//   QA_ACME_TOKEN    member of acme          QA_VIEWER_TOKEN  in acme, but only viewer
//   QA_GLOBEX_TOKEN  member of globex        QA_ACME_ROOM     the slug of the Acme room
//   QA_SUPABASE_KEY  the stack's publishable key (the `apikey` header)
//
// In GitHub Actions the values go to $GITHUB_ENV (the tokens masked); elsewhere to qa/.env.organizations, which is
// ignored by git: `set -a; . qa/.env.organizations; set +a` before `qa test`. The sessions last an hour.
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { signOrgCredential } from "../src/lib/suite/org-credential.ts";
import { localStack, rpc, signIn, startIssuer } from "./lib/suite-test-issuer.mjs";

const secret = process.env.SPRINTDECK_ORG_SECRET || "local-only-sprintdeck-org-secret-not-for-production";
const stack = localStack();
const issuer = await startIssuer();

async function person(name, orgs) {
  const sub = randomUUID();
  const session = await signIn(stack, issuer.idToken({ sub, name }));
  const set = await rpc(stack, session.access_token, "set_suite_organizations", { p_credential: signOrgCredential(sub, orgs, secret) });
  if (!set.ok) throw new Error(`set_suite_organizations refused ${name}: ${set.status} ${set.value?.message ?? ""}`);
  return session.access_token;
}

try {
  const acme = await person("Ada Acme", { acme: ["member"] });
  const globex = await person("Gus Globex", { globex: ["member"] });
  const viewer = await person("Val Viewer", { acme: ["viewer"] });
  const room = await rpc(stack, acme, "create_room", { p_title: "Acme planning", p_display_name: "Ada", p_deck: "fibonacci", p_organization: "acme" });
  if (!room.ok || room.value?.organization !== "acme") throw new Error(`create_room refused the Acme room: ${room.status} ${room.value?.message ?? ""}`);

  const values = {
    QA_SUPABASE_KEY: stack.key,
    QA_ACME_TOKEN: acme,
    QA_GLOBEX_TOKEN: globex,
    QA_VIEWER_TOKEN: viewer,
    QA_ACME_ROOM: room.value.slug,
  };
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join("");
  if (process.env.GITHUB_ENV) {
    for (const token of [acme, globex, viewer]) console.log(`::add-mask::${token}`);
    appendFileSync(process.env.GITHUB_ENV, lines);
  } else {
    writeFileSync("qa/.env.organizations", lines, { mode: 0o600 });
  }
  console.log(`ok: three people and the Acme room ${room.value.slug} for the organization scenarios`);
} catch (error) {
  console.error(`qa organizations failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  issuer.close();
}
