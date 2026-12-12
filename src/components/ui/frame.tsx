import type { ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";

/**
 * The suite's frame (`dis-frame`): a soft grey frame around one or more white cards, with a title and a short note
 * above them. One topic per frame.
 */
export function Frame({
  title,
  note,
  className,
  children,
  ...props
}: { title?: ReactNode; note?: ReactNode } & ComponentProps<"section">) {
  return (
    <section className={cx("dis-frame m-0 flex flex-col gap-1.5", className)} {...props}>
      {(title || note) && (
        <div className="dis-frame__head">
          {title && <h2 className="dis-frame__title">{title}</h2>}
          {note && <span className="min-w-0 text-label font-normal text-muted">{note}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A white card inside a frame (`dis-card`). */
export function FrameCard({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("dis-card", className)} {...props} />;
}
