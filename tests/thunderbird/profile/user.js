// Wegwerf-Profil für die lokalen Thunderbird-Prüfungen (npm run test:tb).
// Nur synthetische Daten, kein Netzwerk. Den Marionette-Port ergänzt thunderbird.ts.
user_pref("mail.shell.checkDefaultClient", false);
user_pref("mail.provider.suppress_dialog_on_startup", true);
user_pref("mailnews.start_page.enabled", false);
user_pref("mail.rights.version", 1);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
user_pref("extensions.update.enabled", false);
user_pref("extensions.getAddons.cache.enabled", false);
user_pref("offline.autoDetect", false);
user_pref("network.online", false);
// Beim Wechsel auf «online» nicht fragen, ob der Postausgang gesendet werden soll
user_pref("offline.send.unsent_messages", 2);
user_pref("devtools.console.stdout.chrome", true);
user_pref("devtools.console.stdout.content", true);

// Lokale Ordner und ein Testkonto ohne Server.
user_pref("mail.accountmanager.accounts", "account2,account1");
user_pref("mail.accountmanager.defaultaccount", "account2");
user_pref("mail.accountmanager.localfoldersserver", "server1");
user_pref("mail.account.account1.server", "server1");
user_pref("mail.server.server1.type", "none");
user_pref("mail.server.server1.hostname", "Local Folders");
user_pref("mail.server.server1.userName", "nobody");
user_pref("mail.server.server1.name", "Lokale Ordner");
user_pref("mail.account.account2.server", "server2");
user_pref("mail.account.account2.identities", "id1");
user_pref("mail.server.server2.type", "none");
user_pref("mail.server.server2.hostname", "test.example.com");
user_pref("mail.server.server2.userName", "ben");
user_pref("mail.server.server2.name", "Testkonto");

// Identität wie in docs/entwicklungsumgebung.md empfohlen:
// HTML, Antwort über dem Zitat, Signatur unter der Antwort (oberhalb des Zitats).
user_pref("mail.identity.id1.useremail", "ben.muster@example.com");
user_pref("mail.identity.id1.fullName", "Ben Muster");
user_pref("mail.identity.id1.compose_html", true);
user_pref("mail.identity.id1.reply_on_top", 1);
user_pref("mail.identity.id1.sig_bottom", false);
user_pref("mail.identity.id1.sig_on_reply", true);
user_pref("mail.identity.id1.sig_on_fwd", true);
user_pref("mail.identity.id1.htmlSigFormat", true);
user_pref("mail.identity.id1.htmlSigText", "Ben Muster<br>Beispielstrasse 1");
