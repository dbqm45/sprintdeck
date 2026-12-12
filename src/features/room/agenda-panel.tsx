"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Frame, FrameCard } from "@/components/ui/frame";
import { cx } from "@/lib/cx";
import type { RoomState } from "@/lib/supabase/rooms";
import { cardLabel } from "@/features/consensus/format";
import { en } from "@/messages/en";
import { deckOf, isHost, latestRound } from "./derive";
import type { RoomActions } from "./use-room";

const t = en.room.agenda;

export function AgendaPanel({
  state,
  actions,
  pending,
}: {
  state: RoomState;
  actions: RoomActions;
  pending: boolean;
}) {
  const [title, setTitle] = useState("");
  const host = isHost(state);
  const deck = deckOf(state);
  const items = [...state.items].sort((a, b) => a.position - b.position);
  const done = items.filter((item) => item.status === "estimated" || item.status === "skipped").length;
  const voting = state.rounds.some((round) => round.status === "voting");

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (await actions.addItem(title)) setTitle("");
  };

  return (
    <Frame title={t.queue} note={t.title(done, items.length)}>
      <FrameCard className="p-1.5">
        <ol className="m-0 list-none p-0">
          {items.map((item, index) => {
            const isCurrent = item.id === state.room.current_item_id;
            const round = latestRound(state, item.id);
            const canSelect = host && !isCurrent && !voting && item.status !== "estimated";
            const isVoting = isCurrent && round?.status === "voting";
            const content = (
              <>
                <span
                  className={cx("w-5 shrink-0 tabular-nums", isCurrent ? "font-semibold text-violet-ink" : "text-muted")}
                >
                  {index + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col text-left">
                  <span
                    className={cx(
                      "truncate",
                      isCurrent ? "font-semibold text-ink" : item.status === "pending" ? "text-ink" : "text-muted",
                      item.status === "skipped" && "line-through",
                    )}
                  >
                    {item.title}
                  </span>
                  {isVoting && <span className="text-meta text-progress">{t.votingNow}</span>}
                </span>
                <Estimate
                  label={
                    item.status === "estimated" && item.final_estimate
                      ? cardLabel(deck, item.final_estimate)
                      : isVoting
                        ? "…"
                        : "–"
                  }
                  done={item.status === "estimated"}
                  current={isVoting}
                />
                {canSelect && <span className="sr-only">{t.makeCurrent}</span>}
              </>
            );
            const rowClasses = cx(
              "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-label font-normal",
              isCurrent && "bg-violet-soft",
            );
            return (
              <li key={item.id} aria-current={isCurrent ? "step" : undefined}>
                {canSelect ? (
                  <button
                    type="button"
                    className={cx(rowClasses, "transition-colors hover:bg-hover")}
                    onClick={() => void actions.setCurrentItem(item.id)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={rowClasses}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      </FrameCard>
      {host && state.room.status === "open" && (
        <FrameCard>
          <form onSubmit={(event) => void add(event)} className="flex gap-2">
            <label className="sr-only" htmlFor="new-item">
              {t.addLabel}
            </label>
            <input
              id="new-item"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t.addPlaceholder}
              maxLength={200}
              className="h-10 min-w-0 flex-1 rounded-md border border-line bg-card px-3 text-body text-ink outline-none placeholder:text-muted focus:border-focus focus:shadow-[0_0_0_3px_var(--violet-soft)] focus-visible:outline-none"
            />
            <Button type="submit" variant="outline" disabled={pending || !title.trim()}>
              {t.add}
            </Button>
          </form>
        </FrameCard>
      )}
    </Frame>
  );
}

/** The estimate box at the end of a queue row: the final estimate, "…" while voting, "–" before. Decorative only
 * where the row says the same in words. */
function Estimate({ label, done, current }: { label: string; done: boolean; current: boolean }) {
  return (
    <span
      className={cx(
        "grid h-7 min-w-8 shrink-0 place-items-center rounded-sm border px-2 text-label font-semibold tabular-nums",
        done
          ? "border-line bg-frame text-ink"
          : current
            ? "border-progress-line bg-progress-bg text-progress"
            : "border-line-soft bg-card text-muted",
      )}
    >
      {label}
    </span>
  );
}
