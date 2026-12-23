# Sprintdeck dla wielu firm (wielodostępność): plan

Stan: 2026-12-22, plan przyjęty (decyzje 2 i 3 potwierdził właściciel 2026-12-22), kroki 1 i 2 zrobione. Źródło:
dbqm45/pdi `docs/plan-pilot-uzytkownikow.md`, decyzja 5 (wielodostępność w każdej aplikacji, jedna instalacja,
organizacja z tokenu, test izolacji w CI) i etap 1, punkt 1 (Sprintdeck jako pierwsza aplikacja).

## Po co

Kilka firm ma używać suity w jednej instalacji. Każda firma to organizacja w DI Identity; jej ludzie mają widzieć
i otwierać tylko pokoje swojej organizacji. Sprintdeck idzie pierwszy, bo ma najmniej danych (pokoje, zadania, rundy,
głosy, notatki) i jedną bazę z RLS.

## Co jest dziś (sprawdzone 2026-12-22 na `main`)

- **Pokoje są linkowe.** Kto zna adres `/r/<slug>` (12 znaków), dołącza (`join_room`), także z sesją anonimową
  (`signInAnonymously`, Turnstile przy pierwszym wejściu). Prowadzący ma link z sekretem (`host_secret_hash`). Tabela
  `rooms` nie ma organizacji; dostęp do danych pokoju daje członkostwo (`participants`, `private.is_room_member`), a RLS
  i kanały Realtime sprawdzają tylko je. Wszystkie zapisy idą przez funkcje `security definer`.
- **Logowanie przez suitę** (`/auth/suite/*`, `src/lib/suite/oidc.ts`) wpuszcza tylko członka jednej organizacji,
  `SUITE_ORGANIZATION`, z rolą `sprintdeck:member` w tej organizacji, i oddaje ID token do Supabase Auth
  (`grant_type=id_token`, dostawca `keycloak`). Menu suity (`/api/suite/apps`) pyta DI Identity o listę w tej samej
  jednej organizacji.
- **Pokój z agendy DI Decision** (`/from-pdi`, `/api/pdi-agenda`): link podpisany `PDI_SPRINTDECK_SECRET`, prowadzący
  musi być zalogowany przez suitę, ale uczestnicy dołączają zwykłym linkiem pokoju, także anonimowo. Tytuły spraw
  z rejestru decyzji organizacji są więc widoczne dla każdego, kto dostał link.
- Serwer Sprintdecka nie ma klucza `service_role` Supabase i ma go nie dostać (decyzja właściciela); wszystko, co
  wymaga zaufania, sprawdza baza w funkcjach `security definer` albo serwer podpisem.

## Decyzje

1. **Pokój należy do organizacji albo do nikogo.** Pokój założony przez osobę zalogowaną przez suitę dostaje
   organizację (alias) na stałe; pokój anonimowy ma `organization = null` i działa jak dziś.
2. **Do pokoju organizacji wchodzi tylko jej członek z rolą `sprintdeck:member`**, zalogowany przez suitę.
   Decyzja właściciela 2026-12-22; wariant na później: gość z linkiem tylko, gdy prowadzący pokoju na to
   pozwoli (przełącznik w pokoju), jako osobny krok później. Osoba spoza organizacji dostaje tę samą odpowiedź co przy
   pokoju, który nie istnieje (bez zdradzania, że pokój jest).
3. **Pokoje anonimowe na serwerze suity wyłączone** (decyzja właściciela 2026-12-22): ustawienie
   `SPRINTDECK_ANONYMOUS_ROOMS=0` chowa zakładanie pokoju bez logowania i każe się zalogować; lokalnie i w testach
   zostają. Symulator na stronie głównej zostaje (nie zapisuje danych).
