"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/chip";
import { Frame, FrameCard } from "@/components/ui/frame";
import { StatusPill } from "@/components/ui/status-pill";
import { HiddenCard, PokerCard } from "@/components/ui/poker-card";
import { Tabs } from "@/components/ui/tabs";
import { TextArea } from "@/components/ui/text-field";
import { numericCards } from "@/lib/deck";
import type { RoomState } from "@/lib/supabase/rooms";
import { ConsensusBadge } from "@/features/consensus/consensus-badge";
import { cardLabel } from "@/features/consensus/format";
import { QuestionList } from "@/features/consensus/question-list";
import { StatList } from "@/features/consensus/stat-list";
import { statRows } from "@/features/consensus/stat-rows";
import { VoteDistribution } from "@/features/consensus/vote-distribution";
import { en } from "@/messages/en";
import { Avatar } from "./avatar";
import {
  analyzeRevealed,
  avatarTone,
  currentItem,
  deckOf,
  isHost,
  latestRound,
  namesById,
  voters,
  type Item,
  type Round,
} from "./derive";
import type { RoomActions } from "./use-room";

const t = en.room;
const c = en.consensus;

interface StageProps {
  state: RoomState;
  actions: RoomActions;
  pending: boolean;
}

/** The current item (per the suite's canvas "SprintDeck: pokój estymacji"): the item, then the votes, the result, or done. */
export function Stage({ state, actions, pending }: StageProps) {
  const item = currentItem(state);
  const host = isHost(state);

  if (!item) {
    return (
      <Frame>
        <FrameCard className="py-10 text-center text-body text-muted">{host ? t.empty.host : t.empty.guest}</FrameCard>
      </Frame>
    );
  }

  const round = latestRound(state, item.id);
  const finished = item.status === "estimated" || item.status === "skipped";
  return (
    <>
      <ItemFrame state={state} item={item} round={round}>
        {finished ? (
          <Done state={state} item={item} actions={actions} pending={pending} />
        ) : !round ? (
          <div className="flex flex-col items-start gap-3">
            <p className="m-0 text-body text-muted">{host ? t.notStarted.host : t.notStarted.guest}</p>
            {host && (
              <Button variant="primary" disabled={pending} onClick={() => void actions.startRound(item.id)}>
                {t.notStarted.start}
              </Button>
            )}
          </div>
        ) : null}
      </ItemFrame>
      {finished || !round ? null : round.status === "voting" ? (
        <Voting key={round.id} state={state} round={round} actions={actions} pending={pending} />
      ) : (
        <Revealed key={round.id} state={state} item={item} round={round} actions={actions} pending={pending} />
      )}
    </>
  );
}

function ItemFrame({
  state,
  item,
  round,
  children,
}: {
  state: RoomState;
  item: Item;
  round: Round | undefined;
  children?: ReactNode;
}) {
  return (
    <Frame note={t.itemOf(item.position, state.items.length, round?.number ?? null)}>
      <FrameCard className="dis-card--pad-lg flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="m-0 text-section-title [overflow-wrap:anywhere]">{item.title}</h2>
          {item.description && (
            <p className="m-0 max-w-[620px] text-lead font-normal whitespace-pre-line text-ink-2">{item.description}</p>
          )}
        </div>
        {children && <div className="border-t border-line-soft pt-4">{children}</div>}
      </FrameCard>
    </Frame>
  );
}

function Voting({ state, round, actions, pending }: { state: RoomState; round: Round } & Omit<StageProps, "state">) {
  const deck = deckOf(state);
  const people = voters(state);
  const votedIds = new Set(round.votes.map((vote) => vote.participant_id));
  const waiting = people.filter((p) => !votedIds.has(p.id)).map((p) => p.display_name);
  const voted = people.length - waiting.length;
  const observing = state.me.role === "observer";

  const pick = (value: string) =>
    void (round.my_vote === value ? actions.clearVote(round.id) : actions.castVote(round.id, value));

  return (
    <>
      <Frame
        title={t.voting.title}
        note={
          <>
            <strong className="font-semibold text-ink">{t.voting.progress(voted, people.length)}</strong>{" "}
            {t.voting.voted} · {waiting.length ? t.voting.waitingFor(waiting) : t.voting.everyone}
          </>
        }
      >
        <FrameCard className="py-6">
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(88px,1fr))] justify-items-center gap-x-4 gap-y-6 p-0">
            {people.map((person) => {
              const isMe = person.id === state.me.participant_id;
              const hasVoted = votedIds.has(person.id);
              return (
                <li key={person.id} className="flex flex-col items-center gap-2">
                  <HiddenCard voted={hasVoted} size="sm" label={t.voting.seatLabel(person.display_name, hasVoted)} />
                  <Avatar name={person.display_name} tone={avatarTone(state, person.id)} className="mt-1 size-10 text-label" />
                  <span className={isMe ? "text-label text-violet-ink" : "text-label"}>
                    {isMe ? t.voting.seat.you : person.display_name}
                  </span>
                  <span className="-mt-1.5 text-meta font-normal text-muted">
                    {hasVoted ? t.voting.seat.voted : t.voting.seat.thinking}
                  </span>
                </li>
              );
            })}
          </ul>
        </FrameCard>
      </Frame>

      <div className="flex flex-wrap items-end justify-between gap-4">
        {observing ? (
          <p className="m-0 text-body text-muted">{t.voting.observing}</p>
        ) : (
          <div role="group" aria-labelledby="your-card" className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span id="your-card" className="text-label">
                {t.voting.yourCard}
              </span>
              <span className="text-meta text-muted">{t.voting.changeHint}</span>
            </div>
            <div className="flex flex-wrap items-end gap-2 pt-2.5">
              {deck.cards.map((card) => (
                <PokerCard
                  key={card.value}
                  card={card}
                  selected={round.my_vote === card.value}
                  disabled={pending}
                  onClick={() => pick(card.value)}
                />
              ))}
            </div>
          </div>
        )}
        {isHost(state) && (
          <Button variant="primary" disabled={pending} onClick={() => void actions.reveal(round.id)}>
            {t.voting.reveal}
          </Button>
        )}
      </div>
    </>
  );
}

