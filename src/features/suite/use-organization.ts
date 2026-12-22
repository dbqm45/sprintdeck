"use client";

import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { suiteAccountName } from "@/lib/suite/account";
import { memberOrganizations, ORGANIZATION_EVENT, pickOrganization, storedOrganization, storeOrganization } from "@/lib/suite/organization";
import { getBrowserClient, type SprintdeckClient } from "@/lib/supabase/client";

export interface OrganizationChoice {
  /** The person's organizations with the member role (from the database); [] for anyone not signed in through the suite. */
  members: string[];
  chosen: string | null;
  /** False until the first answer, so a form does not flash its anonymous variant. */
  ready: boolean;
  choose: (alias: string) => void;
}

/** The organizations of the person signed in through the suite, and the one chosen on this page. */
export function useOrganization(): OrganizationChoice {
  const [members, setMembers] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let client: SprintdeckClient;
    try {
      client = getBrowserClient();
    } catch {
      // Not configured: no organizations; set after the effect, not in it.
      void Promise.resolve().then(() => setReady(true));
      return;
    }
    let live = true;
    let asked: string | null = null;
    const apply = (list: string[]) => {
      if (!live) return;
      setMembers(list);
      setChosen(pickOrganization(list, storedOrganization()));
      setReady(true);
    };
    const follow = (user: User | undefined) => {
      if (!user || !suiteAccountName(user)) {
        asked = null;
        apply([]);
        return;
      }
      if (asked === user.id) return;
      asked = user.id;
      void client
        .rpc("get_my_organizations")
        .then(({ data, error }) => apply(error ? [] : memberOrganizations(data)));
    };
    void client.auth.getSession().then(({ data }) => follow(data.session?.user));
    const { data } = client.auth.onAuthStateChange((_event, session) => follow(session?.user));
    const onChoice = (event: Event) => live && setChosen((event as CustomEvent<string>).detail);
    window.addEventListener(ORGANIZATION_EVENT, onChoice);
    return () => {
      live = false;
      data.subscription.unsubscribe();
      window.removeEventListener(ORGANIZATION_EVENT, onChoice);
    };
  }, []);

  const choose = useCallback((alias: string) => storeOrganization(alias), []);
  return { members, chosen, ready, choose };
}