4. **Organizacja tylko z poświadczenia podpisanego przez serwer Sprintdecka** (wynik kroku 1). Supabase Auth nie
   zapisuje claimu `organization` (ani w `identity_data`, ani w `user_metadata`, ani w `app_metadata`), a przy
   kolejnym logowaniu nie odświeża nawet `identity_data`. Pewne jest tylko to, że `provider_id` tożsamości `keycloak`
   to `sub` z ID tokenu. Dlatego:
   - serwer w `/auth/suite/callback`, zaraz po wymianie ID tokenu na sesję Supabase, buduje poświadczenie
     `{ sub, orgs: { <alias>: [role] }, iat, exp }` (`exp` = 2 minuty) z organizacji, w których osoba ma rolę klienta
     `sprintdeck`, i podpisuje je HMAC-SHA256 sekretem `SPRINTDECK_ORG_SECRET` (co najmniej 32 bajty);
   - serwer wywołuje tokenem tej osoby funkcję `public.set_suite_organizations(p_credential)`; funkcja
     (`security definer`) sprawdza podpis sekretem z Supabase Vault (ta sama wartość), czas i to, że `sub` to
     `provider_id` tożsamości `keycloak` osoby wywołującej, a potem zastępuje jej wiersze w
     `private.user_organizations(user_id, organization, roles, refreshed_at)`;
   - członkostwo jest ważne 12 godzin od `refreshed_at`; potem pokoje organizacji wymagają ponownego logowania przez
     suitę, więc odebrana rola przestaje działać najpóźniej po 12 godzinach;
   - nigdy z `user_metadata` (osoba może je zmienić) ani z parametru od przeglądarki bez podpisu;
   - `scripts/check-suite-identity.mjs` (`npm run db:check-identity`, w CI w jobie `db`) pilnuje założenia
     o `provider_id` i pokazuje, czy Supabase Auth zaczął zachowywać claim.
5. **Osoba w kilku organizacjach wybiera organizację** na stronie głównej (lista organizacji, w których ma rolę),
   zapamiętaną w przeglądarce (krok 3); pokój dostaje organizację z chwili założenia, a menu suity pokazuje aplikacje
   tej organizacji. `SUITE_ORGANIZATION` przestaje ograniczać logowanie; zostaje jako organizacja domyślna (pierwsza na
   liście) i jako organizacja istniejących pokoi przy migracji.

## Kroki

Każdy krok to osobny PR po sygnale właściciela.

1. **Sprawdzenie źródła organizacji** — zrobione 2026-12-22. Lokalny Supabase (Auth v2.198.0) i jednorazowy wystawca
   OIDC z prawdziwie podpisanym ID tokenem z claimem `organization` (osoby w realmie suity nie mają haseł, więc
   logowanie przez Keycloak nie daje się zautomatyzować). Claim nie jest zachowany, `identity_data` nie odświeża się
   przy kolejnym logowaniu, `provider_id` = `sub`. Wybrany zapas z decyzji 4. Skrypt sprawdzenia działa w CI.
2. **Baza** — zrobione 2026-12-22, migracja `20261222120000_organizations.sql`:
   - `rooms.organization` (alias jak w kontrakcie, `null` = pokój bez organizacji), indeks;
   - `public.set_suite_organizations(p_credential)` (decyzja 4) zapisuje `private.user_organizations`, sekret
     `sprintdeck_org_secret` w Vault (lokalnie z `supabase/seed.sql`; `db push` seeda nie wgrywa);
     `public.get_my_organizations()` daje organizacje osoby, które jeszcze obowiązują;
   - `private.user_roles(p_org)` (nie starsze niż 12 godzin) i `private.can_enter(room)`: pokój bez organizacji albo
     członek z rolą `member`;
   - `create_room(..., p_organization)`: organizacja tylko taka, w której osoba ma rolę `member`; bez organizacji tylko
     gdy `private.config.anonymous_rooms` (domyślnie tak; na serwerze suity wyłączane w kroku 6, decyzja 3);
   - `get_room_preview` i `join_room` sprawdzają `can_enter` same, a pozostałe funkcje przez `require_participant`:
     pokój organizacji poza `can_enter` = „nie ma takiego pokoju”; `is_room_member` także sprawdza `can_enter`, więc
     RLS i Realtime odcinają osobę, która straciła rolę albo której organizacje są starsze niż 12 godzin;
   - istniejące pokoje osób zalogowanych przez suitę przenosi do organizacji jednorazowo
     `private.assign_suite_rooms('<alias>')` (tylko właściciel, w SQL Editor); anonimowe zostają bez organizacji;
   - `supabase/tests/organizations.test.sql` (45 testów pgTAP): poświadczenia (zły klucz, przeterminowane, cudze,
     sesja anonimowa, zły alias lub rola) oraz izolacja (inna organizacja i osoba bez roli nie widzą podglądu, stanu ani
     odnośników zadań, nie dołączają, nie przejmują prowadzenia linkiem prowadzącego; osoba, która straciła rolę, nie
     czyta pokoju, jego kanału ani nie głosuje).
   Migracja jest zgodna wstecz: bez organizacji w wywołaniu pokoje działają jak dotąd.
