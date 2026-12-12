import { cx } from "@/lib/cx";
import type { AvatarTone } from "./derive";

/** Initials in a circle, e.g. "AN" for Anna. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2);
  return letters.toUpperCase();
}

/** The suite's avatar (`dis-avatar`): people only, in one of its four colours, yours in ink. Decorative. */
export function Avatar({
  name,
  label,
  tone,
  className,
}: {
  name?: string;
  label?: string;
  tone?: AvatarTone;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cx("dis-avatar", tone !== undefined && `dis-avatar--${tone}`, className)}>
      {label ?? initials(name ?? "")}
    </span>
  );
}
