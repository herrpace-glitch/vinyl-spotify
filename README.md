# Spotify on Vinyl

Spotify-Alben hören wie Vinyl: eine Seite, Stille, umdrehen.
Die Seitenaufteilung kommt von Discogs (auch Doppel-LPs mit Seite A–D), ersatzweise wird nach Spielzeit geteilt.
Gespielt wird über deine normale Spotify-App (Handy, Rechner, Lautsprecher) – die Seite ist nur die Fernbedienung.

Du brauchst **Spotify Premium**.

## Benutzen

Öffne https://herrpace-glitch.github.io/vinyl-spotify/

- **Freigeschaltete Freunde** (bis zu 4, siehe unten) melden sich einfach mit Spotify an.
- **Alle anderen** legen unter „Eigene Spotify-App verwenden“ in fünf Minuten ihre eigene Spotify-App an. Die Anleitung steht auf der Seite.
- **Discogs-Schlüssel** (für die echte Seitenaufteilung): unter *Einstellungen* eintragen. Erstellen auf https://www.discogs.com/settings/developers → „Generate new token“.
- **Auf dem iPhone wie eine App:** In Safari auf Teilen → „Zum Home-Bildschirm“.
- **Tipp:** In Spotify „Autoplay“ ausschalten.

Alle Schlüssel bleiben nur im Browser des jeweiligen Nutzers gespeichert.

### Freunde freischalten (Betreiber)

Spotify-Entwickler-Apps sind auf 5 Nutzer begrenzt (du selbst zählst mit).
Im [Spotify-Dashboard](https://developer.spotify.com/dashboard) → deine App → *User Management* Name und E-Mail des Spotify-Kontos eintragen.

## Selbst hosten (Fork)

1. Repo forken.
2. In `src/config.ts` die Werte `HOSTED_URL` und `HOSTED_CLIENT_ID` auf deine eigenen setzen – oder beide leer lassen (`''`), dann gibt jeder Nutzer seine eigene Client ID ein.
3. Im Fork unter *Settings → Pages* als Quelle „GitHub Actions“ wählen.
4. Deine Spotify-App mit der Redirect URI `https://<dein-name>.github.io/<repo-name>/` anlegen.

Die Seite benutzt relative Pfade und läuft deshalb unter jedem Repo-Namen.

## Entwicklung

    npm install
    npm test
    npm run dev      # lokal: http://127.0.0.1:5173/ als Redirect URI eintragen (nicht „localhost“)
    npm run build

Diagnose-Seite (Anmeldung, Geräte, Testtitel): `?diagnose` an die Adresse hängen.
