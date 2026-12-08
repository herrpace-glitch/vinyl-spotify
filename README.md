# Vinyl-Seiten

Spotify-Alben hören wie Vinyl: eine Seite, Stille, umdrehen.

Läuft unter https://herrpace-glitch.github.io/vinyl-seiten/

## Einrichtung

1. Auf https://developer.spotify.com/dashboard eine App anlegen (Web API).
   Redirect URI: `https://herrpace-glitch.github.io/vinyl-seiten/`
2. Die Client ID in `src/config.ts` eintragen.
3. Im Repo unter *Settings → Pages* als Quelle „GitHub Actions“ wählen.

## Entwicklung

    npm install
    npm test
    npm run build
