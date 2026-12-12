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

/** The Consensus Engine's verdict for a round. */
export function ConsensusBadge({ state }: { state: ConsensusState }) {
  return <StatusPill state={CONSENSUS_PILL[state]}>{en.consensus.states[state]}</StatusPill>;
}
