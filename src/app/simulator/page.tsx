import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { Simulator } from "@/features/simulator/simulator";
import { en } from "@/messages/en";

export const metadata: Metadata = {
  title: `${en.simulator.title} · ${en.app.name}`,
};

export default function SimulatorPage() {
  return (
    <AppShell place="simulator">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="m-0 text-page-title">{en.simulator.title}</h1>
          <p className="m-0 max-w-2xl text-body text-muted">{en.simulator.intro}</p>
        </header>
        <Simulator />
      </div>
    </AppShell>
  );
}
