import { describe, expect, it } from "vitest";
import { appInitials, groupApps, isSuiteAppsList, safeAppUrl } from "./switcher";

const list = {
  organization: "acme",
  current: "sprintdeck",
  apps: [
    { app: "di-release", name: "DI Release", url: "https://release.example.dev", access: true },
    { app: "sprintdeck", name: "Sprintdeck", url: "https://sprintdeck.example.dev", access: true },
    { app: "di-decision", name: "DI Decision", url: "https://decision.example.dev", access: false },
    { app: "di-channels", name: "DI Channels", url: null, access: true },
  ],
};

describe("the switcher's helpers", () => {
  it("knows a list from { apps: null } and other answers", () => {
    expect(isSuiteAppsList(list)).toBe(true);
    expect(isSuiteAppsList({ apps: null })).toBe(false);
    expect(isSuiteAppsList(null)).toBe(false);
    expect(isSuiteAppsList({ ...list, apps: [{ app: "x", name: "X" }] })).toBe(false);
  });

  it("links only https pages (http on localhost) without user info", () => {
    expect(safeAppUrl("https://release.example.dev/ui")).toBe("https://release.example.dev/ui");
    expect(safeAppUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(safeAppUrl("http://release.example.dev")).toBeNull();
    expect(safeAppUrl("https://a:b@release.example.dev")).toBeNull();
    expect(safeAppUrl("javascript:alert(1)")).toBeNull();
    expect(safeAppUrl(null)).toBeNull();
  });

  it("makes initials for a tile without a mark", () => {
    expect(appInitials("DI Release")).toBe("DR");
    expect(appInitials("sprintdeck")).toBe("S");
    expect(appInitials("  ")).toBe("?");
  });

  it("puts this app and those with a role and a page first, the rest with why", () => {
    const { mine, more } = groupApps(list);
    expect(mine.map((a) => a.app)).toEqual(["di-release", "sprintdeck"]);
    expect(more.map((a) => [a.app, a.locked])).toEqual([
      ["di-decision", "noAccess"],
      ["di-channels", "noPage"],
    ]);
  });

  it("always shows this app, even when the list leaves it out", () => {
    const { mine } = groupApps({ ...list, apps: list.apps.filter((a) => a.app !== "sprintdeck") });
    expect(mine[0]).toEqual({ app: "sprintdeck", name: "Sprintdeck", url: null, access: true });
  });
});