type Tab = "statistics" | "questions";

function Revealed({
  state,
  item,
  round,
  actions,
  pending,
}: { state: RoomState; item: Item; round: Round } & Omit<StageProps, "state">) {
  const deck = deckOf(state);
  const analysis = analyzeRevealed(state, round);
  const [tab, setTab] = useState<Tab>("statistics");
  const [estimate, setEstimate] = useState(analysis.recommendation?.card ?? null);
  const [note, setNote] = useState("");
  const host = isHost(state);

  return (
    <>
      <Frame title={t.revealed.title} note={t.revealed.votes(analysis.counts.total, voters(state).length)}>
        <FrameCard className="flex flex-col gap-4">
          {analysis.recommendation ? (
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-page-title tabular-nums">{cardLabel(deck, analysis.recommendation.card)}</span>
              <span className="text-body text-muted">{t.revealed.suggested} ·</span>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <ConsensusBadge state={analysis.state} wrap />
            <Tag size="sm">
              {c.patterns[analysis.pattern]}
              {analysis.counts.numeric > 1 && ` · ${c.stats.steps(analysis.spreadSteps)}`}
            </Tag>
            {analysis.flags.map((flag) => (
              <Tag key={flag} tone="accent" size="sm">
                {c.flags[flag]}
              </Tag>
            ))}
          </div>
          <VoteDistribution analysis={analysis} deck={deck} />
        </FrameCard>
        <FrameCard className="p-0">
          <Tabs
            label={t.revealed.tabsLabel}
            value={tab}
            onChange={setTab}
            className="px-4"
            items={[
              { value: "statistics", label: t.revealed.statistics },
              { value: "questions", label: `${t.revealed.questions} · ${analysis.questions.length}` },
            ]}
          />
          <div role="tabpanel" className="p-4">
            {tab === "statistics" ? (
              <StatList rows={statRows(analysis, deck)} headers={c.stats.headers} />
            ) : (
              <QuestionList
                analysis={analysis}
                deck={deck}
                names={namesById(state)}
                emptyText={t.revealed.noQuestions}
              />
            )}
          </div>
        </FrameCard>
      </Frame>

      {host ? (
        <Frame title={t.revealed.estimate}>
          <FrameCard className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-2 pt-1.5" role="group" aria-label={t.revealed.estimate}>
              {numericCards(deck).map((card) => (
                <PokerCard
                  key={card.value}
                  card={card}
                  size="sm"
                  selected={estimate === card.value}
                  onClick={() => setEstimate(card.value)}
                />
              ))}
            </div>
            <TextArea
              label={t.revealed.note}
              placeholder={t.revealed.notePlaceholder}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={2000}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" disabled={pending} onClick={() => void actions.skip(item.id)}>
                {t.revealed.skip}
              </Button>
              <Button variant="outline" disabled={pending} onClick={() => void actions.startRound(item.id)}>
                {t.revealed.revote}
              </Button>
              <Button
                variant="primary"
                disabled={pending || !estimate}
                onClick={() => estimate && void actions.finalize(item.id, estimate, note)}
              >
                {t.revealed.confirm(estimate ? cardLabel(deck, estimate) : "")}
              </Button>
            </div>
          </FrameCard>
        </Frame>
      ) : (
        <p className="m-0 text-label font-normal text-muted">{t.revealed.waitingForHost}</p>
      )}
    </>
  );
}

function Done({ state, item, actions, pending }: { state: RoomState; item: Item } & Omit<StageProps, "state">) {
  const deck = deckOf(state);
  const allDone = state.items.every((i) => i.status === "estimated" || i.status === "skipped");
  return (
    <div className="flex flex-col items-start gap-3">
      {item.status === "estimated" && item.final_estimate ? (
        <StatusPill state="ok">{t.done.estimated(cardLabel(deck, item.final_estimate))}</StatusPill>
      ) : (
        <StatusPill state="neutral">{t.done.skipped}</StatusPill>
      )}
      {item.notes.map((note) => (
        <p key={note.id} className="m-0 text-body text-muted">
          {note.content}
        </p>
      ))}
      {allDone && <p className="m-0 text-body text-muted">{t.done.allDone}</p>}
      {allDone && isHost(state) && (
        <Button variant="primary" disabled={pending} onClick={() => void actions.closeRoom()}>
          {t.done.endSession}
        </Button>
      )}
    </div>
  );
}
