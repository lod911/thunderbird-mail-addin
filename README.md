# Linus-Mail mit Linus-Editor

Ein Add-in für Thunderbird: Mails sauber gestalten und Tabellen bauen wie in Excel, so dass sie bei allen Empfängern gut ankommen. Die Oberfläche ist deutsch.

Der Linus-Editor ist ein eigenes Fenster zum Schreiben, Antworten und Weiterleiten. Er ersetzt auf Wunsch das Verfassen-Fenster von Thunderbird und sendet selbst.

## Was es kann

- **Tabellen** mit Schnellaktionen für Zeilen, Spalten und Zellen
- **Hauptleiste** mit den häufigsten Funktionen, **Kontextleisten** für Tabelle, Bild und Code-Block
- **Befehlspalette**: jede Funktion per Tastatur suchen, deutsch oder englisch
- **HTML-Ansicht**, allein oder neben der normalen Ansicht
- **Kopfbereich** mit Absender, Empfängern, Betreff und Anhängen direkt im Editor
- **Im Text suchen** mit Ctrl+F, im eigenen Text und in der Original-Mail
- **Automatische Formatierung** beim Tippen: «1. » und «- » beginnen eine Liste, «->» wird zum Pfeil
- Zwei Arbeitsweisen: «Nur Editor» oder «Editor und Thunderbird-Fenster»

## Voraussetzungen

Thunderbird 153 oder neuer.

## Installieren

1. Auf der Seite [Releases](https://github.com/lod911/thunderbird-mail-addin/releases) beim neuesten Release die `.xpi` herunterladen.
2. In Thunderbird: ☰ → *Add-ons und Themes* → ⚙ → **Add-on aus Datei installieren …**
3. Unter ⚙ prüfen, dass **Add-ons automatisch aktualisieren** aktiv ist. Dann aktualisiert sich das Add-in selbst.

Das Add-in greift tief in Thunderbird ein (eigene Experimente, `experiment_apis`). Thunderbird verlangt dafür bei der Installation den uneingeschränkten Zugriff.

## Datenschutz

Das Add-in arbeitet lokal. Es gibt zwei Zugriffe ins Netz, beide auf GitHub und ohne Angaben zu dir oder deinen Mails:

- Thunderbird fragt für das automatische Update nach `updates.json` am neuesten Release.
- Die Lasche «Change-Log» in den Einstellungen liest beim Öffnen die Liste der Releases.

## Entwickeln

Node.js 24 oder neuer.

```
npm ci
npm run lint          # Biome und TypeScript
npm test              # Vitest in Node
npm run test:browser  # Vitest in Firefox
npm run test:tb       # Build, dann Tests im echten Thunderbird
npm run pack-xpi      # Build und .xpi unter artifacts/
```

- [Entwicklungsumgebung einrichten](docs/entwicklungsumgebung.md)
- [Version veröffentlichen](docs/release.md)

## Lizenz

Copyright (C) 2026 Li.O.

Freie Software unter der GNU General Public License, Version 3 oder später: siehe [LICENSE](LICENSE). Die Datei [NOTICE](NOTICE) enthält den Urhebervermerk, der in Kopien und abgeleiteten Werken erhalten bleiben muss, und nennt die eingebauten Bibliotheken.
