/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The suite's look (K1 of the suite redesign): colours only from the pinned tokens (src/design/tokens.css, a copy of
// dbqm45/di-contract design/), Inter served by the app itself, light only, no orange outside SprintDeck's mark; K2:
// type sizes only from the tokens, states only as the suite's StatusPill.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const css = read("app/globals.css");
const tokens = read("design/tokens.css");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("design") && !f.endsWith("look.test.ts"))
  .map((f) => ({ file: f, text: read(f) }));

describe("the suite's look", () => {
  it("LOOK-01: globals.css writes no colour out and imports the pinned tokens, the shared classes and Inter", () => {
    const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|hsl|oklch|oklab)a?\(/i);
    expect(code).toContain('@import "../design/tokens.css";');
    expect(code).toContain('@import "../design/components.css" layer(components);');
    expect(code).toContain('src: url("../design/fonts/inter-latin.woff2")');
    expect(code).toContain('src: url("../design/fonts/inter-latin-ext.woff2")');
  });

  it("LOOK-02: Tailwind's palette is off and every colour and text size of the theme is a token", () => {
    const theme = css.match(/@theme \{([\s\S]*?)\n\}/)![1];
    expect(theme).toContain("--color-*: initial;");
    const values = [...theme.matchAll(/--(color|text|shadow)-([a-z0-9-]+): ([^;]+);/g)];
    expect(values.length).toBeGreaterThan(40);
    for (const [, kind, name, value] of values) {
      const token = value.match(/^var\(--([a-z0-9-]+)\)$/)?.[1];
      expect(token, `--${kind}-${name}`).toBeDefined();
      expect(tokens, `--${token} is a suite token`).toMatch(new RegExp(`^\\s*--${token}:`, "m"));
    }
  });

  it("LOOK-03: light only, no Geist, and no class of the old palette or the orange accent is left", () => {
    expect(css).not.toMatch(/prefers-color-scheme|color-scheme: dark/);
    expect(css).toContain("color-scheme: light;");
    const old =
      /(?<![\w-])(bg|text|border|ring|outline|fill|stroke|divide|shadow|from|to|via|decoration|caret)-(surface(-muted|-raised|-hover)?|ink-(muted|faint)|line-strong|brand(-[a-z]+)?|on-brand|tooltip|on-tooltip|positive(-tint)?|warning(-tint)?|negative(-tint)?|lift)(?![\w-])|var\(--(surface|brand|line-strong|ink-muted|ink-faint)/;
    const oldSizes = /(?<![\w-])text-(hero|kpi|title|heading|caption|overline)(?![\w-])/;
    expect(sources.length).toBeGreaterThan(20);
    for (const { file, text } of sources) {
      expect(text, file).not.toMatch(old);
      expect(text, file).not.toMatch(oldSizes);
      expect(text, file).not.toMatch(/next\/font\/google|geist/i);
      expect(text, file).not.toMatch(/#[0-9a-f]{6}\b|rgba?\(/i);
    }
  });

  it("LOOK-04: every text size is a token, and states are the suite's StatusPill, not the old Badge", () => {
    // Tailwind's own sizes (text-sm, text-xl …) and arbitrary ones (text-[15px]) are not the suite's type scale.
    const sizes = /(?<![\w-])text-(xs|sm|base|lg|[2-9]?xl|\[\d[^\]]*\])(?![\w-])/;
    for (const { file, text } of sources) {
      expect(text, file).not.toMatch(sizes);
      expect(text, file).not.toMatch(/components\/ui\/badge|<Badge\b/);
    }
  });
});
