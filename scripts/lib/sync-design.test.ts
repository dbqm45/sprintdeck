import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FILES, FONTS, MARKS, differences, parseDesignPin, run } from "./sync-design.mjs";

// src/design/ is a copy of di-contract design/ at the pinned commit, never edited by hand; `check` compares it byte
// for byte and names every changed, missing or extra file (scripts/sync-design.mjs).

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const COPY = join(ROOT, "src/design");
const quiet = () => {};

function source() {
  const dir = mkdtempSync(join(tmpdir(), "design-src-"));
  for (const f of FILES) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    copyFileSync(join(COPY, f), join(dir, f));
  }
  mkdirSync(join(dir, "components"));
  writeFileSync(join(dir, "components", "not-copied.css"), ".dis-x {}");
  return dir;
}

describe("the design copy (scripts/sync-design.mjs)", () => {
  it("DESIGN-01: is pinned to a full commit of di-contract and holds exactly the named files", () => {
    const pin = parseDesignPin(JSON.parse(readFileSync(join(ROOT, "scripts/design-pin.json"), "utf8")));
    expect(pin.repo).toBe("dbqm45/di-contract");
    expect(MARKS).toContain("sprintdeck");
    for (const f of FONTS) expect(FILES).toContain(f);
    expect(differences(COPY, COPY)).toEqual([]);
  });

  it("DESIGN-02: sync writes the named files only; check reports a changed, missing or extra file", () => {
    const src = source();
    const target = join(mkdtempSync(join(tmpdir(), "design-copy-")), "design");
    try {
      expect(run("sync", src, "test", target, quiet)).toBe(0);
      expect(existsSync(join(target, "components"))).toBe(false);
      expect(run("check", src, "test", target, quiet)).toBe(0);
      appendFileSync(join(target, "tokens.css"), "\n/* edited */");
      rmSync(join(target, "marks", "sprintdeck.svg"));
      writeFileSync(join(target, "extra.css"), "");
      expect(differences(src, target)).toEqual(["missing: marks/sprintdeck.svg", "differs: tokens.css", "not in design/: extra.css"]);
      expect(run("check", src, "test", target, quiet)).toBe(1);
      expect(run("sync", src, "test", target, quiet)).toBe(0);
      expect(differences(src, target)).toEqual([]);
    } finally {
      rmSync(src, { recursive: true, force: true });
    }
  });

  it("DESIGN-03: a source without the files is 2 and writes nothing", () => {
    const empty = mkdtempSync(join(tmpdir(), "design-empty-"));
    expect(run("check", empty, "empty", join(empty, "copy"), quiet)).toBe(2);
    const partial = source();
    rmSync(join(partial, "icons", "ok.svg"));
    const target = join(empty, "partial");
    expect(run("sync", partial, "partial", target, quiet)).toBe(2);
    expect(existsSync(target)).toBe(false);
  });

  it("DESIGN-04: refuses a pin other than repo and a full sha", () => {
    for (const bad of [
      { repo: "a/b" },
      { repo: "a/b", commit: "abc" },
      { repo: "a b", commit: "a".repeat(40) },
      { repo: "a/b", commit: "a".repeat(40), x: 1 },
    ]) {
      expect(() => parseDesignPin(bad)).toThrow();
    }
  });

  it("DESIGN-05: the command line checks against a local source", () => {
    const src = source();
    try {
      const out = execFileSync("node", [join(ROOT, "scripts/sync-design.mjs"), "check", "--source", src], { encoding: "utf8" });
      expect(out).toContain("✓ the design copy matches");
    } finally {
      rmSync(src, { recursive: true, force: true });
    }
  });
});
