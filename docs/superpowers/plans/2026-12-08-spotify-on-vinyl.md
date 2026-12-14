# Spotify on Vinyl Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> Historical plan for the first version (December 8, 2026). The app has grown since; see the design doc’s “Changes since”.

**Goal:** A static web app that splits Spotify albums into vinyl sides (from Discogs, otherwise by length) and plays them side by side through Spotify Connect remote control, with “Flip” in between.

**Architecture:** Vite + TypeScript without a framework, no server. Pure logic (building sides, matching, playback state) in its own modules with Vitest tests; thin API clients for Spotify and Discogs; a lean DOM UI. Deployed to GitHub Pages with GitHub Actions.

**Tech Stack:** Vite 6, TypeScript 5, Vitest, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-08-spotify-on-vinyl-design.md`

## Global Constraints

- No Web Playback SDK. Playback only through the Web API `/me/player/*`.
- Spotify sign-in: Authorization Code with PKCE, with refresh token. No Implicit Grant.
- Fixed redirect URI: `https://herrpace-glitch.github.io/vinyl-spotify/` (from `config.ts`, never from `window.location`).
- Scopes: `user-read-playback-state user-modify-playback-state`.
- Spotify developer mode (Feb 2026): `GET /search` with `limit` ≤ 10; no batch endpoints (`GET /albums`, `GET /tracks`).
- The Discogs token is entered by the user and stored only in `localStorage`, never in the repo. Header `Authorization: Discogs token=…` and `User-Agent: VinylSeiten/1.0`.
- Poll the playback state every 2500 ms, only while a side is active. Respect `Retry-After` on 429.
- UI text in German (later changed to English).

## Review Focus

1. Spotify titles with suffixes (“Song - Remastered 2011”, “Song (feat. X)”, “Song - Live”) must match the Discogs title “Song”. → Test in Task 4.
2. Discogs positions in many formats: “A1”, “A”, “B2a”, “AA1”, “1”, “CD1-1”, empty headings (`type_: "heading"`) and index tracks with `sub_tracks`. → Test in Task 3.
3. Albums with more than 50 tracks: load album tracks page by page. → Test in Task 2.
4. Access expires during a long listening session: a 401 triggers exactly one refresh, then the request is retried. → Test in Task 1.
5. Pausing or skipping a track mid-side in the Spotify app must not count as “side over”. Another track (Autoplay) does. → Test in Task 5.

---

### Task 1: Scaffold, Spotify sign-in and small test (gate)

**Files:**
- Create: `package.json`, `vite.config.ts` (`base: '/vinyl-spotify/'`), `tsconfig.json`, `index.html`, `src/config.ts`, `src/spotify/auth.ts`, `src/spotify/http.ts`, `src/smoketest.ts`, `.github/workflows/pages.yml`, `README.md`
- Test: `tests/auth.test.ts`, `tests/http.test.ts`

**Interfaces:**
- Produces:
  - `config.ts`: `SPOTIFY_CLIENT_ID: string`, `REDIRECT_URI = 'https://herrpace-glitch.github.io/vinyl-spotify/'`
  - `auth.ts`: `startLogin(): Promise<void>`, `handleRedirect(url: URL): Promise<boolean>`, `getAccessToken(): Promise<string | null>` (refreshes automatically 60 s before expiry), `forceRefresh(): Promise<string | null>`, `logout(): void`. Storage: `localStorage` key `vs.spotify.tokens` = `{access, refresh, expiresAt}`.
  - `http.ts`: `spotifyFetch(path: string, init?: RequestInit): Promise<Response>`. Sets the bearer token; on 401 calls `forceRefresh()` once and retries; on 429 waits per `Retry-After` (seconds) and retries once.

- [ ] **Step 1:** Write tests: `codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')` gives `'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'` (RFC 7636 example). `getAccessToken` returns the stored token if `expiresAt` > now + 60 s. Otherwise it calls the token endpoint with `grant_type=refresh_token` (fetch mocked). `spotifyFetch` on 401 → exactly one refresh and one retry; on a second 401 the response is returned.
- [ ] **Step 2:** `npx vitest run` → FAIL.
- [ ] **Step 3:** Implement `auth.ts` and `http.ts`. Take the PKCE helpers from `vinyl-groove2/services/spotifyService.ts` (generateRandomString, sha256, base64encode).
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** `src/smoketest.ts` plus a link in `index.html`: sign-in button, device list (`GET /me/player/devices`), a “Play test track” button (`PUT /me/player/play?device_id=…` with the first result of `GET /search?type=track&limit=1&q=Here Comes the Sun`, so no hard-coded ID), and every error response shown in plain text.
- [ ] **Step 6:** Workflow `pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`, `actions/deploy-pages`). Commit, push.
- [ ] **Step 7: GATE.** The user creates the Spotify app (redirect URI as above), enters the Client ID, turns on Pages and tests on the phone. **Only continue once the test track plays on a chosen device.**

### Task 2: Spotify API client

**Files:** Create `src/spotify/api.ts`, `src/types.ts`; Test `tests/spotifyApi.test.ts`

**Interfaces:**
- Consumes: `spotifyFetch`
- Produces (`types.ts`): `SpotifyAlbum {id, name, artists: string[], imageUrl, totalTracks}`, `SpotifyTrack {uri, name, durationMs, discNumber, trackNumber}`, `Device {id, name, type, isActive}`, `PlaybackState {isPlaying, itemUri: string | null, progressMs, deviceId: string | null}`
- Produces (`api.ts`): `searchAlbums(q: string): Promise<SpotifyAlbum[]>` (limit 10), `getAlbumTracks(albumId: string): Promise<SpotifyTrack[]>` (follows `next`, limit 50), `getDevices(): Promise<Device[]>`, `playUris(uris: string[], deviceId: string): Promise<void>`, `pause(): Promise<void>`, `setShuffle(on: boolean, deviceId: string)`, `setRepeat(mode: 'off', deviceId: string)`, `getPlaybackState(): Promise<PlaybackState | null>` (204 → null). Errors: `SpotifyError {status, reason}`, where `reason` is e.g. `'NO_ACTIVE_DEVICE'`.

- [ ] **Step 1:** Tests with a mocked `spotifyFetch`: `getAlbumTracks` loads 2 pages (50 + 12) → 62 tracks in order. `getPlaybackState` on 204 → `null`. `playUris` sends the body `{"uris":[…]}` to `me/player/play?device_id=X`. A 404 with `reason: NO_ACTIVE_DEVICE` is thrown as `SpotifyError`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit.

### Task 3: Discogs client and position parser

**Files:** Create `src/discogs/api.ts`, `src/discogs/positions.ts`; Test `tests/positions.test.ts`, `tests/discogsApi.test.ts`

**Interfaces:**
- Produces: `DiscogsTrack {position: string, title: string, durationSec: number | null}`, `parseSide(position: string): string | null` (returns the side letter, “AA” → `'AA'`, otherwise `null`), `flattenTracklist(raw: any[]): DiscogsTrack[]` (drop headings, pull in `sub_tracks` of index tracks), `findVinylTracklist(artist: string, album: string, token: string): Promise<DiscogsTrack[] | null>`.
- Search flow: `GET /database/search?type=master&artist=…&release_title=…` → first result → `GET /masters/{id}`. If the master’s tracklist has side positions, use it. Otherwise: `GET /database/search?type=release&format=Vinyl&artist=…&release_title=…` → first result → `GET /releases/{id}`. No result or no side positions → `null`.

- [ ] **Step 0:** Check CORS. A fetch from the browser to `https://api.discogs.com/database/search?q=test` with a token must return data. If not: stop and tell the user (spec: “Open for the build”).
- [ ] **Step 1:** Tests: `parseSide('A1')='A'`, `'B2a'='B'`, `'A'='A'`, `'AA1'='AA'`, `'D12'='D'`, `'1'=null`, `'CD1-1'=null`, `''=null`. `flattenTracklist` drops `type_:'heading'` and replaces a `type_:'index'` entry with its `sub_tracks`. Duration `'4:05'` → 245. `findVinylTracklist` with mocked fetch: master without sides → takes the vinyl release.
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 4: Building sides (pure logic)

**Files:** Create `src/record/buildRecord.ts`, `src/record/match.ts`; Test `tests/buildRecord.test.ts`, `tests/match.test.ts`

**Interfaces:**
- Consumes: `SpotifyTrack`, `DiscogsTrack`, `parseSide`
- Produces: `Side {label: string, tracks: SpotifyTrack[], durationMs: number}`, `VinylRecord {sides: Side[], source: 'discogs' | 'duration', discogsSideCount: number | null}`, `normalizeTitle(s: string): string`, `matchTracks(spotify: SpotifyTrack[], discogs: DiscogsTrack[]): Map<string /*uri*/, string /*side*/> | null`, `splitByDuration(tracks: SpotifyTrack[]): Side[]`, `buildRecord(spotify: SpotifyTrack[], discogs: DiscogsTrack[] | null, mode: 'vinyl' | 'halves'): VinylRecord`.
- `normalizeTitle`: lowercase, strip accents, drop everything from “ - ” on, drop bracketed suffixes `(feat…)`, `(… remaster…)`, `(live…)` and `[…]`, drop non-alphanumerics.
- `matchTracks`: first exact title match after `normalizeTitle`. If tracks remain open and the counts match, assign by order. Spotify tracks after the last matched one that Discogs doesn’t know are bonus tracks and go on the last side. If a track *before* the last matched one stays unmatched → `null`.
- `splitByDuration`: break between two tracks with minimal |sumLeft − total/2|. A single track → one side “A”. Labels “A”, “B”.

- [ ] **Step 1:** Tests:
  - `normalizeTitle('Here Comes the Sun - Remastered 2009') === normalizeTitle('Here Comes The Sun')`; likewise `'Song (feat. X)'` and `'Song'`.
  - Abbey Road with positions A1–A6, B1–B11 → `sides.map(s=>s.label)` = `['A','B']`, `source='discogs'`.
  - Double LP A–D, `mode='vinyl'` → 4 sides; `mode='halves'` → 2 sides, `source='duration'`, `discogsSideCount=4`.
  - Durations [300,300,300,300] (s) → sides with 2 tracks each.
  - `discogs=null` → `source='duration'`.
  - Spotify has an extra bonus track at the end → it lands on the last side.
  - A middle track can’t be matched (counts differ) → fallback `source='duration'`.
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 5: Side player (state machine)

**Files:** Create `src/player/sidePlayer.ts`; Test `tests/sidePlayer.test.ts`

**Interfaces:**
- Consumes: `api.ts` (as an injected object `PlayerApi = Pick<typeof api, 'playUris'|'pause'|'setShuffle'|'setRepeat'|'getPlaybackState'>`), `VinylRecord`
- Produces: `type PlayerStatus = 'idle' | 'playing' | 'paused' | 'sideEnded' | 'recordEnded' | 'error'`, `class SidePlayer { constructor(api: PlayerApi, opts?: {pollMs?: number, setTimer?, clearTimer?}); load(record: VinylRecord, deviceId: string): void; playSide(index: number): Promise<void>; flip(): Promise<void>; stop(): void; onChange(cb: (s: {status: PlayerStatus, sideIndex: number, currentUri: string | null, message?: string}) => void): () => void }`
- `flip()` is the single flip action (later also for a device): plays `sideIndex+1`; after the last side → `recordEnded`.
- `playSide`: `setShuffle(false)`, `setRepeat('off')`, `playUris(side track uris)`, start polling.
- Poll rules: `itemUri` not on the side → `pause()`, status `sideEnded`. `itemUri` is the side’s last track, `!isPlaying`, `progressMs < 1500`, and it was playing before → `sideEnded`. `!isPlaying` otherwise → `paused`. Polling ends on `sideEnded`. Errors → `error` with a message.

- [ ] **Step 1:** Tests with a fake API and a manual timer:
  - Other URI in the state → `pause` called, status `sideEnded`.
  - Last track, stopped, progress 0 → `sideEnded`.
  - Middle track, `isPlaying=false`, progress 90000 → `paused` (not `sideEnded`).
  - Jump from track 1 to track 3 of the side → stays `playing`.
  - `flip()` on the last side → `recordEnded`; otherwise `playUris` with the next side’s URIs.
  - The order `setShuffle` → `setRepeat` → `playUris` is checked.
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 6: Interface

**Files:** Create `src/main.ts`, `src/ui/*.ts`, `src/style.css`; Modify `index.html` (the smoke test link stays under “Diagnostics”)

**Interfaces:** Consumes everything above.

Views:
1. **Setup:** Spotify sign-in; a field for the Discogs token linking to `https://www.discogs.com/settings/developers`; a tip to turn off Autoplay in Spotify.
2. **Search:** input → up to 10 albums with covers.
3. **Record:** cover, sides as a list with tracks and lengths, source (“from Discogs” / “by length”). If `discogsSideCount > 2`, a toggle “4 sides / 2 halves”. Device picker (active device preselected; without a device: “Open Spotify on a device” + reload button). A big “Put on side A” button.
4. **Playing:** big side letter, current track. On `sideEnded` a big “Flip to side B” button; on `recordEnded` “That’s the record” + “Another record”.

Look: dark, calm, cover at the center, big touch targets for the phone (≥ 48 px). Use the `frontend-design` skill for the design.

- [ ] **Step 1:** Implement. **Step 2:** `npm run build` without errors, `npx vitest run` green. **Step 3:** Check in the browser: search “Abbey Road” → 2 sides from Discogs; without a Discogs token → by length. **Step 4:** Commit, push.

### Task 7: Acceptance on the real device

- [ ] The user plays a single-LP album and a double LP from the phone on a speaker or computer. Expected: after side A there is silence and the flip button appears; Autoplay doesn’t start. Add setup steps to the README (create the Spotify app, redirect URI, Discogs token). Commit.
