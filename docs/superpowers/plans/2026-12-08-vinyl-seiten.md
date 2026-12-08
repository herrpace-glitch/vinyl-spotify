# Vinyl-Seiten Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine statische Web-App, die Spotify-Alben in Vinyl-Seiten (laut Discogs, ersatzweise nach Spielzeit) aufteilt und per Spotify-Connect-Fernsteuerung Seite für Seite abspielt, mit „Umdrehen“ dazwischen.

**Architecture:** Vite + TypeScript ohne Framework, kein Server. Reine Logik (Seitenbildung, Zuordnung, Abspiel-Zustand) in eigenen Modulen mit Vitest-Tests; dünne API-Clients für Spotify und Discogs; schlanke DOM-UI. Deployment per GitHub Actions auf GitHub Pages.

**Tech Stack:** Vite 6, TypeScript 5, Vitest, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-08-vinyl-seiten-design.md`

## Global Constraints

- Kein Web Playback SDK. Wiedergabe nur über Web API `/me/player/*`.
- Spotify-Anmeldung: Authorization Code mit PKCE, mit Refresh-Token. Kein Implicit Grant.
- Redirect URI fest: `https://herrpace-glitch.github.io/vinyl-spotify/` (kommt aus `config.ts`, nie aus `window.location`).
- Scopes: `user-read-playback-state user-modify-playback-state`.
- Spotify-Entwicklermodus (Feb 2026): `GET /search` mit `limit` ≤ 10; keine Batch-Endpunkte (`GET /albums`, `GET /tracks`).
- Discogs-Token wird vom Nutzer eingegeben und nur in `localStorage` gespeichert, nie im Repo. Header `Authorization: Discogs token=…` und `User-Agent: VinylSeiten/1.0`.
- Polling des Abspielzustands alle 2500 ms, nur während eine Seite aktiv ist. Bei 429 `Retry-After` beachten.
- UI-Texte auf Deutsch.

## Review Focus

1. Spotify-Titel mit Zusätzen („Song - Remastered 2011“, „Song (feat. X)“, „Song - Live“) müssen dem Discogs-Titel „Song“ zugeordnet werden. → Test in Task 4.
2. Discogs-Positionen in vielen Formaten: „A1“, „A“, „B2a“, „AA1“, „1“, „CD1-1“, leere Zwischenüberschriften (`type_: "heading"`) und Index-Tracks mit `sub_tracks`. → Test in Task 3.
3. Alben mit mehr als 50 Titeln: Album-Tracks seitenweise laden. → Test in Task 2.
4. Zugang läuft während einer langen Hörsession ab: Ein 401 löst genau eine Erneuerung aus, dann wird die Anfrage wiederholt. → Test in Task 1.
5. Wenn ich mitten in der Seite in der Spotify-App pausiere oder einen Titel überspringe, darf das nicht als „Seite zu Ende“ gelten. Ein fremder Titel (Autoplay) dagegen schon. → Test in Task 5.

---

### Task 1: Gerüst, Spotify-Anmeldung und Mini-Test (Gate)

**Files:**
- Create: `package.json`, `vite.config.ts` (`base: '/vinyl-spotify/'`), `tsconfig.json`, `index.html`, `src/config.ts`, `src/spotify/auth.ts`, `src/spotify/http.ts`, `src/smoketest.ts`, `.github/workflows/pages.yml`, `README.md`
- Test: `tests/auth.test.ts`, `tests/http.test.ts`

**Interfaces:**
- Produces:
  - `config.ts`: `SPOTIFY_CLIENT_ID: string`, `REDIRECT_URI = 'https://herrpace-glitch.github.io/vinyl-spotify/'`
  - `auth.ts`: `startLogin(): Promise<void>`, `handleRedirect(url: URL): Promise<boolean>`, `getAccessToken(): Promise<string | null>` (erneuert automatisch 60 s vor Ablauf), `forceRefresh(): Promise<string | null>`, `logout(): void`. Speicher: `localStorage` Key `vs.spotify.tokens` = `{access, refresh, expiresAt}`.
  - `http.ts`: `spotifyFetch(path: string, init?: RequestInit): Promise<Response>`. Setzt Bearer, bei 401 einmal `forceRefresh()` und Wiederholung, bei 429 Warten gemäß `Retry-After` (Sekunden) und einmal wiederholen.

- [ ] **Step 1:** Tests schreiben: `codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')` ergibt `'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'` (RFC-7636-Beispiel). `getAccessToken` liefert gespeicherten Token, wenn `expiresAt` > jetzt+60 s. Sonst ruft es den Token-Endpunkt mit `grant_type=refresh_token` auf (fetch gemockt). `spotifyFetch` bei 401 → genau ein Refresh und eine Wiederholung; bei zweitem 401 wird die Antwort zurückgegeben.
- [ ] **Step 2:** `npx vitest run` → FAIL.
- [ ] **Step 3:** `auth.ts` und `http.ts` implementieren. PKCE-Helfer aus `vinyl-groove2/services/spotifyService.ts` übernehmen (generateRandomString, sha256, base64encode).
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** `src/smoketest.ts` plus Link in `index.html`: Anmelden-Knopf, Geräteliste (`GET /me/player/devices`), Knopf „Testtitel abspielen“ (`PUT /me/player/play?device_id=…` mit dem ersten Treffer von `GET /search?type=track&limit=1&q=Here Comes the Sun`, also keiner fest eingetragenen ID) und Anzeige jeder Fehlerantwort im Klartext.
- [ ] **Step 6:** Workflow `pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`, `actions/deploy-pages`). Commit, Push.
- [ ] **Step 7: GATE.** Der Nutzer legt die Spotify-App an (Redirect URI wie oben), trägt die Client-ID ein, aktiviert Pages und testet auf dem Handy. **Erst weiter, wenn der Testtitel auf einem gewählten Gerät läuft.**

### Task 2: Spotify-API-Client

**Files:** Create `src/spotify/api.ts`, `src/types.ts`; Test `tests/spotifyApi.test.ts`

**Interfaces:**
- Consumes: `spotifyFetch`
- Produces (`types.ts`): `SpotifyAlbum {id, name, artists: string[], imageUrl, totalTracks}`, `SpotifyTrack {uri, name, durationMs, discNumber, trackNumber}`, `Device {id, name, type, isActive}`, `PlaybackState {isPlaying, itemUri: string | null, progressMs, deviceId: string | null}`
- Produces (`api.ts`): `searchAlbums(q: string): Promise<SpotifyAlbum[]>` (limit 10), `getAlbumTracks(albumId: string): Promise<SpotifyTrack[]>` (folgt `next`, limit 50), `getDevices(): Promise<Device[]>`, `playUris(uris: string[], deviceId: string): Promise<void>`, `pause(): Promise<void>`, `setShuffle(on: boolean, deviceId: string)`, `setRepeat(mode: 'off', deviceId: string)`, `getPlaybackState(): Promise<PlaybackState | null>` (204 → null). Fehler: `SpotifyError {status, reason}`, `reason` ist z. B. `'NO_ACTIVE_DEVICE'`.

- [ ] **Step 1:** Tests mit gemocktem `spotifyFetch`: `getAlbumTracks` holt 2 Seiten (50 + 12) → 62 Titel in Reihenfolge. `getPlaybackState` bei 204 → `null`. `playUris` sendet Body `{"uris":[…]}` an `me/player/play?device_id=X`. Ein 404 mit `reason: NO_ACTIVE_DEVICE` wird als `SpotifyError` geworfen.
- [ ] **Step 2:** FAIL → **Step 3:** implementieren → **Step 4:** PASS → **Step 5:** Commit.

### Task 3: Discogs-Client und Positions-Parser

**Files:** Create `src/discogs/api.ts`, `src/discogs/positions.ts`; Test `tests/positions.test.ts`, `tests/discogsApi.test.ts`

**Interfaces:**
- Produces: `DiscogsTrack {position: string, title: string, durationSec: number | null}`, `parseSide(position: string): string | null` (gibt Seitenbuchstaben zurück, „AA“ → `'AA'`, sonst `null`), `flattenTracklist(raw: any[]): DiscogsTrack[]` (Überschriften raus, `sub_tracks` von Index-Tracks einziehen), `findVinylTracklist(artist: string, album: string, token: string): Promise<DiscogsTrack[] | null>`.
- Suchablauf: `GET /database/search?type=master&artist=…&release_title=…` → erster Treffer → `GET /masters/{id}`. Hat die Tracklist des Masters Seitenpositionen, wird sie genommen. Sonst: `GET /database/search?type=release&format=Vinyl&artist=…&release_title=…` → erster Treffer → `GET /releases/{id}`. Ohne Treffer oder ohne Seitenpositionen → `null`.

- [ ] **Step 0:** CORS prüfen. Ein Fetch aus dem Browser auf `https://api.discogs.com/database/search?q=test` mit Token muss Daten liefern. Falls nicht: anhalten und dem Nutzer melden (Spec: „Offen für den Bau“).
- [ ] **Step 1:** Tests: `parseSide('A1')='A'`, `'B2a'='B'`, `'A'='A'`, `'AA1'='AA'`, `'D12'='D'`, `'1'=null`, `'CD1-1'=null`, `''=null`. `flattenTracklist` entfernt `type_:'heading'` und ersetzt einen `type_:'index'`-Eintrag durch seine `sub_tracks`. Duration `'4:05'` → 245. `findVinylTracklist` mit gemocktem fetch: Master ohne Seiten → nimmt Vinyl-Release.
- [ ] **Step 2–5:** FAIL → implementieren → PASS → Commit.

### Task 4: Seiten bilden (reine Logik)

**Files:** Create `src/record/buildRecord.ts`, `src/record/match.ts`; Test `tests/buildRecord.test.ts`, `tests/match.test.ts`

**Interfaces:**
- Consumes: `SpotifyTrack`, `DiscogsTrack`, `parseSide`
- Produces: `Side {label: string, tracks: SpotifyTrack[], durationMs: number}`, `VinylRecord {sides: Side[], source: 'discogs' | 'duration', discogsSideCount: number | null}`, `normalizeTitle(s: string): string`, `matchTracks(spotify: SpotifyTrack[], discogs: DiscogsTrack[]): Map<string /*uri*/, string /*side*/> | null`, `splitByDuration(tracks: SpotifyTrack[]): Side[]`, `buildRecord(spotify: SpotifyTrack[], discogs: DiscogsTrack[] | null, mode: 'vinyl' | 'halves'): VinylRecord`.
- `normalizeTitle`: Kleinschreibung, Akzente entfernen, alles ab „ - “ entfernen, Klammerzusätze `(feat…)`, `(… remaster…)`, `(live…)` sowie `[…]` entfernen, Nicht-Alphanumerisches entfernen.
- `matchTracks`: zuerst Titelgleichheit nach `normalizeTitle`. Bleiben Titel offen und ist die Anzahl gleich, wird nach Reihenfolge zugeordnet. Spotify-Titel nach dem letzten zugeordneten, die Discogs nicht kennt, sind Bonus und kommen auf die letzte Seite. Bleibt ein Titel *vor* dem letzten zugeordneten unzugeordnet → `null`.
- `splitByDuration`: Trennstelle zwischen zwei Titeln mit minimaler |SummeLinks − Gesamt/2|. Bei einem einzigen Titel → eine Seite „A“. Labels „A“, „B“.

- [ ] **Step 1:** Tests:
  - `normalizeTitle('Here Comes the Sun - Remastered 2009') === normalizeTitle('Here Comes The Sun')`; ebenso `'Song (feat. X)'` und `'Song'`.
  - Abbey Road mit Positionen A1–A6, B1–B11 → `sides.map(s=>s.label)` = `['A','B']`, `source='discogs'`.
  - Doppel-LP A–D, `mode='vinyl'` → 4 Seiten; `mode='halves'` → 2 Seiten, `source='duration'`, `discogsSideCount=4`.
  - Durations [300,300,300,300] (s) → Seiten mit je 2 Titeln.
  - `discogs=null` → `source='duration'`.
  - Spotify hat einen zusätzlichen Bonus-Titel am Ende → landet auf der letzten Seite.
  - Ein mittlerer Titel ist nicht zuzuordnen (bei ungleicher Anzahl) → Fallback `source='duration'`.
- [ ] **Step 2–5:** FAIL → implementieren → PASS → Commit.

### Task 5: Seiten-Spieler (Zustandsautomat)

**Files:** Create `src/player/sidePlayer.ts`; Test `tests/sidePlayer.test.ts`

**Interfaces:**
- Consumes: `api.ts` (als injiziertes Objekt `PlayerApi = Pick<typeof api, 'playUris'|'pause'|'setShuffle'|'setRepeat'|'getPlaybackState'>`), `VinylRecord`
- Produces: `type PlayerStatus = 'idle' | 'playing' | 'paused' | 'sideEnded' | 'recordEnded' | 'error'`, `class SidePlayer { constructor(api: PlayerApi, opts?: {pollMs?: number, setTimer?, clearTimer?}); load(record: VinylRecord, deviceId: string): void; playSide(index: number): Promise<void>; flip(): Promise<void>; stop(): void; onChange(cb: (s: {status: PlayerStatus, sideIndex: number, currentUri: string | null, message?: string}) => void): () => void }`
- `flip()` ist die eine Umdreh-Aktion (später auch für ein Gerät): spielt `sideIndex+1`, nach der letzten Seite → `recordEnded`.
- `playSide`: `setShuffle(false)`, `setRepeat('off')`, `playUris(side.tracks uris)`, Polling starten.
- Poll-Regeln: `itemUri` nicht in der Seite → `pause()`, Status `sideEnded`. `itemUri` ist der letzte Titel der Seite, `!isPlaying`, `progressMs < 1500`, und zuvor wurde gespielt → `sideEnded`. `!isPlaying` sonst → `paused`. Bei `sideEnded` endet das Polling. Fehler → `error` mit Text.

- [ ] **Step 1:** Tests mit Fake-API und manuellem Timer:
  - Fremde URI im Zustand → `pause` aufgerufen, Status `sideEnded`.
  - Letzter Titel, gestoppt, progress 0 → `sideEnded`.
  - Mittlerer Titel, `isPlaying=false`, progress 90000 → `paused` (nicht `sideEnded`).
  - Sprung von Titel 1 auf Titel 3 der Seite → bleibt `playing`.
  - `flip()` auf letzter Seite → `recordEnded`; sonst `playUris` mit den URIs der nächsten Seite.
  - Die Reihenfolge `setShuffle` → `setRepeat` → `playUris` wird geprüft.
- [ ] **Step 2–5:** FAIL → implementieren → PASS → Commit.

### Task 6: Oberfläche

**Files:** Create `src/main.ts`, `src/ui/*.ts`, `src/style.css`; Modify `index.html` (Smoketest-Link bleibt unter „Diagnose“)

**Interfaces:** Consumes alles oben.

Ansichten:
1. **Einrichtung:** Spotify-Anmeldung; Feld für den Discogs-Token mit Link auf `https://www.discogs.com/settings/developers`; Hinweis „Autoplay in Spotify ausschalten“.
2. **Suche:** Eingabe → bis zu 10 Alben mit Cover.
3. **Platte:** Cover, Seiten als Liste mit Titeln und Dauer, Quelle („laut Discogs“ / „nach Spielzeit“). Bei `discogsSideCount > 2` ein Umschalter „4 Seiten / 2 Hälften“. Gerätewahl (aktives Gerät vorausgewählt; ohne Gerät: „Öffne Spotify auf einem Gerät“ + Neu-laden-Knopf). Großer Knopf „Seite A auflegen“.
4. **Spielt:** Seitenbuchstabe groß, aktueller Titel. Bei `sideEnded` großer Knopf „Umdrehen → Seite B“; bei `recordEnded` „Platte ist zu Ende“ + „Andere Platte“.

Optik: dunkel, ruhig, Cover im Mittelpunkt, große Tippflächen fürs Handy (≥ 48 px). Skill `frontend-design` beim Gestalten nutzen.

- [ ] **Step 1:** Implementieren. **Step 2:** `npm run build` ohne Fehler, `npx vitest run` grün. **Step 3:** Im Browser prüfen: Suche „Abbey Road“ → 2 Seiten laut Discogs; ohne Discogs-Token → nach Spielzeit. **Step 4:** Commit, Push.

### Task 7: Abnahme auf dem echten Gerät

- [ ] Nutzer spielt ein Album mit einer LP und eine Doppel-LP vom Handy aus auf einem Lautsprecher bzw. Rechner ab. Erwartet wird: Nach Seite A ist Stille und es kommt der Umdrehen-Knopf; Autoplay startet nicht. README mit Einrichtungsschritten (Spotify-App anlegen, Redirect URI, Discogs-Token) ergänzen. Commit.
