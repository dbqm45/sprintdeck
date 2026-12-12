import { Frame } from "@/components/ui/frame";
import type { RoomState } from "@/lib/supabase/rooms";
import { formatPoints } from "@/features/consensus/format";
import { en } from "@/messages/en";
import { deckOf, summarize } from "./derive";

const t = en.room.session;

/** The session so far, from the same numbers as the summary: points (or high-risk items on an ordinal deck). */
export function SessionCard({ state }: { state: RoomState }) {
  const summary = summarize(state);
  const ordinal = deckOf(state).ordinal;
  return (
    <Frame className="px-5 py-4">
      <div className="text-label font-normal text-muted">{t.title}</div>
      <div className="text-section-title tabular-nums">
        {ordinal ? t.risky(summary.highRisk) : t.points(formatPoints(summary.totalPoints))}
      </div>
      <div className="text-meta text-muted">{t.progress(summary.estimated, state.items.length, summary.skipped)}</div>
    </Frame>
  );
}
