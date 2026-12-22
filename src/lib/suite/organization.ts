/**
 * The organization a person signed in through the suite works in on this page (docs/plan-wielodostepnosc.md,
 * decision 5): new rooms go to it and the suite's menu shows its applications. Kept in this browser; the database
 * decides on its own whether the person may use it (`public.get_my_organizations`, `create_room`).
 */

// Not imported from org-credential.ts: that file uses node:crypto, which would pull a polyfill using eval() into the
// browser bundle, and the Content Security Policy refuses it. organization.test.ts keeps the two patterns equal.
export const ORGANIZATION = /^[a-z0-9][a-z0-9-]{0,62}$/;

export const ORGANIZATION_KEY = "sprintdeck:organization";
/** Fired on window when the choice changes, so every part of the page follows it. */
export const ORGANIZATION_EVENT = "sprintdeck:organization";

/** The aliases where the person may enter rooms, from `get_my_organizations()`; [] for anything else. */
export function memberOrganizations(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out = value.flatMap((o) => {
    if (typeof o !== "object" || o === null) return [];
    const { organization, roles } = o as { organization?: unknown; roles?: unknown };
    return typeof organization === "string" && ORGANIZATION.test(organization) && Array.isArray(roles) && roles.includes("member")
      ? [organization]
      : [];
  });
  return [...new Set(out)].sort();
}

/** The stored choice when it is still one of the person's organizations, else the first one; null without any. */
export function pickOrganization(members: string[], stored: string | null): string | null {
  if (stored && members.includes(stored)) return stored;
  return members[0] ?? null;
}

export function storedOrganization(): string | null {
  try {
    return window.localStorage.getItem(ORGANIZATION_KEY);
  } catch {
    return null;
  }
}

export function storeOrganization(alias: string): void {
  if (!ORGANIZATION.test(alias)) return;
  try {
    window.localStorage.setItem(ORGANIZATION_KEY, alias);
  } catch {
    // private mode: the choice lasts until the page reloads
  }
  window.dispatchEvent(new CustomEvent(ORGANIZATION_EVENT, { detail: alias }));
}
