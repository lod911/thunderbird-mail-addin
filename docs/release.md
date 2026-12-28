# Version veröffentlichen

`npm run release` prüft und packt auf dem eigenen Rechner; danach entsteht auf der Seite [Releases](https://github.com/lod911/thunderbird-mail-addin/releases) ein Release mit zwei Dateien: der `.xpi` und `updates.json`. Die `.xpi` liegen nur dort. Thunderbird im Alltagsprofil holt sich die neue Version danach automatisch.

## Ablauf

1. Version setzen (nur Zahlen, z. B. `0.1.0`; Thunderbird kennt keine Zusätze wie `-beta`):
   ```
   npm run set-version -- 0.1.0
   ```
   Dazu in `src/changelog.json` zuoberst einen Eintrag mit Version, Datum des Releases und Neuerungen schreiben. Er erscheint in den Einstellungen und wird zur Notiz des Release; ohne ihn schlägt `npm test` fehl.
2. Änderung committen und pushen.
3. Veröffentlichen, vom eigenen Rechner aus und ohne GitHub Actions:
   ```
   npm run release -- --dry-run   # alles ausser Tag und Release; Ergebnis in artifacts/
   npm run release
   ```
   `scripts/release.ts` klont den Stand in einen leeren Ordner, installiert frisch, lässt alle Prüfungen der CI laufen, packt die `.xpi`, setzt den Tag, legt das Release an und vergleicht die hochgeladene `.xpi` mit ihrer Prüfsumme. Es braucht die angemeldete GitHub CLI (`gh auth status`) und einmalig `npx playwright install firefox`. Bricht es nach dem Tag ab, lässt es sich nochmals ausführen.
4. Der Tag startet zusätzlich *Actions → Release*: dieselben Prüfungen auf einem frischen Rechner. Das Release gibt es dann schon, es bleibt unverändert. Läuft GitHub Actions nicht, zum Beispiel ohne Guthaben, ändert das am Release nichts. Wer nur den Tag setzt und pusht, bekommt das Release wie früher von GitHub Actions.

## Erste Installation im Alltagsprofil

1. Auf der Seite [Releases](https://github.com/lod911/thunderbird-mail-addin/releases) beim neuesten Release die `.xpi` herunterladen.
2. Thunderbird: ☰ → *Add-ons und Themes* → ⚙ → **Add-on aus Datei installieren …**
3. Unter ⚙ prüfen, dass **Add-ons automatisch aktualisieren** aktiv ist.

Ab dann aktualisiert sich das Add-in selbst. Sofort nachsehen: ⚙ → *Nach Updates suchen*.

## Wie das Update die Dateien findet

- **Update:** `update_url` im Manifest zeigt auf `…/releases/latest/download/updates.json`. GitHub leitet von dort auf die Datei des neuesten Release weiter. `updates.json` nennt die Adresse und die Prüfsumme der `.xpi`. Diese Adresse steckt fest in jeder installierten Version; sie zu ändern, bräuchte eine Übergangsversion.
- **Change-Log:** Die Lasche «Change-Log» liest die Notizen der Releases über `api.github.com`. Jede Zeile der Notiz, die mit `- ` beginnt, ist eine Neuerung. `scripts/release-notes.ts` schreibt die Notiz aus `src/changelog.json`. Wer eine Notiz von Hand ändert, behält diese Form.
- Ein Release, das als Entwurf oder Vorabversion markiert ist, zählt weder für das Update noch für den Change-Log.

## Gut zu wissen

- Verlangt eine Version **neue Rechte** (`permissions` im Manifest), installiert sie sich nicht still: Thunderbird hält das Update zurück, zeigt einen Punkt am Menü ☰ und wartet auf die Zustimmung (v1.0.0, geprüft mit `TB_RELEASE_CHECK=1 npx vitest run --project thunderbird release-update`).
- **v2.0.0** verlangt `compose.send`, `compose.save`, `addressBooks` und wegen der Experimente (`experiment_apis`) uneingeschränkten Zugriff. **v2.1.1**, **v2.2.1** und **v2.2.2** verlangen keine neuen Rechte (`v2.1.0` wurde nur geprüft, `v2.2.0` nur gebaut).
- Das Update lässt sich vor dem Tag lokal prüfen: `npm run pack-xpi`, dann `TB_UPDATE_LOCAL=1 npx vitest run --project thunderbird update-lokal` (lädt die Vorgängerversion, installiert danach die `.xpi` aus `artifacts/` und vergleicht die Rechte). Die Ausgangsversion steht dort als `FROM`.
- Versionen bis 2.2.1 erschienen im früheren Release-Repository und suchen ihre Updates nur dort. Version 2.2.2 ist die Übergangsversion, ab ihr gilt diese Anleitung.
- Zugang der CI: das `GITHUB_TOKEN` des Laufs mit `contents: write`, nur im Job, der das Release anlegt. Ein eigener Schlüssel ist nicht nötig.