3. **Serwer i strona** — zrobione 2026-12-22:
   - logowanie przez suitę wpuszcza członka dowolnej organizacji z rolą `sprintdeck:member` (`checkClaims()` w
     `src/lib/suite/oidc.ts`); `SUITE_ORGANIZATION` jest już tylko organizacją wybieraną na start;
   - zaraz po logowaniu serwer podpisuje organizacje osoby z jej rolami (`src/lib/suite/org-credential.ts`, ważne 2
     minuty) i przekazuje je bazie jej sesją (`set_suite_organizations`); bez `SPRINTDECK_ORG_SECRET` logowanie przez
     suitę, tak jak odmowa bazy, kończy się powodem „failed” (bez sesji);
   - wybór organizacji obok nazwy osoby, gdy ma ich kilka (`src/features/suite/use-organization.ts`, lista z
     `get_my_organizations`); zapamiętany w `localStorage` przeglądarki, nie w ciasteczku (decyzja 5): serwer go nie
     potrzebuje, bo pokój i tak sprawdza baza;
   - formularz pokoju zakłada go w wybranej organizacji (`p_organization`); `SPRINTDECK_ANONYMOUS_ROOMS=0`, czytane przy
     żądaniu, chowa formularz przed osobą bez organizacji i proponuje logowanie przez suitę (decyzja 3);
   - `/api/suite/apps?organization=<alias>` dla wybranej organizacji, osobna pamięć podręczna dla każdej;
   - komunikat „room not found” mówi też o pokoju organizacji, do której osoba nie jest zalogowana;
   - testy: jednostkowe (claim, poświadczenie, wybór, siatka per organizacja), e2e `e2e/organizations.spec.ts` (wybór,
     pokój w wybranej organizacji, siatka; odpowiedzi bazy podstawione) i `npm run db:check-identity` w CI, które
     podpisuje poświadczenie kodem serwera i sprawdza, że baza je przyjmuje, a cudze odrzuca. Odstępstwo od planu: e2e
     z dwiema organizacjami w lokalnym realmie nie powstało, bo osoby w realmie suity nie mają haseł (DI3); izolację
     między organizacjami sprawdzają `supabase/tests/organizations.test.sql` i to sprawdzenie.
4. **Pokój z agendy i wyniki**: podpisany link z DI Decision niesie organizację agendy; pokój powstaje w niej i tylko
   gdy prowadzący ma tam rolę; wyniki wracają tylko z pokoju tej organizacji. Do czasu wielodostępności w DI Decision
   (pdi, etap 1 punkt 5 planu pilotu) organizacją agendy jest `PDI_SUITE_ORGANIZATION`. Zmiana formatu linku idzie
   razem w pdi i Sprintdecku (wersja w podpisanym ładunku, stary format odrzucany po wdrożeniu obu).
   **Zrobione 2026-12-23:** link agendy `v: 2` z polem `org` (alias, podpisany z resztą); pokój powstaje w tej
   organizacji (`create_room` z `p_organization`), a prowadzący bez roli `member` dostaje odmowę z nazwą organizacji.
   Link `v: 1` przyjmowany przejściowo jako organizacja `SUITE_ORGANIZATION` serwera (bez niej: bez organizacji), więc
   oba produkty można wdrożyć w dowolnej kolejności; odrzucenie `v: 1` idzie z krokiem 6. Wyniki `v: 2` niosą `org`
   pokoju z `get_room_preview` (bez nowej migracji); pdi przyjmuje tylko wyniki swojej organizacji (dbqm45/pdi, ten sam
   krok).
