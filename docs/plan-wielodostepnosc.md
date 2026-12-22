# Sprintdeck dla wielu firm (wielodostępność): plan

Stan: 2026-12-22, plan przyjęty (decyzje 2 i 3 potwierdził właściciel 2026-12-22), krok 1 zrobiony. Źródło: dbqm45/pdi
`docs/plan-pilot-uzytkownikow.md`, decyzja 5 (wielodostępność w każdej aplikacji, jedna instalacja, organizacja z
tokenu, test izolacji w CI) i etap 1, punkt 1 (Sprintdeck jako pierwsza aplikacja).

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
   zapamiętaną w ciasteczku; pokój dostaje organizację z chwili założenia, a menu suity pokazuje aplikacje tej
   organizacji. `SUITE_ORGANIZATION` przestaje ograniczać logowanie; zostaje jako organizacja domyślna (pierwsza na
   liście) i jako organizacja istniejących pokoi przy migracji.

## Kroki

Każdy krok to osobny PR po sygnale właściciela.

1. **Sprawdzenie źródła organizacji** — zrobione 2026-12-22. Lokalny Supabase (Auth v2.198.0) i jednorazowy wystawca
   OIDC z prawdziwie podpisanym ID tokenem z claimem `organization` (osoby w realmie suity nie mają haseł, więc
   logowanie przez Keycloak nie daje się zautomatyzować). Claim nie jest zachowany, `identity_data` nie odświeża się
   przy kolejnym logowaniu, `provider_id` = `sub`. Wybrany zapas z decyzji 4. Skrypt sprawdzenia działa w CI.
2. **Baza** (nowa migracja, bez zmiany zastosowanych):
   - `rooms.organization text null` (alias jak w kontrakcie), indeks;
   - `public.set_suite_organizations(p_credential)` i `private.user_organizations` (decyzja 4), sekret w Vault
     (lokalnie zapisuje go `npm run db:env`);
   - `private.user_roles(p_org)`: role osoby w organizacji z `private.user_organizations`, nie starsze niż 12 godzin;
     `private.can_enter(room)`: pokój bez organizacji albo członek z rolą `member`;
   - `create_room(..., p_organization)`: organizacja tylko taka, w której osoba ma rolę; bez sesji suity tylko pokój
     anonimowy;
   - `get_room_preview`, `join_room`, `claim_host`, `get_room_state`, `get_item_refs`: pokój organizacji poza
     `can_enter` = „nie ma takiego pokoju”; `is_room_member` także sprawdza `can_enter`, więc RLS i Realtime odcinają
     osobę, która straciła rolę;
   - istniejące pokoje, których właściciel logował się przez suitę, dostają `SUITE_ORGANIZATION` (parametr migracji
     ustawiany przy `db push`); anonimowe zostają bez organizacji;
   - testy pgTAP izolacji: osoba z organizacji B nie widzi podglądu, stanu, zadań, głosów ani zdarzeń Realtime pokoju A,
     nie dołącza, nie głosuje, nie przejmuje prowadzenia; osoba bez roli tak samo; osoba z rolą wchodzi.
3. **Serwer i strona**:
   - logowanie przez suitę wpuszcza członka dowolnej organizacji z rolą `sprintdeck:member` (lista z claimu
     `organization`), poświadczenie organizacji po logowaniu (decyzja 4), wybór organizacji (decyzja 5);
   - `SPRINTDECK_ANONYMOUS_ROOMS` (decyzja 3);
   - `/api/suite/apps` dla wybranej organizacji;
   - testy jednostkowe i e2e: dwie organizacje w lokalnym realmie, osoba z A nie wchodzi linkiem do pokoju B.
4. **Pokój z agendy i wyniki**: podpisany link z DI Decision niesie organizację agendy; pokój powstaje w niej i tylko
   gdy prowadzący ma tam rolę; wyniki wracają tylko z pokoju tej organizacji. Do czasu wielodostępności w DI Decision
   (pdi, etap 1 punkt 5 planu pilotu) organizacją agendy jest `PDI_SUITE_ORGANIZATION`. Zmiana formatu linku idzie
   razem w pdi i Sprintdecku (wersja w podpisanym ładunku, stary format odrzucany po wdrożeniu obu).
5. **Scenariusze qa**: pokój organizacji i odmowa dla innej, w `qa/scenarios/`, z wynikami w DI Quality.
6. **Wdrożenie**: sekret `SPRINTDECK_ORG_SECRET` w Vault projektu Supabase i w `env/sprintdeck.env` na serwerze
   **[właściciel]**; `npx supabase db push --remote` z parametrem organizacji istniejących pokoi **[właściciel]**, obraz
   przez CI, `SPRINTDECK_TAG` i `SPRINTDECK_ANONYMOUS_ROOMS=0` w di-deploy osobnym PR-em, Deploy z akceptacją
   w środowisku `prod`, wpis w `suite.yaml`; w DI Identity Sprintdeck włączony dla organizacji firm z pilota.
7. **Dokumentacja**: README (sekcja o organizacjach), rozdział Sprintdecka w instrukcji użytkownika.

## Czego nie robi

- Nie dodaje gości spoza organizacji (decyzja 2, wariant na później).
- Nie dzieli bazy na projekty Supabase per firma: jedna baza, izolacja w funkcjach i RLS.
- Nie zmienia wydań Sprintdecka (wersja, CHANGELOG): to etap 6 planu pilotu.
- Nie daje serwerowi klucza `service_role`.

## Otwarte

- Usunięcie organizacji (etap 2 planu pilotu): funkcja usuwająca pokoje organizacji, uruchamiana przez właściciela;
  przy kroku 2 albo osobno.
