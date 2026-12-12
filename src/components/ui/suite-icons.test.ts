/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CONSENSUS_PILL } from "@/features/consensus/consensus-badge";
import { StatusPill, type PillState } from "./status-pill";
import { SUITE_ICONS, SuiteIcon, type SuiteIconName } from "./suite-icons";

// The suite's StatusPill (dis-pill, always an icon and a word) and its icons, the shapes of the pinned copy
// (src/design/icons/, scripts/sync-design.mjs).

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

/** The shapes of an icon: each <path>/<circle> with its attributes, in order. */
function shapesOf(svg: string) {
  return [...svg.replaceAll(/><\/(path|circle)>/g, "/>").matchAll(/<(path|circle) ([^>]*?)\/>/g)].map(([, tag, attrs]) => [
    tag,
    Object.fromEntries([...attrs!.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  ]);
}

const STATES: PillState[] = ["ok", "progress", "waiting", "problem", "neutral"];

describe("the suite's icons and StatusPill", () => {
  it("PILL-01: every icon has the shapes of the pinned copy, under the suite's root, and is decorative", () => {
    for (const name of Object.keys(SUITE_ICONS) as SuiteIconName[]) {
      const file = read(`design/icons/${name}.svg`);
      expect(file).toMatch(/viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/);
      expect(SUITE_ICONS[name], name).toEqual(shapesOf(file));
      const svg = renderToStaticMarkup(createElement(SuiteIcon, { name }));
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain('stroke-width="2"');
      expect(shapesOf(svg)).toEqual(shapesOf(file));
    }
  });

  it("PILL-02: a pill is dis-pill of its state with that state's icon before the word", () => {
    for (const state of STATES) {
      const html = renderToStaticMarkup(createElement(StatusPill, { state } as Parameters<typeof StatusPill>[0], "Live"));
      expect(html.startsWith(`<span class="dis-pill dis-pill--${state}"><svg`)).toBe(true);
      expect(shapesOf(html)).toEqual(SUITE_ICONS[state]);
      expect(html.replaceAll(/<[^>]+>/g, "")).toBe("Live");
    }
  });

  it("PILL-03: each verdict of the Consensus Engine is one of the five states, agreement done and a wide spread a problem", () => {
    expect(CONSENSUS_PILL).toEqual({ A_consensus: "ok", B_moderate: "waiting", C_high: "problem", D_insufficient: "neutral" });
    for (const state of Object.values(CONSENSUS_PILL)) expect(STATES).toContain(state);
  });
});
