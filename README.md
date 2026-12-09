# Spotify on Vinyl

Spotify-Alben hören wie Vinyl: eine Seite, Stille, umdrehen.

Läuft unter https://herrpace-glitch.github.io/vinyl-spotify/

## Einrichtung

1. Auf https://developer.spotify.com/dashboard eine App anlegen (Web API).
   Redirect URI: `https://herrpace-glitch.github.io/vinyl-spotify/`
2. Die Client ID steht in `src/config.ts`.
3. Im Repo unter *Settings → Pages* als Quelle „GitHub Actions“ wählen.

## Entwicklung

    npm install
    npm test
    npm run build
