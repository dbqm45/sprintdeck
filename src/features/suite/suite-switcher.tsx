"use client";

import type { Session } from "@supabase/supabase-js";
import { useEffect, useRef, useState, type Ref } from "react";
import { SuiteIcon } from "@/components/ui/suite-icons";
import { suiteAccountName } from "@/lib/suite/account";
import { appInitials, groupApps, isSuiteAppsList, safeAppUrl, type GroupedApp, type SuiteAppsList } from "@/lib/suite/switcher";
import { getBrowserClient, type SprintdeckClient } from "@/lib/supabase/client";
import { en } from "@/messages/en";
import { MARKS } from "./marks";
import { useOrganization } from "./use-organization";

const t = en.suite.switcher;

function Tile({ app, current }: { app: GroupedApp; current: string }) {
  const mark = MARKS[app.app];
  const glyph = (
    <>
      <span className="dis-mark-tile dis-mark-tile--lg" aria-hidden="true">
        {/* A plain img: the mark is a small static SVG of this app, and next/image adds nothing to it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {mark ? <img src={mark} alt="" /> : appInitials(app.name)}
      </span>
      <span className="dis-swtile__label">{app.name}</span>
    </>
  );
  if (app.app === current)
    return (
      <span className="dis-swtile is-current" aria-current="page">
        {glyph}
      </span>
    );
  const url = safeAppUrl(app.url);
  if (app.locked || !url)
    return (
      <span className="dis-swtile is-locked">
        {glyph}
        <span className="dis-swtile__note">{app.locked === "noAccess" || !app.access ? t.noAccess : t.noPage}</span>
      </span>
    );
  return (
    <a className="dis-swtile" href={url} rel="noopener noreferrer">
      {glyph}
    </a>
  );
}

/** The menu itself, for a list; no state (the browser opens and closes the `details`). */
export function SuiteSwitcherMenu({ list, menuRef }: { list: SuiteAppsList; menuRef?: Ref<HTMLDetailsElement> }) {
  const { mine, more } = groupApps(list, en.app.name);
  return (
    <details className="dis-menu-pop" ref={menuRef}>
      <summary aria-label={t.label} title={t.label} className="dis-iconbtn">
        <SuiteIcon name="grid" />
      </summary>
      <div className="dis-switcher text-left">
        <div className="dis-switcher__head">
          <span className="dis-switcher__title">{t.title}</span>
          <span className="dis-muted">{list.organization}</span>
        </div>
        <div className="dis-switcher__card">
          <div className="dis-switcher__label">{t.mine}</div>
          <div className="dis-switcher__grid">
            {mine.map((a) => (
              <Tile key={a.app} app={a} current={list.current} />
            ))}
          </div>
          {more.length > 0 && (
            <>
              <div className="dis-switcher__label">{t.more}</div>
              <div className="dis-switcher__grid">
                {more.map((a) => (
                  <Tile key={a.app} app={a} current={list.current} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </details>
  );
}

async function listFor(accessToken: string, organization: string | null): Promise<SuiteAppsList | null> {
  const query = organization ? `?${new URLSearchParams({ organization })}` : "";
  const res = await fetch(`/api/suite/apps${query}`, { headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) return null;
  const value: unknown = await res.json();
  return isSuiteAppsList(value) ? value : null;
}

/**
 * The suite's app switcher in the top bar: only for a person signed in through the suite, from GET /api/suite/apps with
 * their Supabase token, for the organization chosen on the page. Closes on Escape and on a click outside. Anything else, or a failure, shows nothing.
 */
export function SuiteSwitcher() {
  const [list, setList] = useState<SuiteAppsList | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const { chosen, ready } = useOrganization();

  useEffect(() => {
    if (!ready) return;
    let client: SprintdeckClient;
    try {
      client = getBrowserClient();
    } catch {
      return;
    }
    let live = true;
    let asked: string | null = null;
    const follow = (session: Session | null) => {
      if (!session || !suiteAccountName(session.user)) {
        asked = null;
        if (live) setList(null);
        return;
      }
      // One request per person and organization: a token refresh changes the token, not the list.
      if (asked === session.user.id) return;
      asked = session.user.id;
      listFor(session.access_token, chosen)
        .then((value) => live && setList(value))
        .catch(() => live && setList(null));
    };
    void client.auth.getSession().then(({ data }) => follow(data.session));
    const { data } = client.auth.onAuthStateChange((_event, session) => follow(session));
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [chosen, ready]);

  // Read from the element, not from state: the browser opens it at once, before any toggle event reaches React.
  useEffect(() => {
    if (!list) return;
    const close = () => menu.current?.open && (menu.current.open = false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onClick = (e: MouseEvent) => menu.current && !menu.current.contains(e.target as Node) && close();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [list]);

  if (!list) return null;
  return <SuiteSwitcherMenu list={list} menuRef={menu} />;
}
