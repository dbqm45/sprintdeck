import type { User } from "@supabase/supabase-js";

type AccountUser = Pick<User, "is_anonymous" | "app_metadata" | "user_metadata">;

/**
 * The name to show for a person signed in through the suite, or null for anyone else: no session, or the anonymous
 * session every room participant gets. Supabase Auth keeps the suite's ID token claims in `user_metadata`.
 */
export function suiteAccountName(user: AccountUser | null | undefined): string | null {
  if (!user || user.is_anonymous || user.app_metadata?.provider !== "keycloak") return null;
  const meta = user.user_metadata ?? {};
  const name = [meta.name, meta.full_name, meta.preferred_username].find((v): v is string => typeof v === "string" && v.trim() !== "");
  return (name ?? "Suite user").trim().slice(0, 32);
}
