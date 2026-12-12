import Image from "next/image";
import type { ReactNode } from "react";
import mark from "@/design/marks/sprintdeck.svg";
import { SuiteIcon } from "@/components/ui/suite-icons";

/**
 * A page around signing in, in the suite's "Soft: logowanie" look (plan decision W12): the mark, a title, one line,
 * and one white card with the state and at most one black button.
 */
export function SoloCard({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col items-center px-4 pt-12 pb-8 text-center">
      <span className="dis-mark-tile dis-mark-tile--lg mb-4" aria-hidden="true">
        <Image src={mark} alt="" width={28} height={28} unoptimized />
      </span>
      <h1 className="m-0 mb-2 text-page-title">{title}</h1>
      {lead && <p className="m-0 mb-2 text-lead font-normal text-muted">{lead}</p>}
      <section className="mt-4 flex w-full flex-col gap-4 rounded-xl border border-line-soft bg-card p-6 text-left shadow-panel">
        {children}
      </section>
    </main>
  );
}

/** One line of state in a SoloCard: in progress while the page works, a problem when it could not. */
export function SoloNotice({ problem, children }: { problem?: boolean; children: ReactNode }) {
  return problem ? (
    <p role="alert" className="m-0 flex items-start gap-2 rounded-md border border-problem-line bg-problem-bg p-3 text-label font-normal text-problem">
      <SuiteIcon name="problem" size={16} />
      <span>{children}</span>
    </p>
  ) : (
    <p role="status" className="m-0 flex items-start gap-2 rounded-md border border-line-soft bg-frame p-3 text-label font-normal text-ink-2">
      <SuiteIcon name="progress" size={16} />
      <span>{children}</span>
    </p>
  );
}
