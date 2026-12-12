import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type BadgeTone = "positive" | "warning" | "negative" | "muted";

const TONES: Record<BadgeTone, string> = {
  positive: "bg-ok-bg text-ok",
  warning: "bg-waiting-bg text-waiting",
  negative: "bg-problem-bg text-problem",
  muted: "bg-frame text-muted",
};

/** Status pill with a dot. Always carries words — colour is never the only signal. */
// Minimum heights: a long state name may wrap on a narrow screen.
const SIZES = {
  md: "min-h-[30px] py-1 text-meta",
  sm: "min-h-[26px] py-0.5 text-meta",
  xs: "min-h-[22px] py-0.5 text-[11px] leading-4",
};

export function Badge({
  tone,
  size = "md",
  children,
  className,
}: {
  tone: BadgeTone;
  size?: keyof typeof SIZES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-2 rounded-full px-3 font-medium before:shrink-0",
        SIZES[size],
        "before:size-2 before:rounded-full before:bg-current",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