5. **Scenariusze qa**: pokój organizacji i odmowa dla innej, w `qa/scenarios/`, z wynikami w DI Quality.
   **Zrobione 2026-12-23:** `qa/scenarios/organizations.feature`, 5 scenariuszy przez funkcje bazy na lokalnym stosie:
   - członek zakłada pokój swojej organizacji i go widzi;
   - członek innej organizacji nie widzi pokoju i nie dołącza (`room_not_found`);
   - osoba bez roli `member` nie dołącza;
   - założenie pokoju w cudzej organizacji kończy się `not_in_organization`.

   Osoby z prawdziwą tożsamością `keycloak` i pokój Acme przygotowuje przed scenariuszami
   `npm run qa:organizations`.
   Strony w przeglądarce nie są tu sprawdzane, bo logowanie przez suitę wymaga realmu; stronę sprawdza e2e
   (`e2e/organizations.spec.ts`). Wyniki idą do DI Quality razem z resztą scenariuszy joba `qa`.
6. **Wdrożenie**: migracja z kroku 2 trafia do projektu Supabase (`npx supabase db push --remote`) **[właściciel]**
   wcześniej, bo jest zgodna wstecz, i musi tam być przed serwerem z kroku 3; sekret `SPRINTDECK_ORG_SECRET` w Vault
   projektu i w `env/sprintdeck.env` na serwerze **[właściciel]**; `select private.assign_suite_rooms('<alias>')` i
   `update private.config set anonymous_rooms = false` w SQL Editor **[właściciel]**; obraz przez CI, `SPRINTDECK_TAG` i
   `SPRINTDECK_ANONYMOUS_ROOMS=0` w di-deploy osobnym PR-em, Deploy z akceptacją w środowisku `prod`, wpis w
   `suite.yaml`; w DI Identity Sprintdeck włączony dla organizacji firm z pilota.
   **Stan 2026-12-23:**
   - migracja i sekret są na serwerze od kroku 3 (dbqm45/di-deploy#88);
   - link agendy `v: 1` jest odrzucany, bo DI Decision na serwerze wysyła `v: 2` od kroku 4;
   - `SPRINTDECK_ANONYMOUS_ROOMS: "0"` stoi w `compose.yaml` di-deploy, nie w `env/sprintdeck.env`, więc serwer nie
     wymaga ręcznej zmiany;
   - dwa polecenia SQL właściciel uruchamia przed Deploy;
   - Sprintdeck dla organizacji firm z pilota włącza się w DI Identity, gdy takie organizacje powstaną.
7. **Dokumentacja**: README (sekcja o organizacjach), rozdział Sprintdecka w instrukcji użytkownika.
   **Zrobione 2026-12-23:** sekcja „Organizacje” w README; rozdział „Sprintdeck” w instrukcji użytkownika suity
   (dbqm45/pdi `docs/instrukcja-uzytkownika.md`) i rola `member` w jej tabeli ról. Strona startowa nie obiecuje już
   pokoju bez konta tam, gdzie pokój należy do organizacji.

## Czego nie robi

- Nie dodaje gości spoza organizacji (decyzja 2, wariant na później).
- Nie dzieli bazy na projekty Supabase per firma: jedna baza, izolacja w funkcjach i RLS.
- Nie zmienia wydań Sprintdecka (wersja, CHANGELOG): to etap 6 planu pilotu.
- Nie daje serwerowi klucza `service_role`.

## Otwarte

- Usunięcie organizacji (etap 2 planu pilotu): funkcja usuwająca pokoje organizacji, uruchamiana przez właściciela;
  przy kroku 2 albo osobno.
