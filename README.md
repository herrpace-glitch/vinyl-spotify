# Spotify on Vinyl

Listen to Spotify albums like vinyl: one side, silence, flip.
Sides come from the vinyl release on Discogs (double LPs with sides A–D too). Without Discogs, the album is split by length.
Music plays through your normal Spotify app (phone, computer, speaker). This page is only the remote.

You need **Spotify Premium**.

## Use it

Open https://herrpace-glitch.github.io/vinyl-spotify/

- **Friends you added** (up to 4, see below) just sign in with Spotify.
- **Everyone else** sets up their own Spotify app in five minutes under Settings → Spotify app. The steps are on the page.
- **Discogs** (for the real sides): add a token under Settings → Discogs. Create one at https://www.discogs.com/settings/developers with “Generate new token”.
- **Speaker:** Settings → Speaker → pick one → **Play here**.
- **On iPhone, like an app:** in Safari, Share → “Add to Home Screen”. If sign-in doesn’t stick there, use Settings → Use on another device.
- **Tip:** turn off Autoplay in Spotify so it stays quiet after a side.
- **Wallpaper:** `…/vinyl-spotify/?wallpaper` only shows what plays: the spinning record on the left, the sides on the right. Use it as a desktop background with Plash (Mac) or Lively Wallpaper (Windows). It never controls playback. `?wallpaper=center` puts the record in the middle, side A on the left and side B on the right.

All keys stay in the user’s own browser only.

### What it does

- **Crate:** 3 of the last 5 records you played here, plus 2 random picks from your saved albums. Swipe to flip through.
- **Start:** if an album is playing in Spotify, the app opens on that side. Otherwise you see the crate.
- **Player:** tap the record to pause or play. Tap a side to put it on. At the end of a side the app stops and waits for you to flip.
- **Views:** while playing, swipe or use the arrow keys to page through three views: classic, record left with the sides on the right, and record in the middle with side A left and side B right. In the wide views the header fades out after a few seconds.

### Adding friends (owner)

Spotify developer apps are limited to 5 users (you count too).
In the [Spotify dashboard](https://developer.spotify.com/dashboard) → your app → *User Management*, add the name and email of their Spotify account.

## Host it yourself (fork)

1. Fork the repo.
2. In `src/config.ts`, set `HOSTED_URL` and `HOSTED_CLIENT_ID` to your own values, or leave both empty (`''`). Then every user enters their own Client ID.
3. In your fork, under *Settings → Pages*, choose “GitHub Actions” as the source.
4. Create your Spotify app with the redirect URI `https://<your-name>.github.io/<repo-name>/`.

The page uses relative paths, so it works under any repo name.

## Development

    npm install
    npm test
    npm run dev      # locally, add http://127.0.0.1:5173/ as redirect URI (not “localhost”)
    npm run build

Diagnostics page (sign-in, speakers, test track): add `?diagnose` to the address.
Device check for old tablets: `check.html`.

## Credits

Needle crackle: [“vinyl_record_needle_static_01”](https://freesound.org/s/140295/) by joedeshon, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Shortened to the needle drop and 30 seconds of crackle (`public/needle.mp3`).
