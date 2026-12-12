import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { SuiteIcon } from "./suite-icons";

/** The suite's five states: done, in progress, waiting (for a person or a decision), a problem, nothing yet. */
export type PillState = "ok" | "progress" | "waiting" | "problem" | "neutral";

/** The suite's StatusPill (`dis-pill`): always the state's icon and a word, so colour is never the only signal. */
export function StatusPill({ state, children, className }: { state: PillState; children: ReactNode; className?: string }) {
  return (
    <span className={cx("dis-pill", `dis-pill--${state}`, className)}>
      <SuiteIcon name={state} size={14} />
      <span>{children}</span>
    </span>
  );
}
