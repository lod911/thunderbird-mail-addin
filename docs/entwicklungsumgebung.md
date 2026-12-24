# Entwicklungsumgebung einrichten

Mit dieser Anleitung richtest du ein eigenes **Entwicklungsprofil** in Thunderbird ein und startest es über ein **DEV-Symbol** – parallel zu deinem Alltags-Thunderbird. Das Add-in wird nur im Entwicklungsprofil getestet; dein Alltagsprofil bleibt unberührt.

| | Windows (Primärumgebung) | Ubuntu (Sekundärumgebung) |
|---|---|---|
| Thunderbird | 153 ESR | 162 (Snap) |
| Profilname | `mail-addin-dev` | `mail-addin-dev` |
| Add-in laden aus | `\\<server>\<freigabe>\thunderbird-mail-addin-dev\` | `dist/` im Projektordner |
| Hilfsdateien | `scripts/dev-shortcut/create-dev-shortcut.ps1`, `dev-icon.ico` | `scripts/dev-shortcut/thunderbird-mail-addin-dev.desktop`, `dev-icon.png` |

> **Datenschutz:** Im Entwicklungsprofil nur das Zweitkonto verwenden. Keine echten Mails, Adressen oder Personendaten in Code, Tests, Screenshots für Issues oder Commits übernehmen.

---

## 1. Entwicklungsprofil anlegen

Dein Alltags-Thunderbird darf dabei laufen.

### Windows
1. Drücke `Win+R`, gib ein und bestätige:
   ```
   "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -P -no-remote
   ```
   Liegt Thunderbird woanders, passe den Pfad an (Rechtsklick auf deine Thunderbird-Verknüpfung → *Eigenschaften* → *Ziel*).
2. Der **Profilmanager** öffnet sich. Klicke *Profil erstellen…* → *Weiter*.
3. Name: `mail-addin-dev` → *Fertigstellen*.
4. Klicke **Beenden** (nicht *Thunderbird starten*). Setze **kein** Häkchen bei «Ausgewähltes Profil beim Start ohne Nachfrage verwenden».
5. Kontrolle: Dein normales Thunderbird-Symbol startet weiterhin dein Alltagsprofil.

### Ubuntu (Snap)
1. Im Terminal:
   ```
   thunderbird --ProfileManager --no-remote
   ```
2. Weiter wie bei Windows ab Schritt 2. Das Profil landet unter `~/snap/thunderbird/common/.thunderbird/`.

---

## 2. DEV-Symbol einrichten

### Windows
1. Die Dateien `create-dev-shortcut.ps1` und `dev-icon.ico` liegen unter `\\<server>\<freigabe>\thunderbird-mail-addin-dev\dev-shortcut\`. `npm run copy-to-share` legt sie bei jedem Kopieren dort ab.
2. Öffne PowerShell **im Unterordner `dev-shortcut`** (Explorer: Ordner öffnen → in die Adresszeile `powershell` tippen → Enter) und führe aus:
   ```
   powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1
   ```
   Das Skript
   - sucht `thunderbird.exe` (Registry, dann `C:\Program Files\Mozilla Thunderbird\`),
   - kopiert das Icon nach `%LOCALAPPDATA%\thunderbird-mail-addin-dev\`,
   - legt **«Thunderbird DEV»** auf dem Desktop und im Startmenü an (Ziel: `thunderbird.exe -P "mail-addin-dev" -no-remote`).

   Findet es Thunderbird nicht, gib den Pfad mit:
   ```
   powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1 -ThunderbirdPath "D:\Pfad\zu\thunderbird.exe"
   ```
3. Danach kannst du den kopierten Ordner wieder löschen; die Verknüpfung braucht ihn nicht mehr.

### Ubuntu (Snap)
Im Projektordner ausführen (schreibt nur in dein Benutzerverzeichnis):
```
install -Dm644 scripts/dev-shortcut/dev-icon.png ~/.local/share/icons/hicolor/256x256/apps/thunderbird-mail-addin-dev.png
install -Dm644 scripts/dev-shortcut/thunderbird-mail-addin-dev.desktop ~/.local/share/applications/thunderbird-mail-addin-dev.desktop
update-desktop-database ~/.local/share/applications
```
«Thunderbird DEV» erscheint nun in der Anwendungsübersicht; per Rechtsklick → *Zu Favoriten hinzufügen* kommt es ins Dock.

> **Hinweis:** Im Dock bzw. in der Taskleiste wird das laufende DEV-Fenster unter Umständen unter dem normalen Thunderbird-Symbol gruppiert. Damit du die Fenster sicher unterscheidest, wähle im Entwicklungsprofil ein anderes Theme (≡ → *Add-ons und Themes* → *Themes*, z. B. «Dunkel»).

### Prüfen
1. Starte dein Alltags-Thunderbird wie gewohnt.
2. Starte zusätzlich «Thunderbird DEV».
3. Es öffnet sich ein **zweites** Thunderbird mit leerem Profil (beim ersten Start mit dem Konto-Assistenten). Dein Alltags-Thunderbird bleibt unverändert offen.

---

## 3. Testkonto einrichten (Zweitkonto)

Im Entwicklungsprofil richtest du **nur dein bestehendes Zweitkonto** ein, nie dein Hauptkonto.

1. Im Konto-Assistenten Name, Adresse und Passwort des Zweitkontos eingeben.
2. **IMAP** wählen, falls angeboten. Bei **POP3** unbedingt in den Konten-Einstellungen → *Server-Einstellungen* «Nachrichten auf dem Server belassen» aktivieren – sonst holt das Entwicklungsprofil die Mails ab und sie fehlen anderswo.
3. Konten-Einstellungen → *Verfassen & Adressieren*:
   - «Nachrichten im HTML-Format verfassen» aktivieren.
   - Beim Antworten «Antwort über dem Zitat beginnen» und **«Signatur unterhalb meiner Antwort (oberhalb des Zitats)»** wählen. Nur so ist die Signatur im Editor bearbeitbar; steht sie unter dem Zitat, bleibt sie gesperrt bei der Original-Mail.
   - Dieselbe Einstellung empfiehlt sich im Alltagsprofil.
4. **Wörterbuch installieren:** Ohne installiertes Wörterbuch zeigt weder Thunderbird noch der Editor rote Linien; in einem neuen Profil kann es fehlen. In einem Verfassen-Fenster Rechtsklick in den Text → *Sprachen* → «Wörterbücher hinzufügen …» und das Wörterbuch «Deutsch (Schweiz)» installieren. Danach erscheint es unter *Sprachen* zum Anhaken.
5. Testmails, die du für die Prüfliste an Gmail, GMX, Outlook oder aufs Handy schickst, enthalten nur **erfundene Inhalte**.

---

## 4. Add-in temporär laden und neu laden

Ein temporär geladenes Add-in bleibt nur bis zum Beenden von Thunderbird aktiv. Nach jedem Neustart lädst du es wieder.

1. Im Entwicklungsprofil: ≡ → *Add-ons und Themes* → Zahnrad ⚙ → **Add-ons debuggen**.
2. Links *Dieser Thunderbird* wählen → **Temporäres Add-on laden…**
3. Datei `manifest.json` auswählen:
   - **Windows:** `\\<server>\<freigabe>\thunderbird-mail-addin-dev\manifest.json`. Befüllt wird der Ordner unter Ubuntu mit `npm run copy-to-share` (Build + Kopieren; schreibt nur in diesen Unterordner und ersetzt dessen Inhalt). Wo die Freigabe unter Ubuntu eingebunden ist, steht in der Datei `.env.local` im Projektordner (nicht im Repository), z. B. `SHARE_DIR=/mnt/freigabe`.
   - **Ubuntu:** `<Projektordner>/dist/manifest.json` (nach `npm run build`)
4. **Neu laden** nach einem neuen Build: auf der Karte des Add-ins in *Add-ons debuggen* auf **Neu laden** klicken.

> **Snap:** Der Snap darf ohne Weiteres nur in deinem Benutzerverzeichnis lesen. Lade das Add-in unter Ubuntu darum aus `dist/` im Projektordner, nicht aus der eingebundenen Freigabe.

---

## 5. Fehlerkonsole und Entwicklerwerkzeuge

| Was | Wie |
|---|---|
| **Fehlerkonsole** (alle Meldungen von Thunderbird und Add-ins) | `Ctrl+Shift+J` oder ≡ → *Extras* → *Entwicklerwerkzeuge* → *Fehlerkonsole* |
| **Add-in untersuchen** (Hintergrundskript, Editor-Fenster) | *Add-ons debuggen* → Karte des Add-ins → **Untersuchen** |

Fehler erscheinen nur hier; das Add-in sendet nichts nach aussen.

---

## 6. Entwicklungsprofil und DEV-Symbol wieder entfernen

Schliesse zuerst «Thunderbird DEV». Dein Zweitkonto auf dem Server bleibt dabei unverändert.

### Windows
1. DEV-Symbol und Icon-Kopie entfernen:
   ```
   powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1 -Remove
   ```
   (Ohne Skript: «Thunderbird DEV» auf dem Desktop und im Startmenü löschen, Ordner `%LOCALAPPDATA%\thunderbird-mail-addin-dev\` löschen.)
2. Profil löschen: `Win+R` →
   ```
   "C:\Program Files\Mozilla Thunderbird\thunderbird.exe" -P -no-remote
   ```
   `mail-addin-dev` markieren → *Profil löschen…* → **Dateien löschen** → *Beenden*.

### Ubuntu
1. DEV-Symbol entfernen:
   ```
   rm ~/.local/share/applications/thunderbird-mail-addin-dev.desktop
   rm ~/.local/share/icons/hicolor/256x256/apps/thunderbird-mail-addin-dev.png
   update-desktop-database ~/.local/share/applications
   ```
2. Profil löschen: `thunderbird --ProfileManager --no-remote` → `mail-addin-dev` markieren → *Profil löschen…* → **Dateien löschen** → *Beenden*.

---

## 7. Fehlerbehebung

| Problem | Lösung |
|---|---|
| «Thunderbird DEV» öffnet den Profilmanager | Profilname stimmt nicht. Er muss exakt `mail-addin-dev` heissen. |
| «Thunderbird DEV» öffnet nur ein weiteres Fenster des Alltagsprofils | In der Verknüpfung fehlt `-no-remote` oder `-P "mail-addin-dev"`. Skript erneut ausführen. |
| «Profil wird bereits verwendet» | «Thunderbird DEV» läuft schon (evtl. ohne sichtbares Fenster). Im Task-Manager bzw. mit `pkill -f mail-addin-dev` beenden. |
| PowerShell meldet «Das Argument ".\create-dev-shortcut.ps1" für den -File-Parameter ist nicht vorhanden» | PowerShell steht im falschen Ordner. Zuerst `cd .\dev-shortcut`. |
| PowerShell meldet «Ausführung von Skripts ist deaktiviert» | Skript wie oben mit `-ExecutionPolicy Bypass` starten. |
| Ubuntu: Symbol fehlt in der Übersicht | Ab- und wieder anmelden; Pfade aus Abschnitt 2 prüfen. |

---

## Anhang: DEV-Icon neu erzeugen

Quelle ist `scripts/dev-shortcut/dev-icon.svg` (eigene Zeichnung, kein Mozilla-Logo). Nach Änderungen unter Ubuntu:
```
cd scripts/dev-shortcut
inkscape dev-icon.svg --export-type=png --export-filename=dev-icon.png -w 256 -h 256
for s in 16 32 48; do inkscape dev-icon.svg --export-type=png --export-filename=icon-$s.png -w $s -h $s; done
magick icon-16.png icon-32.png icon-48.png dev-icon.png dev-icon.ico
rm icon-16.png icon-32.png icon-48.png
```
