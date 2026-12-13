import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import mark from "@/design/marks/sprintdeck.svg";
import { SuiteIcon } from "@/components/ui/suite-icons";
import { SuiteSwitcher } from "@/features/suite/suite-switcher";
import { cx } from "@/lib/cx";
import { en } from "@/messages/en";

const t = en.shell;

/** Where the page is: the room you are in, or the Simulator. The start page keeps its own layout (plan SD1). */
export type ShellPlace = "room" | "simulator";

const ICON = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

const icons = {
  newRoom: (
    <svg {...ICON}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  room: (
    <svg {...ICON}>
      <rect x="3" y="6" width="10" height="14" rx="2" />
      <path d="M16 4.5h1a2 2 0 0 1 2 2V16" />
    </svg>
  ),
  simulator: (
    <svg {...ICON}>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />
      <path d="M7.5 15h9" />
    </svg>
  ),
};

function NavLink({ href, icon, label, active }: { href: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link href={href} className={cx("dis-snav", active && "is-active")} aria-current={active ? "page" : undefined}>
      {icon}
      <span className="dis-snav__label truncate">{label}</span>
    </Link>
  );
}

/**
 * The suite's shell (dbqm45/pdi docs/plan-redesign-suity.md, decision SD1): the menu on the canvas with only the
 * places SprintDeck has, the page in one white card under the top bar. The menu folds on a phone without script
 * (the checkbox before `.dis-sidebar__app`).
 */
export function AppShell({
  place,
  room,
  actions,
  children,
}: {
  place: ShellPlace;
  room?: { slug: string; title: string };
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dis-app dis-shell flex-1">
      <aside className="dis-sidebar">
        <input type="checkbox" id="app-menu" className="dis-menu-toggle" />
        <div className="dis-sidebar__app">
          <span className="dis-mark-tile" aria-hidden="true">
            <Image src={mark} alt="" width={24} height={24} unoptimized />
          </span>
          <span className="dis-sidebar__app-text">
            <span className="dis-sidebar__app-name">{en.app.name}</span>
            <span className="dis-sidebar__app-code">{t.code}</span>
          </span>
          <label htmlFor="app-menu" className="dis-iconbtn dis-menu-button" title={t.menu}>
            <SuiteIcon name="menu" />
            <span className="dis-sr">{t.menu}</span>
          </label>
        </div>
        <div className="dis-menu">
          <nav className="dis-sidebar__group" aria-label={t.rooms}>
            <div className="dis-sidebar__label">{t.rooms}</div>
            <NavLink href="/" icon={icons.newRoom} label={t.newRoom} active={false} />
            {room && <NavLink href={`/r/${room.slug}`} icon={icons.room} label={room.title} active={place === "room"} />}
          </nav>
          <div className="dis-sidebar__rule" />
          <nav className="dis-sidebar__group" aria-label={t.practice}>
            <div className="dis-sidebar__label">{t.practice}</div>
            <NavLink href="/simulator" icon={icons.simulator} label={t.simulator} active={place === "simulator"} />
          </nav>
        </div>
      </aside>
      <main className="dis-main">
        <div className="dis-page">
          <header className="dis-topbar">
            <div className="dis-crumbs">
              <span>{en.app.name}</span>
              <span className="dis-crumbs__sep" aria-hidden="true">
                /
              </span>
              <span className="dis-crumbs__here">{place === "room" ? t.room : t.simulator}</span>
            </div>
            <div className="dis-topbar__right">
              {actions}
              <SuiteSwitcher />
            </div>
          </header>
          <div className="dis-content">{children}</div>
        </div>
      </main>
    </div>
  );
}
