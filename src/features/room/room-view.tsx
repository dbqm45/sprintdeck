"use client";

import { useState } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Frame, FrameCard } from "@/components/ui/frame";
import { StatusPill } from "@/components/ui/status-pill";
import { SuiteIcon } from "@/components/ui/suite-icons";
import type { RoomState } from "@/lib/supabase/rooms";
import { en } from "@/messages/en";
import { AgendaPanel } from "./agenda-panel";
import { isHost } from "./derive";
import { SessionCard } from "./session-card";
import { Stage } from "./stage";
import { SummaryView } from "./summary-view";
import { TeamPanel } from "./team-panel";
import type { useRoom } from "./use-room";

const t = en.room;

const HOST_SECRET_KEY = (slug: string) => `sprintdeck:host-secret:${slug}`;

/** Stored by the create form so the room can show the host link once. */
export function stashHostSecret(slug: string, secret: string) {
  try {
    sessionStorage.setItem(HOST_SECRET_KEY(slug), secret);
  } catch {
    // storage unavailable: the host simply doesn't get the reminder
  }
}

function readHostSecret(slug: string): string | null {
  try {
    return sessionStorage.getItem(HOST_SECRET_KEY(slug));
  } catch {
    return null;
  }
}

function roomUrl(slug: string) {
  return `${window.location.origin}/r/${slug}`;
}

export function RoomView({
  slug,
  state,
  room,
}: {
  slug: string;
  state: RoomState;
  room: ReturnType<typeof useRoom>;
}) {
  const { actions, error, pending, online } = room;
  const [showSummary, setShowSummary] = useState(false);
  const [hostSecret, setHostSecret] = useState(() => readHostSecret(slug));
  const [copied, setCopied] = useState(false);
  const closed = state.room.status === "closed";

  const copyInvite = async () => {
    await navigator.clipboard.writeText(roomUrl(slug));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const dismissHostSecret = () => {
    try {
      sessionStorage.removeItem(HOST_SECRET_KEY(slug));
    } catch {
      // nothing stored
    }
    setHostSecret(null);
  };

  const host = state.participants.find((p) => p.role === "host");
  const roomLine = [
    t.people(state.participants.length),
    host && t.facilitatedBy(host.display_name),
    t.deck(t.decks[state.room.deck] ?? state.room.deck),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <AppShell place="room" room={{ slug, title: state.room.title }}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 min-w-0 text-page-title [overflow-wrap:anywhere]">{state.room.title}</h1>
            <StatusPill state={closed ? "neutral" : "ok"}>{closed ? t.closed : t.live}</StatusPill>
          </div>
          <p className="m-0 mt-1 text-body text-muted">{roomLine}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {!closed && (
            <Button variant="outline" onClick={() => setShowSummary((value) => !value)}>
              {showSummary ? t.nav.backToRoom : t.nav.summary}
            </Button>
          )}
          <Button variant="outline" onClick={() => void copyInvite()} aria-live="polite">
            {copied ? t.nav.copied : t.nav.invite}
          </Button>
        </div>
      </header>

      {hostSecret && isHost(state) && (
        <Frame className="mb-5">
          <FrameCard className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-lead">{t.hostLink.title}</div>
              <p className="m-0 mt-0.5 text-meta text-muted">{t.hostLink.body}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(`${roomUrl(slug)}#host=${hostSecret}`)}
              >
                {t.hostLink.copy}
              </Button>
              <Button variant="ghost" onClick={dismissHostSecret}>
                {t.hostLink.dismiss}
              </Button>
            </div>
          </FrameCard>
        </Frame>
      )}

      {error && (
        <div
          role="alert"
          className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-problem-line bg-problem-bg px-4 py-3 text-label font-normal text-ink"
        >
          <span className="flex items-center gap-2">
            <span className="text-problem">
              <SuiteIcon name="problem" size={16} />
            </span>
            {error}
          </span>
          <Button variant="ghost" size="sm" onClick={actions.dismissError} aria-label="Dismiss">
            ×
          </Button>
        </div>
      )}

      {closed || showSummary ? (
        <SummaryView state={state} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-5">
            <Stage state={state} actions={actions} pending={pending} />
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <AgendaPanel state={state} actions={actions} pending={pending} />
            <SessionCard state={state} />
            <TeamPanel state={state} online={online} actions={actions} />
          </div>
        </div>
      )}
    </AppShell>
  );
}
