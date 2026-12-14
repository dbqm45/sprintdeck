import type { ConsensusState } from "@/lib/consensus";
import { StatusPill, type PillState } from "@/components/ui/status-pill";
import { en } from "@/messages/en";

/** The verdict as one of the suite's states: agreement is done, a moderate spread waits for a talk, a wide one is a problem. */
export const CONSENSUS_PILL: Record<ConsensusState, PillState> = {
  A_consensus: "ok",
  B_moderate: "waiting",
  C_high: "problem",
  D_insufficient: "neutral",
};

/**
 * The Consensus Engine's verdict for a round. The longest verdict is wider than a card on a narrow phone, so outside a
 * table (`wrap`) the pill may take two lines instead of pushing the page sideways.
 */
export function ConsensusBadge({ state, wrap = false }: { state: ConsensusState; wrap?: boolean }) {
  return (
    <StatusPill state={CONSENSUS_PILL[state]} className={wrap ? "h-auto min-h-6 max-w-full py-0.5 whitespace-normal" : undefined}>
      {en.consensus.states[state]}
    </StatusPill>
  );
}
