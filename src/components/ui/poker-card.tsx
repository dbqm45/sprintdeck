import type { ComponentProps } from "react";
import type { Card } from "@/lib/deck";
import { cx } from "@/lib/cx";

type Size = "sm" | "md" | "lg";

const SIZES: Record<Size, string> = {
  sm: "h-16 w-11 text-card-title",
  md: "h-20 w-14 text-section-title",
  lg: "h-[104px] w-[72px] text-page-title",
};

// Word labels ("Very high") get a wider card with a smaller font.
const WORD_SIZES: Record<Size, string> = {
  sm: "h-16 min-w-16 px-3 text-label font-semibold",
  md: "h-20 min-w-20 px-3 text-body font-semibold",
  lg: "h-[104px] min-w-24 px-3 text-card-title font-semibold",
};

const sizeClasses = (card: Card, size: Size) => (card.label.length > 2 ? WORD_SIZES[size] : SIZES[size]);

const base = "inline-flex shrink-0 items-center justify-center rounded-md font-semibold tabular-nums";

/** A card from the deck the player can pick. Selected = `aria-pressed`. */
export function PokerCard({
  card,
  selected = false,
  size = "md",
  className,
  type = "button",
  ...props
}: { card: Card; selected?: boolean; size?: Size } & Omit<ComponentProps<"button">, "children">) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cx(
        base,
        sizeClasses(card, size),
        "border transition-[translate,box-shadow,background-color] duration-150 ease-out",
        selected
          ? "-translate-y-1.5 border-violet bg-violet text-card shadow-panel"
          : cx("border-line bg-card hover:-translate-y-0.5", card.kind === "numeric" ? "text-ink" : "text-muted"),
        className,
      )}
      {...props}
    >
      {card.label}
    </button>
  );
}

/** A seat's card on the table: face down once voted (the back in violet, as on the suite's canvas: a choice made but
 * hidden), a dashed outline while thinking. */
export function HiddenCard({ voted, size = "lg", label }: { voted: boolean; size?: Size; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cx(
        base,
        SIZES[size],
        voted ? "border-[3px] border-card bg-violet shadow-panel" : "border-[1.5px] border-dashed border-line",
      )}
    />
  );
}
