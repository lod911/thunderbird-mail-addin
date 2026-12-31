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
- **Quick Actions**: eigene Knöpfe für die oberste Symbolleiste, die die markierten Mails als gelesen markieren und in einen festen Ordner desselben Kontos verschieben. Anlegen oder kopieren (auch in ein anderes Konto) in den Einstellungen, danach über «Anpassen…» in die Leiste setzen
- Zwei Arbeitsweisen: «Nur Editor» oder «Editor und Thunderbird-Fenster»

## Voraussetzungen

Thunderbird 153 oder neuer.

## Installieren

1. Auf der Seite [Releases](https://github.com/lod911/thunderbird-mail-addin/releases) beim neuesten Release die `.xpi` herunterladen.
2. In Thunderbird: ☰ → *Add-ons und Themes* → ⚙ → **Add-on aus Datei installieren …**
3. Unter ⚙ prüfen, dass **Add-ons automatisch aktualisieren** aktiv ist. Dann aktualisiert sich das Add-in selbst.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| Vollzugriff (Experiment-Code) | Thunderbirds Verfassen-Fenster verstecken und zeigen, solange der Linus-Editor offen ist; die Antwortknöpfe ins Lesefenster setzen und auf Wunsch die Originalknöpfe ausblenden; Quick Actions als Knöpfe in der obersten Leiste anbieten und nach einem Klick darauf oder der Wahl im Befehlsmenü eines Linus-Add-ins die markierten Mails als gelesen markieren und in den Zielordner verschieben; einen Anhang aus dem Editor im Standardprogramm öffnen, speichern und drucken. Die Schnittstelle für Add-ins kann das nicht. Thunderbird meldet deshalb «Vollzugriff auf Thunderbird und Ihren Computer». |
| `compose` | Neue Mails, Antworten und Weiterleitungen beginnen und Text, Empfänger, Betreff und Anhänge zwischen Editor und Thunderbird übertragen. |
| `compose.send` | Die Mail senden, wenn du im Editor auf «Senden» gehst. |
| `compose.save` | Die Mail als Entwurf speichern. |
| `messagesRead` | Absender, Empfänger, Datum und Betreff der Mail lesen, auf die du antwortest oder die du weiterleitest. |
| `accountsRead` | Deine Absender-Adressen kennen und zur Auswahl anbieten; für Quick Actions deine Konten und Ordner zeigen und den Zielordner finden. |
| `accountsIdentities` | Die Signatur eines Absenders speichern, wenn du sie im Editor bearbeitest. |
| `addressBooks` | Empfänger beim Tippen vorschlagen. |
| `menus` | Die Einträge «Linus-Editor» im Rechtsklick-Menü. |
| `storage` | Einstellungen und Sicherungen angefangener Mails im Profil ablegen. |
| `clipboardRead` (freiwillig) | Einfügen über einen Befehl des Editors statt über die Tastatur. Thunderbird fragt dich erst, wenn du den Befehl zum ersten Mal brauchst. |

## Verbindungen ins Internet

Das Add-in arbeitet lokal: keine Statistik, keine Werbung, kein eigener Server. Das sind alle Verbindungen, die es auslöst:

| Ziel | Wann | Was hinausgeht |
|---|---|---|
| Dein Mailserver | Wenn du sendest oder einen Entwurf speicherst. Den Versand erledigt Thunderbird mit deinem Konto. | Die Mail mit ihren Anhängen |
| `github.com` (Updates) | Thunderbird sucht regelmässig nach einer neuen Version und lädt sie herunter. Abschalten: *Add-ons und Themes* → Linus-Mail → *Automatische Updates* → *Aus*. | Nur der Abruf von `updates.json` und der `.xpi` |
| `api.github.com` (Change-Log) | Wenn du oder ein anderes Linus-Add-in in den Einstellungen «Über» von Linus-Mail öffnet. | Nur der Abruf der Liste der Versionen, ohne Cookies |
| Eine Webadresse, die du anklickst | Bei jedem Klick auf einen Link öffnet sie sich in deinem Browser. | Was dein Browser sendet |

GitHub sieht bei jedem Abruf wie jede Website deine IP-Adresse und die Kennung von Thunderbird. Angaben aus deinen Mails gehen nicht dorthin. Bilder aus dem Netz, die in einer Original-Mail stecken, lädt der Editor nicht.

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

### Einstellungen und Befehle anmelden

Der Dialog «Einstellungen» (Seitenleiste links, je Linus-Add-in eine einklappbare Gruppe) und die Gespräche mit den anderen Linus-Add-ins kommen aus dem gemeinsamen Baustein `src/linus-common`. Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet denselben Dialog in einem eigenen Tab (`src/settings`). Das ist ein Abbild; das Original liegt in [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin/tree/main/src/linus-common) und wird mit `npm run sync-common` geholt (Linus-Kalender als Nachbarordner). Das Abbild nie von Hand ändern: `scripts/sync-common.test.ts` meldet es.

- **Eine Einstellung** wird in `src/core/settings/describe.ts` angemeldet. Sie erscheint im Dialog des Editors und in den Dialogen der anderen Linus-Add-ins.
- **Was unter «Über» steht** (Change-Log, Pakete, Vermerk, Lizenz), trägt `src/platform/about.ts` zusammen: für den eigenen Dialog und, auf die Frage `{ type: 'about' }`, für die Dialoge der anderen Linus-Add-ins. Jede Gruppe im Dialog endet mit dem einen Eintrag «Über»; darin stehen die Laschen «Über», «Change-Log» und «3rd-Party Libraries».
- **Ein Befehl des Editors** wird in `src/core/commands/registry.ts` bzw. den Dateien unter `src/editor/commands` angemeldet. Das Befehlsmenü (Ctrl+Shift+P) zeigt auch die Befehle der anderen Linus-Add-ins. Ohne Suchwort steht es in Gruppen: zuerst «Zuletzt verwendet» (höchstens fünf, auch Befehle der anderen Linus-Add-ins), dann die Befehle zur Tabelle, solange der Cursor in einer steht, dann die übrigen des Editors, dann die anderen Add-ins nach ihrem Namen; in jeder Gruppe nach dem Alphabet. Beim Tippen steht der beste Treffer zuoberst und ist gewählt: Enter führt ihn aus. Bei leerem Suchfeld wählen die Pfeiltasten; ohne Wahl tut Enter nichts. Ein Klick führt direkt aus. Die Quick Actions stehen dort als «Quick Action: Name» und wirken auf die Mails, die im Hauptfenster markiert sind; geht eine gerade nicht, ist sie grau und nennt den Grund.
- **Ein Befehl für die anderen Linus-Add-ins** (geht ohne offenes Editor-Fenster) wird in `src/core/commands/shared.ts` angemeldet.

- [Entwicklungsumgebung einrichten](docs/entwicklungsumgebung.md)
- [Version veröffentlichen](docs/release.md)

## Lizenz

Copyright (C) 2026 Li.O.

Freie Software unter der GNU General Public License, Version 3 oder später: siehe [LICENSE](LICENSE). Die Datei [NOTICE](NOTICE) enthält den Urhebervermerk, der in Kopien und abgeleiteten Werken erhalten bleiben muss, und nennt die eingebauten Bibliotheken.
