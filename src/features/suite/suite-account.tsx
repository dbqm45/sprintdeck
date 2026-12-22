"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/text-field";
import { suiteAccountName } from "@/lib/suite/account";
import { getBrowserClient, type SprintdeckClient } from "@/lib/supabase/client";
import { en } from "@/messages/en";
import { useOrganization } from "./use-organization";

const t = en.suite;

/**
 * The top bar's account: the person signed in through the suite with Sign out, else the suite's sign-in link (when
 * this Sprintdeck offers it). Sign out ends the Sprintdeck session only; the suite's own stays, as in its other apps.
 * A person in several organizations chooses here the one new rooms and the suite's menu are for.
 */
export function SuiteAccount({ signInOffered }: { signInOffered: boolean }) {
  const [name, setName] = useState<string | null>(null);
  const { members, chosen, choose } = useOrganization();

  useEffect(() => {
    let client: SprintdeckClient;
    try {
      client = getBrowserClient();
    } catch {
      return;
    }
    void client.auth.getSession().then(({ data }) => setName(suiteAccountName(data.session?.user)));
    const { data } = client.auth.onAuthStateChange((_event, session) => setName(suiteAccountName(session?.user)));
    return () => data.subscription.unsubscribe();
  }, []);

  async function signOut() {
    const client = getBrowserClient();
    // A session the server no longer knows still leaves this browser.
    const { error } = await client.auth.signOut();
    if (error) await client.auth.signOut({ scope: "local" });
    setName(null);
  }

  if (name) {
    return (
      <div className="flex items-center gap-2">
        {members.length > 1 && chosen ? (
          <select
            aria-label={t.organization}
            title={t.organization}
            className={inputClasses(false, true) + " h-10 w-auto max-w-[18ch] pr-8"}
            value={chosen}
            onChange={(event) => choose(event.target.value)}
          >
            {members.map((alias) => (
              <option key={alias} value={alias}>
                {alias}
              </option>
            ))}
          </select>
        ) : null}
        {/* On a phone the name would push the menu off the screen: only Sign out shows, and names the person. */}
        <span className="hidden max-w-[16ch] truncate text-label text-muted sm:block" title={`${t.signedInAs} ${name}`}>
          <span className="sr-only">{t.signedInAs} </span>
          {name}
        </span>
        <button type="button" className={buttonClasses({ variant: "outline", className: "max-sm:px-3" })} title={`${t.signedInAs} ${name}`} onClick={() => void signOut()}>
          {t.signOut}
        </button>
      </div>
    );
  }
  if (!signInOffered) return null;
  // A route handler, not a page: a plain link, so the browser leaves for the suite's sign-in.
  return (
    <a href="/auth/suite/login" className={buttonClasses({ variant: "outline", className: "max-sm:px-3" })}>
      {t.signIn}
    </a>
  );
}
