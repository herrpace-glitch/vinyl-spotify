# Spotify on Vinyl: Design

Written: December 8, 2026 (originally as “Vinyl-Seiten”). See “Changes since” at the end for where the app stands today.

## What it’s about

What I like most about listening to vinyl is flipping the record. This app brings that back to Spotify albums: an album is split into sides the way the vinyl release is. Only one side plays at a time, then there is silence until I deliberately “flip”.

The app is for me personally and runs on my Spotify Premium account.

## Goals

- Search for an album on Spotify and pick it.
- Get the side split of the vinyl release from Discogs (A1, A2 … B1 …).
- Support double LPs with sides A–D. Optionally split the album into two halves by length instead.
- If Discogs has nothing that fits, split the album into two sides by length (fallback).
- Exactly one side plays. Then playback stops, and a big “Flip” button starts the next side.
- Control it from the phone. The music comes from any Spotify device (phone, computer, speaker).

## Non-goals (for now)

- No App Store app and no use by many people. Spotify only allows 5 users for new developer apps anyway.
- No own music library, no playlists, no history.
- No physical device. It is planned as a possible extension, though (see below).

## What the app must not do

- Simply keep playing after a side ends, for example through Spotify’s Autoplay with similar songs. That would break the ritual.
- Put tracks on the wrong side without me noticing or being able to fix it.

## Constraints

- Spotify developer mode: Premium required, one app per developer, at most 5 users. That fits.
- Control through the Spotify Web API (Connect). Spotify has to be open on some device.
- Discogs offers a personal access token, free with a Discogs account.

## Approaches considered

| Approach | Pros | Cons |
|---|---|---|
| A) The browser plays itself (Web Playback SDK) | simplest | computer only, not in mobile browsers; the tab has to stay open |
| **B) The app is a remote for Spotify** | plays on any device; control from the phone | Spotify has to run somewhere |
| C) A native phone app | feels most “real” | far too much work for a personal project |

**Chosen: B.** It suits the vinyl feeling that the music comes from real speakers and the phone does the controlling.

## How it works

**Form:** a single web page without its own server. Spotify sign-in runs in the browser (OAuth with PKCE). The Discogs token is entered once and stays in my browser only.

**Flow:**
1. I search for an album, the app searches Spotify.
2. The app looks up the same record on Discogs, namely the vinyl release for artist and title. It reads the tracklist and its positions: A1, B2, C3 …
3. Discogs tracks are matched to Spotify tracks, first by title, otherwise by order if the counts match.
4. The result is a “record” with sides. The app shows the split and its source: “Discogs” or “by length”.
5. I pick a device and put on side A. The app sends Spotify only that side’s tracks, turns off shuffle and repeat, and starts playback.
6. The app watches what is playing. If a track that doesn’t belong to the side plays (for example through Autoplay), or the last track has ended, it pauses. Then it shows “Side A is over. Flip?”
7. “Flip” starts the next side. After the last side comes “That’s the record”.

**Split by length:** the break sits between two tracks, as close as possible to half the total length.

**More than two sides:** if Discogs has sides A–D, I can choose between “4 sides (like the record)” and “2 halves (by length)”.

**When matching fails:** if some Spotify tracks can’t be placed on a side, the app says so and falls back to splitting by length. Bonus tracks that only exist on Spotify go at the end of the last side.

## Lessons from earlier attempts

There were two earlier attempts from Google AI Studio, both from October 2025: `vinyl-groove2` and `Spotify2`. In both, sign-in and playback didn’t work. Likely reasons, visible in the code:

- The redirect address was `window.location.origin`. In the AI Studio preview it keeps changing, so it never matches the address registered in the Spotify dashboard.
- `Spotify2` uses the old sign-in method (`response_type=token`, “Implicit Grant”), which Spotify has switched off.
- Both let the browser play itself (Web Playback SDK), inside the AI Studio frame, where the required protected playback is often blocked.
- The access token isn’t refreshed and expires after an hour.
- In `Spotify2` the track IDs are hard-coded and apparently made up.

What this means for this build:
- A fixed redirect address on GitHub Pages, registered exactly like that in the dashboard.
- Sign-in with PKCE and automatic token refresh.
- No Web Playback SDK. Playback only through remote control (Connect).
- **The first build step is a small test:** sign in, list devices, start a track on a chosen device. Only when that works for me does the rest get built.
- The PKCE helpers and the Discogs requests are taken over from `vinyl-groove2`.

## Prepared for later: physical flipping

At some point I may want a self-built device where I flip a real record. That’s why “flip” is its own, clearly separated action in the app, not just a button. A future device could trigger this action. How exactly is still open: through a small server, a connection to the page, or directly with Spotify. Nothing is built for it now.

## Decisions made by Claude

- A single web page without a server, hosted on GitHub Pages in the repo `vinyl-spotify`. The fixed HTTPS address is needed so Spotify sign-in also works from the phone.
- The Discogs token and the Spotify sign-in stay stored in the browser only.
- Protection against Autoplay: the app watches playback and pauses by itself. There is also a tip to turn off Autoplay in Spotify.
- First Discogs choice: the vinyl release that belongs to the “master” entry. If that’s the wrong pressing, I can switch to splitting by length.
- Look: dark and calm, with the cover and the side display at the center. Details follow during the build.

## Open for the build

- Whether the Discogs API can be reached directly from the browser (CORS). Check before building. If not, a small relay is needed.
- How often the app checks what is playing (about every 2–3 seconds) without hitting Spotify’s rate limits.

## Changes since

- Name: **Spotify on Vinyl**. Interface in simple English. Light “paper” look instead of dark.
- Users can enter their own Spotify Client ID, so friends and forks work. The redirect address comes from the current page address.
- Start: if an album is playing in Spotify, the app opens on that side. Otherwise it shows the **crate**: 3 of the last 5 records played in the app plus 2 random picks from the saved albums.
- Tap the record to pause or play. Tap a side to put it on.
- Settings: speaker with “Play here” (moves playback), Discogs, Spotify app and “Use on another device”, each folded away.
- The Last.fm “Back then” feature was removed, because the Last.fm API needs a Pro subscription since December 2026.
