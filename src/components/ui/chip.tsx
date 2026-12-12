import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

const chipBase = "inline-flex items-center rounded-md px-3";
const CHIP_SIZES = { md: "h-9 text-body", sm: "h-[30px] text-meta" };

/** Toggle chip for filters; pass `aria-pressed` for its state. */
export function Chip({ className, type = "button", ...props }: ComponentProps<"button">) {
  return (
    <button
      type={type}
      className={cx(
        chipBase,
        CHIP_SIZES.md,
        "bg-frame text-ink transition-colors hover:bg-hover",
        "aria-pressed:bg-violet-soft aria-pressed:text-violet-ink",
        className,
      )}
      {...props}
    />
  );
}

/** Non-interactive chip, e.g. a flag raised by the Consensus Engine (`accent`: the engine's own findings). */
export function Tag({
  tone = "muted",
  size = "md",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: "muted" | "accent"; size?: keyof typeof CHIP_SIZES }) {
  return (
    <span
      className={cx(
        chipBase,
        CHIP_SIZES[size],
        tone === "accent" ? "bg-violet-soft text-violet-ink" : "bg-frame text-ink",
        className,
      )}
      {...props}
    />
  );
}
