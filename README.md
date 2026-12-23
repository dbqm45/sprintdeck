# Sprintdeck

Planning Poker z **Consensus Engine** — aplikacja, która nie tylko zbiera głosy,
ale pomaga zespołowi zrozumieć rozbieżności i szybciej dojść do wspólnej decyzji.

Status: MVP w budowie. Plan realizacji: [docs/PLAN.md](docs/PLAN.md).

## Uruchomienie lokalne

Wymagania: Node.js 22+.

```bash
npm install
npm run dev        # http://localhost:3000 — symulator: /simulator
```

| Skrypt | Co robi |
|---|---|
| `npm run dev` | serwer deweloperski |
| `npm test` | testy jednostkowe (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | generuje typy tras i uruchamia `tsc` |
| `npm run build` | build produkcyjny |
| `npm run db:start` | lokalny Supabase w Dockerze (pierwsze uruchomienie pobiera obrazy) |
| `npm run db:test` | testy bazy (pgTAP): RLS, RPC, ukryte głosy, retencja |
| `npm run db:reset` | odtwarza bazę z migracji |
| `npm run db:types` | regeneruje `src/lib/supabase/database.types.ts` po zmianie migracji |
| `npm run db:env` | zapisuje klucze lokalnego Supabase do `.env.local` |
| `npm run e2e` | testy end-to-end (Playwright): buduje aplikację, uruchamia ją i przechodzi przepływy z kilkoma uczestnikami; `e2e/accessibility.spec.ts` sprawdza każdą stronę axe-core |

Backend pokoi wymaga Dockera. Po `npm run db:start` uruchom `npm run db:env` — zapisze klucze
lokalnego Supabase do `.env.local` (ręcznie: skopiuj `.env.example` i wpisz `PUBLISHABLE_KEY`
z `npx supabase status`). Testy E2E potrzebują tego samego oraz przeglądarki:
`npx playwright install chromium` (raz).

### Scenariusze qa i DI Quality

`qa/` to projekt testów [qa](https://github.com/dbqm45/qa-platform) (narzędzie DI Quality): `qa/qa.yaml` i scenariusze
Gherkin w `qa/scenarios/` (pokój jednej osoby: utworzenie, oszacowanie elementu, nieistniejący pokój, zły link). Job
`qa` w CI buduje aplikację bez klucza Turnstile (bez sprawdzenia człowieka), uruchamia ją na porcie 3100 z lokalnym
Supabase i przechodzi scenariusze akcją `qa-test` z qa-platform. Gdy repozytorium ma zmienną Actions `QA_QUALITY_URL`
(adres DI Quality) i sekret `QA_QUALITY_TOKEN` (token wysyłki projektu `sprintdeck` w DI Quality), każdy przebieg trafia
do DI Quality z raportem; bez nich job tylko testuje. Lokalnie, przy działającej aplikacji na porcie 3100:
`qa test -s scenarios/room.feature` w katalogu `qa/` (qa z qa-platform, `uv run qa` w jego repozytorium).

`qa/scenarios/organizations.feature` sprawdza pokoje organizacji na prawdziwej lokalnej bazie, przez jej funkcje (jak
strony):
- członek Acme zakłada pokój Acme i go widzi;
- członek innej organizacji pokoju nie widzi i do niego nie dołączy;
- osoba z Acme bez roli `member` też nie dołączy;
- nikt nie założy pokoju w organizacji, do której nie należy.

Osoby i pokój Acme przygotowuje `npm run qa:organizations` (`scripts/qa-organizations.mjs`): loguje trzy osoby przez
jednorazowego wystawcę tokenów (`scripts/lib/suite-test-issuer.mjs`, ten sam co w `npm run db:check-identity`) i daje
im organizacje poświadczeniem z lokalnym sekretem. Wymaga stosu uruchomionego z `SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL`
(jak job `db`). W CI wartości trafiają do zmiennych joba, lokalnie do `qa/.env.organizations` (poza gitem):
`set -a; . ./.env.organizations; set +a`, potem `qa test -s scenarios/organizations.feature` w `qa/`.

## Logowanie przez suitę i pokój z DI Decision

Plan: dbqm45/pdi `docs/plan-pokoj-sprintdeck.md`. Bez tych ustawień wszystko działa jak dotąd, z logowaniem
anonimowym.

- **Logowanie przez suitę** („Sign in with the suite”, `/auth/suite/login`): osoba loguje się w DI Identity (Keycloak,
  realm `suite`, klient `sprintdeck`). Serwer sprintdecka prowadzi kod z PKCE, z zakresem `openid organization:*`, i
  przekazuje ID token do Supabase Auth (`grant_type=id_token`, dostawca `keycloak`, `email_optional`). Powstaje
  nieanonimowy użytkownik z nazwą z suity, bez e-maila. Strona główna pokazuje wtedy tę nazwę i „Sign out”
  (`SuiteAccount`), które kończy tylko sesję Sprintdecka; sesja suity zostaje, jak w jej innych aplikacjach. Wchodzi
  członek dowolnej organizacji z rolą `sprintdeck:member` w niej; inni widzą powód. Role bierze się tylko z
  `organization.<alias>.resource_access.sprintdeck.roles` (role per organizacja, dbqm45/di-identity
  `docs/plan-role-per-organizacja.md`, krok 6); zwykłego `resource_access` sprintdeck nie czyta, a claim w postaci listy
  aliasów nie daje roli. Dlaczego nie zwykłe przekierowanie Supabase: prosi zawsze o zakres `email`, którego realm tej
  aplikacji nie daje (DI3).
- **Organizacje** (`docs/plan-wielodostepnosc.md`): Supabase Auth nie zachowuje claimu `organization`, więc zaraz po
  logowaniu serwer podpisuje organizacje osoby z jej rolami (`src/lib/suite/org-credential.ts`, HMAC-SHA256 z
  `SPRINTDECK_ORG_SECRET`, ważne 2 minuty) i przekazuje je bazie jej własną sesją (`set_suite_organizations`). Baza
  sprawdza podpis sekretem z Vault i to, że poświadczenie należy do tej osoby, i trzyma organizacje 12 godzin. Osoba w
  kilku organizacjach wybiera jedną obok swojej nazwy (wybór zostaje w przeglądarce); w niej powstają nowe pokoje i dla
  niej jest siatka aplikacji. Do pokoju organizacji wchodzi tylko jej członek z rolą `member`; dla innych pokój nie
  istnieje. `SPRINTDECK_ANONYMOUS_ROOMS=0` (czytane przy żądaniu) chowa formularz pokoju przed osobą bez organizacji i
  proponuje logowanie przez suitę; bazę przełącza osobno `private.config.anonymous_rooms`.
- **Przełącznik aplikacji suity** (siatka w pasku, kontrakt di-contract 0.38.0, jak w DI Decision, DI Release, DI
  Definition i DI Release Control): tylko dla osoby zalogowanej przez suitę. Przeglądarka pyta (GET)
  `/api/suite/apps?organization=<wybrana>` ze swoim tokenem Supabase (bez parametru: `SUITE_ORGANIZATION`); serwer
  sprawdza w Supabase Auth, czyj to token (`sub` z tożsamości `keycloak` tego wystawcy), i pyta DI Identity (GET)
  `<origin-wystawcy>/api/suite/applications?organization=<alias>&sub=…` (członkostwo rozstrzyga DI Identity) tokenem
  konta usługowego klienta `sprintdeck` (client_credentials; rola `di-identity:applications-reader` z realmu
  di-identity, klient na liście `OIDC_SERVICE_CLIENTS`). Odpowiedź sprawdza z kontraktem (`src/lib/suite/apps.ts`,
  wzorce porównuje z przypiętym `src/lib/suite/contract/applications.v0.38.0.schema.json` test `apps.test.ts`), trzyma 5
  minut (błąd 1 minutę), nie loguje tokenów ani wartości. Bez logowania przez suitę, dla osoby spoza organizacji albo
  przy błędzie siatki nie ma. Kafelki (`src/features/suite/suite-switcher.tsx`, `src/lib/suite/switcher.ts`): „Your
  apps” (ta aplikacja i te z rolą i stroną), „More in the suite” (bez roli: „No access”, bez strony: „No page here”);
  znaki z `src/design/marks/`.
- **Pokój z agendy „Discuss with team”** (`/from-pdi`): link z DI Decision niesie sprawy w części `#` adresu, podpisane
  HMAC-SHA256 wspólnym sekretem (`PDI_SPRINTDECK_SECRET`) i ważne do godziny. Serwer sprawdza podpis
  (`/api/pdi-agenda`, `src/lib/pdi-agenda.ts`). Osoba zalogowana przez suitę zostaje prowadzącą pokoju z talią
  „Risk”, a każda sprawa staje się zadaniem. Ten sam link otwarty drugi raz w tej przeglądarce wraca do tego samego
  pokoju. Każde zadanie pamięta, z której sprawy w pdi pochodzi (`items.external_ref`, funkcje `set_item_ref` i
  `get_item_refs`). Decyzję zapisuje się dalej w DI Decision. Pokój należy do organizacji agendy: link w wersji
  `v: 2` niesie ją jako `org`, a baza zakłada pokój tylko prowadzącemu z rolą `member` w tej organizacji (inaczej strona
  mówi, której organizacji brakuje). Link `v: 1` (DI Decision sprzed kroku 4 planu wielodostępności, bez `org`)
  jest odrzucany od kroku 6.
- **Wyniki z powrotem do DI Decision** (plan: dbqm45/pdi `docs/plan-wyniki-sprintdecka.md`): w podsumowaniu pokoju
  prowadzący ma „Send results to DI Decision”, gdy ustawiono `NEXT_PUBLIC_PDI_URL`. Serwer (`/api/pdi-results`,
  `src/lib/pdi-results.ts`) sam czyta stan pokoju tokenem prowadzącego i dla zadań z pdi zbiera:
  - ocenę końcową;
  - głosy ostatniej odkrytej rundy policzone po kartach, bez nazwisk;
  - stan zgody, liczbę rund i do trzech notatek.

  Podpisuje to tym samym sekretem i odsyła przeglądarkę na `<pdi>/discuss/results`. Tam decydent ogląda wyniki i
  dołącza je do agendy. Wyniki (`v: 2`) podają organizację pokoju, odczytaną z bazy, nie z przeglądarki; DI Decision
  przyjmuje tylko wyniki pokoju swojej organizacji.

Lokalnie:
1. W `/etc/hosts`: `127.0.0.1 host.docker.internal`; w realmie klient `sprintdeck` z
   `REDIRECT_SPRINTDECK=http://127.0.0.1:3000/auth/suite/callback` (di-identity `configure`) i rola `sprintdeck:member`
   dla osoby.
2. `SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL=http://host.docker.internal:8180/realms/suite` i
   `SUPABASE_AUTH_EXTERNAL_KEYCLOAK_SECRET=<sekret klienta sprintdeck>` w środowisku, potem `npm run db:start`.
3. W `.env.local`: `NEXT_PUBLIC_SUITE_SIGN_IN=1`, `SUITE_ISSUER` (ten sam adres), `SUITE_CLIENT_SECRET`,
   `SUITE_ORGANIZATION` (organizacja wybierana na start), `SPRINTDECK_ORG_SECRET` (lokalnie wartość z `.env.example`,
   ta sama co w `supabase/seed.sql`), `PDI_SPRINTDECK_SECRET`; potem `npm run dev`.

Co Supabase Auth zachowuje z ID tokenu suity, sprawdza `npm run db:check-identity` (stos uruchomiony z
`SUPABASE_AUTH_EXTERNAL_KEYCLOAK_URL=http://host.docker.internal:8180/realms/suite`; skrypt sam stawia na porcie 8180
jednorazowego wystawcę OIDC). Ten sam skrypt podpisuje poświadczenie organizacji kodem serwera i sprawdza, że baza je
przyjmuje, a cudze odrzuca. CI robi to w jobie `db`. Wynik i to, co z niego wynika dla organizacji:
`docs/plan-wielodostepnosc.md`, kroki 1 i 3.

## Organizacje

Sprintdeck dzieli pokoje między organizacje suity, tak jak pozostałe aplikacje: firma widzi tylko swoje pokoje
(`docs/plan-wielodostepnosc.md`). Logowanie i mechanika podpisu: sekcja wyżej.

- **Kto wchodzi do pokoju organizacji.** Tylko członek tej organizacji z rolą `sprintdeck:member` w niej, zalogowany
  przez suitę. Dla innych pokój nie istnieje: link pokazuje „This room doesn't exist, or it belongs to an organization
  you're not signed in to.”, a podgląd pokoju zwraca pustą odpowiedź. Rolę nadaje administrator organizacji w DI
  Identity (konsola administratora, strona **People** albo zaproszenie). Odebranie roli działa przy następnym
  logowaniu, a najpóźniej po 12 godzinach, bo tyle baza trzyma organizacje osoby.
- **Gdzie powstaje pokój.** W organizacji wybranej obok nazwy osoby (osoba w kilku organizacjach wybiera jedną) albo,
  dla pokoju z agendy DI Decision, w organizacji tej agendy. Pokój zostaje w swojej organizacji na zawsze.
- **Pokoje bez organizacji.** Lokalnie i w testach działają jak dawniej: bez konta, z linkiem. Na serwerze suity są
  wyłączone od kroku 6 planu: `SPRINTDECK_ANONYMOUS_ROOMS=0` chowa formularz i proponuje logowanie przez suitę, a
  `private.config.anonymous_rooms = false` sprawia, że baza ich nie zakłada. Dawne pokoje bez organizacji działają
  dalej dla tych, którzy mają link; `private.assign_suite_rooms('<alias>')` przypisuje organizacji te z nich, które
  założyła osoba zalogowana przez suitę (dbqm45/di-deploy `README.md`, „Sprintdeck”).
- **Nowa firma w pilocie.** Organizacja i jej osoby powstają w DI Identity; w Sprintdecku nic się nie ustawia. Osobom,
  które mają z niego korzystać, administrator nadaje rolę `sprintdeck:member` w tej organizacji.
- **Czego jeszcze nie ma.** Gości spoza organizacji (decyzja 2 planu, na później) i usuwania pokoi organizacji, która
  odchodzi (etap 2 planu pilotu).
- **Jak to jest sprawdzane.** Funkcje bazy i RLS: testy pgTAP (`npm run db:test`); strona: e2e
  `e2e/organizations.spec.ts`; przez API, osobami z różnych organizacji: scenariusze qa
  `qa/scenarios/organizations.feature`.

## Wdrożenie

Sprintdeck działa na serwerze suity obok pozostałych aplikacji (`dbqm45/di-deploy`, usługa `sprintdeck` za Caddy),
z bazą w projekcie Supabase Cloud.

- **Baza:** `npx supabase login`, `npx supabase link --project-ref <ref>`, potem `npx supabase db push --remote`
  (bez `--remote` CLI celuje w lokalny Supabase w Dockerze). W panelu projektu: Authentication → Sign In / Providers
  → logowanie anonimowe i dostawca Keycloak (Client ID `sprintdeck`, sekret klienta z suity, Realm URL
  `https://<domena DI Identity>/realms/suite`, „Allow users without an email”); URL Configuration → Site URL = adres
  Sprintdecka; Realtime → Settings → bez publicznego dostępu (pokój używa tylko kanałów prywatnych).
- **Organizacje** (`docs/plan-wielodostepnosc.md`): `db push` nie wgrywa `supabase/seed.sql` (lokalny sekret).
  Projekt dostaje własny sekret w Vault (`sprintdeck_org_secret`, ta sama wartość co `SPRINTDECK_ORG_SECRET` serwera),
  a stare pokoje osób z suity przenosi do organizacji jednorazowo `select private.assign_suite_rooms('<alias>');`
  w SQL Editor. `update private.config set anonymous_rooms = false;` wyłącza nowe pokoje bez organizacji.
- **Obraz:** po każdym merge'u do `main` job `image` (`.github/workflows/ci.yml`), gdy przeszły check, db, e2e i qa,
  buduje `Dockerfile` i publikuje
  `ghcr.io/dbqm45/sprintdeck:sha-<commit>` (i `:latest`). Next.js wpisuje `NEXT_PUBLIC_*` w kod przy budowaniu,
  więc obraz jest budowany dla jednego projektu Supabase, ze zmiennych Actions repozytorium
  `NEXT_PUBLIC_SUPABASE_URL` i `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (obie publiczne, trafiają do przeglądarki),
  opcjonalnie `NEXT_PUBLIC_TURNSTILE_SITE_KEY` i `NEXT_PUBLIC_PDI_URL`. Logowanie przez suitę jest w obrazie włączone.
  Pull request buduje i sprawdza obraz tak samo, ale go nie publikuje.
- **Serwer:** di-deploy przypina `SPRINTDECK_TAG=sha-<commit>` i daje kontenerowi resztę ustawień, czytanych przy
  starcie: `SUITE_ISSUER`, `SUITE_CLIENT_SECRET`, `SUITE_ORGANIZATION`, `SPRINTDECK_ORG_SECRET` (bez niego logowanie
  przez suitę kończy się błędem), `SPRINTDECK_ANONYMOUS_ROOMS`, `SPRINTDECK_PUBLIC_URL`, `PDI_SPRINTDECK_SECRET` (README
  di-deploy, „Sprintdeck”). Migracja organizacji musi być w projekcie Supabase przed tym obrazem. `/api/health`
  odpowiada `{"ok":true}`.

Lokalnie obraz: `docker build --build-arg NEXT_PUBLIC_SUPABASE_URL=… --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… .`
Tryb `standalone` Next.js włącza tylko `Dockerfile` (`SPRINTDECK_STANDALONE=1`), więc `next start` lokalnie i w testach
E2E działa jak dotąd.

## Struktura

- `src/lib/consensus` — Consensus Engine: statystyki, klasyfikacja rozbieżności, dobór pytań (czysty TS, bez zależności).
- `src/lib/deck.ts` — definicja talii.
- `src/app/globals.css` — wygląd suity jako motyw Tailwind: kolory i skala tekstu tylko z tokenów, domyślna paleta Tailwind wyłączona, Inter, tylko tryb jasny (sekcja „Wygląd suity”).
- `src/design/` — przypięta kopia `design/` z dbqm45/di-contract; nie edytuj jej tutaj.
- `src/components/ui` — komponenty bazowe: Button, Panel, Frame/FrameCard (`dis-frame`/`dis-card`), Chip/Tag, StatusPill i ikony suity (`suite-icons.tsx`), Tabs, TextField, SegmentedControl, PokerCard, Wordmark.
- `src/components/layout` — powłoka suity (`AppShell`: menu i górny pasek pokoju i Simulatora) i strona wokół logowania (`SoloCard`).
- `src/features/consensus` — widoki wyniku Consensus Engine: wykres rozkładu głosów, statystyki, pytania, plakietka stanu.
- `src/messages/en.ts` — wszystkie teksty interfejsu (EN).
- `src/features/simulator` + `src/app/simulator` — symulator silnika do rozmów walidacyjnych.
- `src/features/suite` + `src/lib/suite` — logowanie przez suitę: trasy `/auth/suite/*`, konto w pasku strony głównej,
  przełącznik aplikacji suity (`/api/suite/apps`).
- `src/features/room` + `src/app/r/[slug]` — pokój: dołączenie, głosowanie, odkrycie z analizą silnika, zatwierdzenie, podsumowanie z eksportem. Formularz tworzenia pokoju jest na stronie głównej.
- `supabase/migrations` — backend pokoi: tabele, RLS (tylko odczyt dla członków pokoju), funkcje RPC dla wszystkich zapisów, zdarzenia realtime na kanale `room:<id>`, retencja 90 dni (`pg_cron`).
- `supabase/tests` — testy pgTAP.
- `qa/` — scenariusze qa dla DI Quality (sekcja „Scenariusze qa i DI Quality”).
- `src/lib/supabase` — klient przeglądarki (sesja anonimowa), wygenerowane typy bazy i typy odpowiedzi RPC.
- `Dockerfile`, job `image` w `.github/workflows/ci.yml`, `src/app/api/health` — obraz dla serwera suity (sekcja „Wdrożenie”).

## Wygląd suity

Sprintdeck ma wygląd suity (krok K1 planu `docs/plan-redesign-suity.md` w dbqm45/pdi). `src/design/`
to kopia `design/` z dbqm45/di-contract z commita w `scripts/design-pin.json`: tokeny, wspólne klasy `dis-*`, czcionka
Inter, znaki aplikacji suity (do przełącznika), ikony pięciu stanów, ikona menu i siatki. Kopii nie edytuje się ręcznie:

- `node scripts/sync-design.mjs sync` kopiuje pliki z przypiętego commita (aktualizacja: zmień `commit`, uruchom
  `sync`, testy, PR);
- `node scripts/sync-design.mjs check` porównuje kopię bajt po bajcie (robi to CI).

`src/app/globals.css` importuje `tokens.css` i `components.css` i nazywa w `@theme` tylko tokeny: kolory (`bg-card`,
`text-muted`, `border-line`, `text-problem` …) i skalę tekstu (`text-display`, `text-page-title`, `text-body`,
`text-meta` …). Koloru nie wpisuje się wprost, trybu ciemnego nie ma. Pomarańcz jest tylko w znaku: główny przycisk
jest czarny (`bg-ink text-card`), a zaznaczenie i ustalenia Consensus Engine fioletowe (`violet-soft`/`violet-ink`).
Pilnuje tego `src/lib/look.test.ts`, który odrzuca też rozmiary tekstu spoza tokenów (`text-[15px]`, `text-xl`).

Ekrany według kanwy suity (krok K2, decyzja SD1):

- **Powłoka** (`AppShell`, `dis-shell`): pokój i Simulator mają menu tylko z miejscami, które istnieją („New room”,
  bieżący pokój, „Simulator”), i górny pasek ze ścieżką. Na telefonie menu składa się bez skryptu. Strona główna
  zostaje w swoim układzie, na tokenach.
- **Pokój** (`/r/[slug]`, plansza „SprintDeck: pokój estymacji”): nagłówek z tytułem pokoju, stanem „Live”/„Closed”
  i jedną linią (osoby, prowadzący, talia); w lewej kolumnie ramki pozycji, „Votes” (karty odwrócone na fioletowo,
  awatary suity) i wyniku, pod nimi karty do głosowania i jedyny czarny przycisk; w prawej „Queue” (agenda z oceną
  przy każdej pozycji), „Session” (punkty z `summarize()`) i zespół. Elementów kanwy bez danych w Sprintdecku
  (klucz i import z Jiry, kryteria akceptacji, pojemność sprintu, czas sesji) nie ma.
- **Stany** są `StatusPill` suity (`dis-pill` z ikoną i słowem): werdykt Consensus Engine `ok`/`waiting`/`problem`/
  `neutral` (`CONSENSUS_PILL`), głosowanie `progress`, stan pokoju `ok`/`neutral`. Kształty ikon porównuje z
  `src/design/icons/` test `src/components/ui/suite-icons.test.ts`.
- **Strony wokół logowania** (`/auth/suite/done`, `/from-pdi`) mają wygląd „Soft: logowanie” (decyzja W12): znak,
  tytuł, jedna biała karta ze stanem i jednym czarnym przyciskiem.
- **Dostępność:** `e2e/accessibility.spec.ts` przechodzi stronę główną, Simulator, obie strony logowania i każdy stan
  pokoju (dołączenie, przed głosowaniem, głosowanie, wynik, wszystko ocenione, podsumowanie) na desktopie i telefonie:
  axe-core (WCAG 2.0/2.1 A i AA) nie przepuszcza problemu `serious` ani `critical`, a strona nie może się przewijać w
  poziomie, mieć błędu skryptu ani niczego zablokowanego przez CSP. Zrzuty każdego stanu są w raporcie Playwright,
  który CI zapisuje po każdym przebiegu.

## Przed publicznym linkiem: ochrona przed nadużyciami

Limity działają zawsze (w bazie, `supabase/migrations/*_limits.sql`):

- 120 zapisów na minutę na użytkownika (głosy, zadania, rundy, role, dołączenia) — człowiek do tego nie dochodzi, skrypt zalewający pokój tak;
- 10 nowych pokoi i 30 dołączeń na godzinę na użytkownika, maks. 50 osób w pokoju, 200 zadań w pokoju;
- anonimowe logowania: limit Supabase Auth na adres IP (`auth.rate_limit.anonymous_users`).

**Cloudflare Turnstile** sprawdza, czy pierwsze anonimowe logowanie w przeglądarce robi człowiek
(potem sesja zostaje w przeglądarce). Lokalnie jest wyłączony. Na produkcji:

1. Cloudflare → Turnstile → dodaj widget dla domeny aplikacji (tryb *Managed*), zapisz *site key* i *secret key*.
2. Supabase (projekt) → Authentication → Bot and Abuse Protection → włącz CAPTCHA, dostawca Turnstile, wklej *secret key*.
3. GitHub, repozytorium → Settings → Secrets and variables → Actions → Variables → `NEXT_PUBLIC_TURNSTILE_SITE_KEY` =
   *site key*, potem nowy obraz (merge do `main`) i jego wdrożenie (patrz „Wdrożenie”).

Kolejność ma znaczenie: z włączoną CAPTCHĄ w Supabase, a bez klucza w aplikacji nikt nowy się nie zaloguje.
Testy E2E budują aplikację z testowym kluczem Cloudflare i podstawiają skrypt Turnstile, więc sprawdzają,
że token trafia do Supabase Auth — samą weryfikację u Cloudflare robi Supabase.

**Nagłówki bezpieczeństwa** (`src/lib/security-headers.ts`, podpięte w `next.config.ts`) idą z każdą odpowiedzią:
Content Security Policy (skrypty tylko z tej domeny i Cloudflare Turnstile, połączenia tylko do tej domeny i Supabase,
zakaz osadzania w ramkach), `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Permissions-Policy`, HSTS.
CSP jest statyczny, bez nonce: nonce wymagałby renderowania każdej strony na żądanie, co wyłącza Partial Prerendering
(`cacheComponents`). Dlatego skrypty i style mają `'unsafe-inline'`. Supabase w CSP bierze się z
`NEXT_PUBLIC_SUPABASE_URL` w czasie budowania — po zmianie projektu Supabase potrzebny jest nowy build.
