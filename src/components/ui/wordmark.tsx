import Image from "next/image";
import mark from "@/design/marks/sprintdeck.svg";
import { en } from "@/messages/en";

/**
 * SprintDeck's mark from the suite's design (src/design/marks/, a pinned copy) and the app's name. `narrow`: on a
 * screen under 380px the name is left to screen readers, for a bar that also holds the account and the app switcher.
 */
export function Wordmark({ narrow = false }: { narrow?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-card-title text-ink">
      <Image src={mark} alt="" width={28} height={28} unoptimized />
      <span className={narrow ? "max-[379px]:sr-only" : undefined}>{en.app.name}</span>
    </span>
  );
}
