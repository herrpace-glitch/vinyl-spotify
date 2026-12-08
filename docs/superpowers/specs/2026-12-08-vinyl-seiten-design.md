# Vinyl-Seiten für Spotify – Design

Stand: 8. Dezember 2026

## Worum es geht

Beim Hören von Vinyl gefällt mir vor allem das Umdrehen der Platte. Diese App holt das zu Spotify-Alben zurück: Ein Album wird so in Seiten aufgeteilt wie die Vinyl-Ausgabe. Es läuft immer nur eine Seite, danach ist Stille, bis ich bewusst „umdrehe“.

Die App ist für mich persönlich und läuft mit meinem Spotify-Premium-Konto.

## Ziele

- Ein Album bei Spotify suchen und auswählen.
- Die Seitenaufteilung der Vinyl-Ausgabe von Discogs holen (A1, A2 … B1 …).
- Doppel-LPs mit Seite A–D werden unterstützt. Wahlweise lässt sich das Album stattdessen in zwei Hälften nach Spielzeit teilen.
- Findet Discogs nichts Passendes, wird das Album nach Spielzeit in zwei Seiten geteilt (Ersatz).
- Es läuft immer genau eine Seite. Danach hält die Wiedergabe an, und ein großer „Umdrehen“-Knopf startet die nächste Seite.
- Bedienung vom Handy aus. Die Musik kommt aus einem beliebigen Spotify-Gerät (Handy, Rechner, Lautsprecher).

## Keine Ziele (vorerst)

- Kein App-Store-App und keine Nutzung durch viele Leute. Spotify erlaubt neuen Entwickler-Apps ohnehin nur 5 Nutzer.
- Keine eigene Musikbibliothek, keine Playlists, kein Verlauf.
- Kein physisches Gerät. Es ist aber als mögliche Erweiterung vorgesehen (siehe unten).

## Was die App nicht tun darf

- Nach dem Ende einer Seite einfach weiterspielen, etwa über Spotifys „Autoplay“ mit ähnlichen Titeln. Damit wäre das Ritual kaputt.
- Titel der falschen Seite zuordnen, ohne dass ich es merke oder korrigieren kann.

## Rahmenbedingungen

- Spotify-Entwicklermodus: Premium nötig, eine App pro Entwickler, höchstens 5 Nutzer. Das passt.
- Steuerung über die Spotify Web API (Connect). Auf irgendeinem Gerät muss Spotify offen sein.
- Für Discogs gibt es einen persönlichen Zugangsschlüssel, den man kostenlos über ein Discogs-Konto bekommt.

## Wege, die zur Wahl standen

| Weg | Vorteile | Nachteile |
|---|---|---|
| A) Der Browser spielt selbst (Web Playback SDK) | am einfachsten | nur am Rechner, nicht im Handy-Browser; der Tab muss offen bleiben |
| **B) Die App ist eine Fernbedienung für Spotify** | spielt auf jedem Gerät; Bedienung vom Handy | Spotify muss irgendwo laufen |
| C) Eigene Handy-App | wirkt am „echtesten“ | viel zu viel Aufwand für ein persönliches Projekt |

**Gewählt: B.** Zum Vinyl-Gefühl passt, dass die Musik aus den richtigen Lautsprechern kommt und das Handy die Bedienung übernimmt.

## Wie es funktioniert

**Form:** eine einzelne Webseite ohne eigenen Server. Die Anmeldung bei Spotify läuft direkt im Browser (OAuth mit PKCE). Der Discogs-Schlüssel wird einmal eingegeben und bleibt nur in meinem Browser gespeichert.

**Ablauf:**
1. Ich suche ein Album, die App sucht bei Spotify.
2. Die App sucht dieselbe Platte bei Discogs, und zwar die Vinyl-Ausgabe zu Künstler und Titel. Sie liest die Tracklist und deren Positionen: A1, B2, C3 …
3. Die Discogs-Titel werden den Spotify-Titeln zugeordnet, zuerst über den Titelnamen, ersatzweise über die Reihenfolge, wenn die Anzahl übereinstimmt.
4. Es entsteht eine „Platte“ mit Seiten. Die App zeigt mir die Aufteilung an, mit der Quelle: „Discogs“ oder „nach Spielzeit“.
5. Ich wähle ein Gerät und lege Seite A auf. Die App schickt Spotify nur die Titel dieser Seite, schaltet Zufallswiedergabe und Wiederholen aus und startet die Wiedergabe.
6. Die App beobachtet, was gerade spielt. Läuft ein Titel, der nicht zur Seite gehört (zum Beispiel durch Autoplay), oder ist der letzte Titel zu Ende, pausiert sie. Dann zeigt sie „Seite A ist zu Ende. Umdrehen?“
7. „Umdrehen“ startet die nächste Seite. Nach der letzten Seite kommt „Platte ist zu Ende“.

