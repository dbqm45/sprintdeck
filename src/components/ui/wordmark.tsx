import Image from "next/image";
import mark from "@/design/marks/sprintdeck.svg";
import { en } from "@/messages/en";

/** SprintDeck's mark from the suite's design (src/design/marks/, a pinned copy) and the app's name. */
export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 text-card-title text-ink">
      <Image src={mark} alt="" width={28} height={28} unoptimized />
      {en.app.name}
    </span>
  );
}
