"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { HumanCheck, TURNSTILE_SITE_KEY } from "@/components/ui/human-check";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TextField } from "@/components/ui/text-field";
import { DECKS, type DeckId } from "@/lib/deck";
import { ensureSession, getBrowserClient, hasSession } from "@/lib/supabase/client";
import type { CreatedRoom } from "@/lib/supabase/rooms";
import { en } from "@/messages/en";
import { useOrganization } from "@/features/suite/use-organization";
import { errorMessage } from "./errors";
import { stashHostSecret } from "./room-view";
import { rememberName, rememberedName } from "./use-room";

const t = en.landing.start;

const DECK_OPTIONS = (Object.keys(DECKS) as DeckId[]).map((id) => ({ value: id, label: DECKS[id].name }));

/** A room slug from a pasted link (…/r/<slug>) or the bare 12-character code. */
export function slugFromLink(input: string): string | null {
  const match = /(?:^|\/r\/)([0-9A-Za-z]{12})(?:[/?#].*)?$/.exec(input.trim());
  return match ? match[1] : null;
}

/**
 * Start a room or join one by link. A person signed in through the suite starts rooms of the organization chosen in
 * the top bar (docs/plan-wielodostepnosc.md); without one, only while this Sprintdeck allows rooms without an
 * organization (`anonymousRooms`, SPRINTDECK_ANONYMOUS_ROOMS; the database checks the same).
 */
export function CreateRoomForm({ anonymousRooms = true, signInOffered = false }: { anonymousRooms?: boolean; signInOffered?: boolean }) {
  const router = useRouter();
  const { chosen, ready } = useOrganization();
  const [title, setTitle] = useState("");
  const [name, setName] = useState(rememberedName);
  const [deck, setDeck] = useState<DeckId>("fibonacci");
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // With bot protection on, a visitor without a session passes the human check before creating a room.
  const [needsCheck, setNeedsCheck] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkKey, setCheckKey] = useState(0);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;
    try {
      void hasSession(getBrowserClient()).then((signedIn) => {
        if (!cancelled) setNeedsCheck(!signedIn);
      });
    } catch {
      // not configured: the submit shows the configuration error
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const client = getBrowserClient();
      await ensureSession(client, captchaToken ?? undefined);
      const { data, error: rpcError } = await client.rpc("create_room", {
        p_title: title,
        p_display_name: name,
        p_deck: deck,
        ...(chosen ? { p_organization: chosen } : {}),
      });
      if (rpcError) throw rpcError;
      const room = data as unknown as CreatedRoom;
      rememberName(name);
      stashHostSecret(room.slug, room.host_secret);
      router.push(`/r/${room.slug}`);
    } catch (createError) {
      setError(createError instanceof Error && /NEXT_PUBLIC_SUPABASE/.test(createError.message)
        ? en.room.configError
        : errorMessage(createError));
      setPending(false);
      // A Turnstile token works once. If the sign-in went through, no new check is needed;
      // otherwise get a fresh token for the next attempt.
      if (needsCheck) {
        const signedIn = await hasSession(getBrowserClient()).catch(() => false);
        setNeedsCheck(!signedIn);
        setCaptchaToken(null);
        setCheckKey((key) => key + 1);
      }
    }
  };

  const join = (event: FormEvent) => {
    event.preventDefault();
    const slug = slugFromLink(link);
    if (!slug) {
      setLinkError(t.invalidLink);
      return;
    }
    router.push(`/r/${slug}`);
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="m-0 text-page-title">{t.title}</h2>
        {/* No account needed only where a room may be anonymous and none of the person's organizations is chosen. */}
        <p className="m-0 mt-1 text-body text-muted">{chosen || !anonymousRooms ? t.bodyOrganization : t.body}</p>
      </div>
      {ready && !chosen && !anonymousRooms ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-body text-muted">{t.organizationOnly}</p>
          {signInOffered ? (
            // A route handler, not a page: a plain link, so the browser leaves for the suite's sign-in.
            <a href="/auth/suite/login" className={buttonClasses({ variant: "accent", block: true })}>
              {en.suite.signIn}
            </a>
          ) : null}
        </div>
      ) : (
        <form onSubmit={(event) => void create(event)} className="flex flex-col gap-5">
          {chosen ? (
            <p className="m-0 text-meta text-muted">
              {t.forOrganization} <span className="font-mono text-ink">{chosen}</span>
            </p>
          ) : null}
          <TextField
            label={t.roomTitle}
            placeholder={t.roomTitlePlaceholder}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            required
          />
          <TextField
            label={t.yourName}
            hint={t.hostHint}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={32}
            required
            autoComplete="nickname"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-label">{t.deck}</span>
            <SegmentedControl label={t.deck} options={DECK_OPTIONS} value={deck} onChange={setDeck} />
            <p className="m-0 text-meta text-muted">{en.simulator.deckHint[deck]}</p>
          </div>
          {needsCheck && <HumanCheck key={checkKey} onToken={setCaptchaToken} />}
          {error && (
            <p role="alert" className="m-0 text-meta text-problem">
              {error}
            </p>
          )}
          <Button
            type="submit"
            variant="accent"
            block
            disabled={pending || !title.trim() || !name.trim() || (needsCheck && !captchaToken)}
          >
            {pending ? t.creating : t.create}
          </Button>
        </form>
      )}
      <div className="flex items-center gap-3 text-meta text-muted before:h-px before:flex-1 before:bg-line-soft after:h-px after:flex-1 after:bg-line-soft">
        {t.or}
      </div>
      <form onSubmit={join} className="flex items-start gap-2">
        <div className="flex-1">
          <TextField
            label={t.join}
            hideLabel
            placeholder={t.linkPlaceholder}
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              setLinkError(null);
            }}
            error={linkError ?? undefined}
            mono
          />
        </div>
        <Button type="submit" variant="outline" size="lg" disabled={!link.trim()}>
          {t.join}
        </Button>
      </form>
    </div>
  );
}