**Nach Spielzeit teilen:** Die Trennstelle liegt zwischen zwei Titeln, so nahe wie möglich an der Hälfte der Gesamtdauer.

**Mehr als zwei Seiten:** Hat Discogs Seite A–D, kann ich wählen zwischen „4 Seiten (wie die Platte)“ und „2 Hälften (nach Spielzeit)“.

**Wenn die Zuordnung nicht aufgeht:** Lassen sich einzelne Spotify-Titel keiner Seite zuordnen, zeigt die App das an und fällt auf die Teilung nach Spielzeit zurück. Bonustracks, die es nur bei Spotify gibt, kommen ans Ende der letzten Seite.

## Lehren aus den früheren Versuchen

Es gab zwei frühere Versuche aus Google AI Studio, beide vom Oktober 2025: `vinyl-groove2` und `Spotify2`. Bei beiden haben Anmeldung und Wiedergabe nicht funktioniert. Wahrscheinliche Gründe, die im Code zu sehen sind:

- Die Rücksprungadresse war `window.location.origin`. In der Vorschau von AI Studio ändert sie sich ständig und passt deshalb nie zu der Adresse, die im Spotify-Dashboard eingetragen ist.
- `Spotify2` nutzt die alte Anmeldeart (`response_type=token`, „Implicit Grant“). Die hat Spotify abgeschaltet.
- Beide lassen den Browser selbst abspielen (Web Playback SDK), und zwar innerhalb des AI-Studio-Rahmens. Dort ist die nötige Kopierschutz-Wiedergabe oft blockiert.
- Der Zugangsschlüssel wird nicht erneuert und läuft nach einer Stunde ab.
- In `Spotify2` sind die Titel-IDs fest eingetragen und offenbar erfunden.

Daraus folgt für diesen Bau:
- Eine feste Rücksprungadresse auf GitHub Pages, genau so im Dashboard eingetragen.
- Anmeldung mit PKCE und automatischer Erneuerung des Schlüssels.
- Kein Web Playback SDK. Abgespielt wird nur über die Fernsteuerung (Connect).
- **Der erste Bauschritt ist ein Mini-Test:** anmelden, Geräte auflisten, einen Titel auf einem gewählten Gerät starten. Erst wenn das bei mir läuft, wird der Rest gebaut.
- Übernommen aus `vinyl-groove2` werden die PKCE-Hilfsfunktionen und die Discogs-Abfragen.

## Vorbereitet für später: physisches Umdrehen

Irgendwann möchte ich vielleicht ein selbstgebautes Gerät haben, an dem ich eine echte Platte umdrehe. Deshalb ist „Umdrehen“ in der App eine eigene, klar abgegrenzte Aktion und nicht nur ein Knopf. Ein späteres Gerät könnte diese Aktion auslösen. Wie genau, ist noch offen: über einen kleinen Server, eine Verbindung zur Seite oder direkt mit Spotify. Für jetzt wird dafür nichts gebaut.

## Entscheidungen, die ich (Claude) getroffen habe

- Eine einzelne Webseite ohne Server, gehostet auf GitHub Pages in einem neuen Repo `vinyl-seiten` (Name vorgeschlagen). Die feste HTTPS-Adresse ist nötig, damit die Spotify-Anmeldung auch vom Handy aus funktioniert.
- Discogs-Schlüssel und Spotify-Anmeldung bleiben nur im Browser gespeichert.
- Schutz gegen Autoplay: Die App beobachtet die Wiedergabe und pausiert selbst. Zusätzlich gibt es den Hinweis, Autoplay in Spotify auszuschalten.
- Erste Discogs-Wahl: die Vinyl-Ausgabe, die zum „Master“-Eintrag gehört. Ist das die falsche Pressung, kann ich auf die Teilung nach Spielzeit umschalten.
- Optik: dunkel und ruhig, im Mittelpunkt Cover und Seitenanzeige. Details dazu folgen beim Bauen.

## Offen für den Bau

- Ob die Discogs-API direkt aus dem Browser erreichbar ist (CORS). Das muss vor dem Bau geprüft werden. Falls nicht, braucht es einen kleinen Weiterleitungsdienst.
- Wie oft die App nachschaut, was gerade spielt (etwa alle 2–3 Sekunden), ohne Spotifys Anfragegrenzen zu sprengen.
