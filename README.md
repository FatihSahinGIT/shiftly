# Shiftly

Shiftly ist ein responsiver, deutschsprachiger Familien-Schichtkalender. Eine Administratorin verwaltet Früh-, Spät- und Nachtdienste per Drag-and-drop oder Tastatur-/Klickbedienung. Angemeldete Familienmitglieder planen Abholungen und Katzensitting.

Die Anwendung startet ohne externe Dienste sofort im lokalen Demo-Modus. Für eine echte geräteübergreifende Nutzung steht ein Supabase-Adapter inklusive Datenbankschema und serverseitigen Row-Level-Security-Regeln bereit.

## Voraussetzungen

- Node.js 22 ab 22.22.3 oder Node.js 24 ab 24.15.0
- npm 11 oder neuer
- optional: ein Supabase-Projekt

## Installation und Start

```bash
npm install
npm start
```

Danach ist die Anwendung unter `http://localhost:4200` erreichbar. Ein Produktions-Build wird mit `npm run build` erstellt und liegt unter `dist/apps/shift-calendar/browser`.

Das Repository ist ein Nx-Workspace. Starte die Anwendung deshalb immer aus dem Repository-Stamm mit `npm start` oder `npm exec -- nx serve shift-calendar`. `ng serve` erwartet einen klassischen Angular-CLI-Workspace mit `angular.json` und ist hier nicht der richtige Einstiegspunkt.

Falls der globale npm-Cache auf macOS root-eigene Dateien enthält, verwendet die eingecheckte `.npmrc` automatisch den ignorierten Projektcache `.npm-cache`. Dadurch benötigt `npm install` weder `sudo` noch `--force`.

## Demo-Zugangsdaten

| Rolle           | Benutzername | Passwort     |
| --------------- | ------------ | ------------ |
| Administratorin | `mama`       | `mama123`    |
| Abholung        | `fatih`      | `fatih123`   |
| Abholung        | `hatice`     | `hatice123`  |
| Familienansicht | `familie`    | `familie123` |

> Der lokale Demo-Modus ist ausdrücklich nur zum Testen bestimmt. Passwörter und Sitzung werden nicht sicher serverseitig verwaltet. Daten liegen ausschließlich im `localStorage` des jeweiligen Browsers und werden nicht zwischen Geräten synchronisiert.

## Bedienung

Als `mama` kann eine Schichtkarte auf einen Kalendertag gezogen werden. Auf Touch-Geräten funktioniert dieselbe CDK-Drag-and-drop-Bedienung. Alternativ eine Schichtkarte anklicken und danach den Tag auswählen. Ein belegter Tag wird erst nach Bestätigung ersetzt. Ein Klick auf eine vorhandene Schicht öffnet Notiz, Schichtart und Löschfunktion.

Mit dem persönlichen Konto einen Diensttag öffnen und sich selbst für die Abholung eintragen. Pro Tag gibt es eine Abholperson. Ist die andere Person bereits eingetragen, bleibt ihr Name sichtbar. Du kannst die Abholung selbst übernehmen. Entfernen kannst du nur deine eigene Abholung. Bei Frühdiensten lässt sich unabhängig davon Katzensitting eintragen. Das gemeinsame Konto `familie` kann keine Abholperson eintragen. Schichten und Termine kann nur Mama ändern.

Mit Supabase aktualisieren sich der offene Kalender und die Tagesdialoge über [Realtime](https://supabase.com/docs/guides/realtime/postgres-changes), auch ohne Push-Berechtigung. Beim Wiederverbinden und bei Rückkehr in die App werden die Abholungen erneut geladen. Bei einer gestörten Realtime-Verbindung prüft die geöffnete App alle 30 Sekunden auf Änderungen.

## Architektur

```text
apps/shift-calendar          App-Shell, Runtime-Konfiguration, Lazy Routes
libs/core/auth               Auth-Repositories, Signal-State, Guards, Login
libs/core/data-access        Storage, Runtime-Config, Supabase, Geräteabonnements
libs/shared/models           Frameworkarme Domainmodelle und lokale Datumslogik
libs/shared/ui               wiederverwendbarer, Reduced-Motion-fähiger Motion-Service
libs/calendar/feature        Kalender-Use-Cases und Seitenorchestrierung
libs/calendar/data-access    Repository-Interface, Local-/Supabase-Adapter, Signal-Store
libs/calendar/ui             präsentationale Kalender-, Palette- und Dialog-Komponenten
```

Komponenten greifen weder direkt auf `localStorage` noch auf Supabase zu. `AuthRepository` und `ShiftRepository` trennen die Betriebsarten. Der lokale Zustand wird mit Angular Signals verwaltet; alle Komponenten sind standalone und nutzen OnPush Change Detection. Die Kalenderroute wird lazy geladen.

Lokale Kalendertage werden ohne UTC-Konvertierung als `YYYY-MM-DD` konstruiert. Dadurch bleiben Tage auch in Zeitzonen mit Sommerzeit stabil.

## Supabase einrichten

1. Ein neues Supabase-Projekt erstellen.
2. Alle versionierten [Migrationen](supabase/migrations) in zeitlicher Reihenfolge anwenden. Mit der Supabase CLI das Zielprojekt verknüpfen und den unten beschriebenen Ablauf für Migrationen verwenden.
3. Unter **Authentication → Users** die Familienkonten mit E-Mail-Adresse und Passwort anlegen.
4. Für jede Auth-UUID ein Profil einfügen. Nur das Verwaltungskonto erhält die Rolle `admin`.

   ```sql
   insert into public.profiles (id, username, display_name, role)
   values
     ('UUID-DES-ADMIN-KONTOS', 'mama', 'Mama', 'admin'),
     ('UUID-VON-FATIH', 'fatih', 'Fatih', 'viewer'),
     ('UUID-VON-HATICE', 'hatice', 'Hatice', 'viewer');
   ```

5. [`apps/shift-calendar/public/config.example.js`](apps/shift-calendar/public/config.example.js) als Vorlage für `apps/shift-calendar/public/config.js` verwenden.

   ```js
   globalThis.SHIFTLY_CONFIG = {
     supabaseUrl: 'https://DEIN-PROJEKT.supabase.co',
     supabaseAnonKey: 'DEIN_PUBLIC_ANON_KEY',
   };
   ```

6. App neu starten. Sobald beide Werte gesetzt sind, schaltet Shiftly automatisch in den Supabase-Modus. Beim Login wird dann die E-Mail-Adresse des Supabase-Auth-Benutzers verwendet.

Der öffentliche `anon`-Key ist für Browser-Clients vorgesehen; die Sicherheit entsteht durch RLS. Niemals den `service_role`-Key in `config.js`, Quellcode oder Build-Artefakte schreiben. Alle angemeldeten Familienmitglieder können den Kalender lesen. Schreibrechte für Schichten und Termine hat nur `admin`, für die Tagesplanung nur `viewer`. Beide Rollen verwalten ihre eigenen Push-Geräte. Profile können aus dem Client nicht verändert werden, sodass kein Viewer seine Rolle hochstufen kann.

## Vergangene Kalendertage

Ab Mitternacht in `Europe/Berlin` sind vergangene Tage für alle Konten schreibgeschützt. Dienste, Abholungen und Katzensitting bleiben einsehbar. Bei Terminen zählt der Beginn, auch wenn sie über Mitternacht hinaus dauern. Der heutige Tag bleibt vollständig bearbeitbar. Eine Gruppe mit einem vergangenen Datum wird als Ganzes abgelehnt.

Die [Migration für den Schreibschutz](supabase/migrations/20261225130000_lock_past_calendar_days.sql) vor dem Frontend veröffentlichen. Die Trigger prüfen neue und bisherige Daten. Bestehende Einträge bleiben unverändert.

## Notification Center

Die Glocke zeigt die Anzahl ungelesener Nachrichten. Beim ersten Öffnen lädt Shiftly die 25 neuesten Einträge mit dem lokalen Zeitpunkt der Änderung. **Ältere anzeigen** lädt die nächste Seite. Nur angezeigte Nachrichten werden als gelesen gespeichert. Solange der Verlauf offen ist, bleiben sie hellblau. Beim nächsten Öffnen sind sie weiß. Neue Einträge und Lesebestätigungen kommen über Supabase Realtime ohne Polling.

`notify-pickup` verwendet pro Empfänger denselben Titel und Text für den Verlauf und alle Push-Geräte. Auch Profile ohne Push erhalten einen Eintrag. Das auslösende Konto bleibt ausgenommen. Der Verlauf beginnt mit der Veröffentlichung und enthält keine früheren Push-Nachrichten. Im lokalen Demo-Modus bleibt er leer.

## Neue Dienste und Termine

Für mehrere Dienste als Mama ohne ausgewählte Schichtkarte einen freien Tag öffnen und **＋ Weiterer Dienst** wählen. Im Termindialog funktioniert **＋ Weiterer Termin** genauso. Alle Entwürfe im Dialog werden gemeinsam gespeichert. Eine belegte Schicht oder ein ungültiger Termin verhindert das Speichern der ganzen Gruppe. Einzelklicks mit ausgewählter Schicht und Drag-and-drop bleiben eigenständige Speichervorgänge.

Jeder erfolgreiche Speichervorgang erzeugt je Eintragstyp eine Zusammenfassung für alle anderen Profile. Änderungen, Ersetzungen, Löschungen und verworfene Entwürfe zählen nicht. Für Termine gilt der Tag des Beginns in `Europe/Berlin`. Mehrere Termine am selben Tag haben nur ein Datum. Beim Antippen öffnet sich der Monat des ersten neuen Eintrags.

- „Mama hat 3 neue Dienste vom 29.12.2026 bis 03.01.2027 eingetragen!“
- „Mama hat einen neuen Termin am 29.12.2026 eingetragen!“

## Katzensitting und Dienstwechsel

Die Migration [20261225110000](supabase/migrations/20261225110000_notify_cat_sitting_and_shift_changes.sql) ergänzt zwei Auslöser für den bestehenden Webhook. Beim Aktivieren von Katzensitting zählt der Profilname des speichernden Kontos, auch wenn jemand anderes die Abholung übernimmt. Ein Wechsel des Diensttyps nennt den bisherigen und den neuen Dienst. Beide Ereignisse gehen über das Notification Center und Push an alle anderen Profile. Erneutes Speichern ohne Änderung löst keine weitere Nachricht aus.

**Update bei vorhandenem Notification Center** – Im verknüpften Projekt die Vorschau prüfen. Nach Freigabe zuerst die bestehende Funktion aktualisieren, dann die Migration anwenden und zuletzt das Frontend über Netlify veröffentlichen. Vault-Werte und Secrets bleiben gültig.

```bash
npx supabase@3 db push --remote --dry-run --skip-vault
npx supabase@3 functions deploy notify-pickup --use-api
npx supabase@3 db push --remote --skip-vault
```

## Push für Abholungen

Nach einer neuen Abholung oder einem Personenwechsel erhalten Mama und die anderen Familienkonten eine Nachricht auf allen für Push aktivierten Geräten. **Alle Geräte des Kontos, das die Änderung gespeichert hat, bleiben stumm.** Trägt Hatice sich selbst ein, bekommen Mama und Fatih die Nachricht. Das Antippen öffnet den passenden Monat und den Tagesdialog, bei Bedarf nach der Anmeldung. Die App darf beim Empfang geschlossen sein.

| Empfänger          | Beispiel für den 24.12.2026                                                                  |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Mama (`admin`)     | **Deine Abholung steht fest 🚗** – Fatih holt dich am 24.12.2026 vom Spätdienst ab. |
| Familie (`viewer`) | **Abholung eingetragen 🚗** – Fatih holt Mama am 24.12.2026 vom Spätdienst ab.                              |

`pickup_assignments` bleibt die einzige Quelle für das Ereignis `pickup.assigned`. Entfernt eine Person ihre eigene Abholung, erzeugt [Migration 20261225120000](supabase/migrations/20261225120000_notify_pickup_removed.sql) das Ereignis `pickup.removed`, auch wenn Katzensitting bestehen bleibt. Die Familie erhält beispielsweise „Fatih hat die Zusage zurückgezogen, Mama am 24.12.2026 vom Spätdienst abzuholen.“ Mama wird direkt mit „dich“ angesprochen. Bei einem Wechsel entsteht nur die neue Zusage. Der Trigger übernimmt die per RLS geprüfte Konto-ID aus `updated_by` als `actor_id` in den signierten Webhook. So bleibt die Zuordnung auch nach einer späteren Änderung des Katzensittings korrekt. Ein Rollback verwirft auch die Anfrage von `pg_net`. Nach dem Commit prüft [notify-pickup](supabase/functions/notify-pickup/index.ts) die Signatur, liest aktuelle Zuordnung, Schicht und Profilrollen und versendet verschlüsselte Web-Push-Nachrichten. Die [Message Factory](supabase/functions/notify-pickup/message.ts) nutzt dieselben [Abholpersonen und Schichtbezeichnungen](libs/shared/models/src/lib/pickup.ts) wie der Kalender. Ein Kalendertag bleibt eine Zeichenkette ohne UTC-Umrechnung.

### 1. Voraussetzungen und Schlüssel

- `npm ci` installiert unter anderem `@angular/service-worker` 22.1.4 passend zu Angular Core. Die Funktionsabhängigkeiten `web-push` 4 und `@supabase/supabase-js` sind separat in [deno.json](supabase/functions/notify-pickup/deno.json) und `deno.lock` festgelegt.
- Für Deployment und lokale Entwicklung eine aktuelle Supabase CLI verwenden. Für die Funktionsprüfungen Deno 2, für den lokalen Supabase-Stack Docker und für den SQL-Test zusätzlich `psql` installieren.
- Pro Umgebung ein dauerhaftes VAPID-Paar und ein unabhängiges, zufälliges Webhook-Geheimnis anlegen. Die folgenden Befehle einmalig außerhalb von CI ausführen. Vorhandene Schlüssel sicher aufbewahren und bei späteren Deployments wiederverwenden.

```bash
umask 077
mkdir -p "$HOME/.config/shiftly"
npx web-push@4.0.0 generate-vapid-keys --json > "$HOME/.config/shiftly/vapid.json"
openssl rand -hex 32 > "$HOME/.config/shiftly/webhook-secret"
```

Die Datei `$HOME/.config/shiftly/push.env` mit einem lokalen Editor erstellen. Platzhalter durch die Werte aus den beiden Dateien ersetzen. Keinen Schlüssel in Terminalprotokolle, öffentliche Build-Variablen oder das Repository kopieren.

```dotenv
VAPID_PUBLIC_KEY=<publicKey aus vapid.json>
VAPID_PRIVATE_KEY=<privateKey aus vapid.json>
VAPID_SUBJECT=mailto:kontakt@example.org
PICKUP_WEBHOOK_SECRET=<64 Hex-Zeichen aus webhook-secret>
```

Als `VAPID_SUBJECT` eine erreichbare Kontaktadresse einsetzen. Supabase stellt der Funktion `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY` serverseitig bereit. Diese Werte brauchen keinen Eintrag in `push.env`. Nur der **öffentliche** VAPID-Schlüssel wird zusätzlich in Angular verwendet. Nach einem Wechsel des VAPID-Paars müssen Geräte Push erneut aktivieren.

### 2. Migrationen und Edge Function

Die folgenden Befehle verwenden die [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) in Version 3 über `npx`. Eine globale Installation ist optional. Jeden Befehl einzeln ausführen und die Anmeldung im Browser abschließen. Für `DEINE_PROJEKT_ID` den Teil vor `.supabase.co` aus der URL des gewünschten Projekts einsetzen.

```bash
npx supabase@3 login
npx supabase@3 link DEINE_PROJEKT_ID
npx supabase@3 db push --remote --dry-run --skip-vault
```

Die Vorschau zeigt die ausstehenden Migrationen für das verknüpfte Projekt. Ohne `--remote` verwendet CLI v3 die lokale Datenbank. Bei einer bestehenden Installation anhalten, wenn bereits angewandte Migrationen erneut erscheinen. Dann zuerst die Migrationshistorie prüfen.

Erst nach Prüfung der Vorschau und Freigabe die Migrationen anwenden.

```bash
npx supabase@3 db push --remote --skip-vault
```

Die vier Edge Function Secrets entweder unter **Edge Functions → Secrets** eintragen oder aus der oben erstellten Datei hochladen. Bei bereits im Dashboard gespeicherten Werten den folgenden Upload überspringen.

```bash
npx supabase@3 secrets set --env-file "$HOME/.config/shiftly/push.env"
```

Die Namen prüfen und die Funktion veröffentlichen. Die Option `--use-api` ermöglicht die Veröffentlichung ohne lokales Docker.

```bash
npx supabase@3 secrets list
npx supabase@3 functions deploy notify-pickup --use-api
```

Die Befehle im Repository-Stamm ausführen, damit die gemeinsamen Domainmodelle beim Bündeln der Funktion verfügbar sind. Die historischen Migrationen bleiben unverändert.

- [20261224090000_add_push_subscriptions.sql](supabase/migrations/20261224090000_add_push_subscriptions.sql) legt eindeutige Endpoints, JSON-Prüfungen, Fremdschlüssel und RLS an. Jeder Account hat Zugriff auf seine eigenen Geräte. Die Service-Role kann für den Versand lesen und unzustellbare Einträge löschen.
- [20261224091000_add_pickup_notification_trigger.sql](supabase/migrations/20261224091000_add_pickup_notification_trigger.sql) aktiviert `pg_net` und Supabase Vault und installiert den Trigger. Keinen zweiten Dashboard-Webhook anlegen.
- [20261224110000_include_pickup_actor.sql](supabase/migrations/20261224110000_include_pickup_actor.sql) ergänzt die ID des speichernden Kontos im Webhook. Diese Migration vor dem Update der Funktion anwenden. Die neue Funktion weist Anfragen ohne gültige Konto-ID ab.
- [20261224113000_live_personal_pickups.sql](supabase/migrations/20261224113000_live_personal_pickups.sql) aktiviert Realtime für `pickup_assignments` und prüft beim Eintragen und Entfernen die Profilnamen `fatih` und `hatice`. Bestehende Einträge bleiben unverändert.
- [20261225090000_notification_center.sql](supabase/migrations/20261225090000_notification_center.sql) ergänzt Ereignis-ID und Änderungszeit im signierten Webhook. In `notifications` ist pro Ereignis und Empfänger nur ein Eintrag möglich. [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) begrenzt den Zugriff auf das eigene Konto. [Spaltenrechte](https://supabase.com/docs/guides/database/postgres/column-level-security) erlauben dem Client nur das Markieren als gelesen. Bei einem Speicherfehler läuft der Push-Versand weiter und die Funktion protokolliert `notification_storage_failed`.
- [20261225100000_notify_new_calendar_entries.sql](supabase/migrations/20261225100000_notify_new_calendar_entries.sql) bündelt nur die tatsächlich eingefügten Zeilen eines Schreibvorgangs über [PostgreSQL-Trigger](https://www.postgresql.org/docs/17/sql-createtrigger.html). Der signierte Webhook enthält Anzahl und Datumsgrenzen ohne Notizen oder Termintitel. Erst nach dem Commit kann `pg_net` ihn ausliefern. Die Ereignis-ID verhindert den doppelten Eintrag im Verlauf. Bei Sammelmeldungen startet der Push-Versand nur für neu gespeicherte Empfänger.

In [supabase/config.toml](supabase/config.toml) ist die Gateway-JWT-Prüfung nur für `notify-pickup` ausgeschaltet. Die Funktion authentifiziert stattdessen jede Anfrage über HMAC-SHA-256 über `<Unixzeit in Sekunden>.<unveränderter JSON-Body>`. Sie akzeptiert höchstens fünf Minuten Zeitabweichung. Der geheime Schlüssel bleibt aus der HTTP-Warteschlange heraus. Ein Benutzer-JWT allein berechtigt nicht zum Versand.

### 3. Vault konfigurieren

Im Supabase-Dashboard unter **Vault** zwei Einträge mit exakt diesen Namen anlegen. Für eine Rotation bestehende Einträge aktualisieren. Die Werte sind umgebungsspezifisch und gehören in den Secret-Speicher.

| Name                    | Wert                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `pickup_webhook_url`    | `https://DEINE_PROJEKT_ID.supabase.co/functions/v1/notify-pickup` mit der tatsächlichen Projekt-ID |
| `pickup_webhook_secret` | Exakt derselbe Wert wie `PICKUP_WEBHOOK_SECRET` ohne Anführungszeichen oder Zeilenumbruch          |

Bei fehlenden Vault-Werten bleibt der Trigger inaktiv. Die Migration liest den Schlüssel aus `vault.decrypted_secrets`. Für Clientrollen keinen Zugriff auf diese View freigeben. Die vollständige URL des Supabase-Projekts verwenden. Der Trigger akzeptiert die Standarddomain und für lokale Tests die angegebenen Docker-Adressen.

### 4. Angular und Netlify

In [config.js](apps/shift-calendar/public/config.js) gemäß [Vorlage](apps/shift-calendar/public/config.example.js) die **öffentlichen** Werte setzen. Eine bereits vorhandene Supabase-Konfiguration beibehalten und nur `vapidPublicKey` ergänzen.

```js
globalThis.SHIFTLY_CONFIG = {
  supabaseUrl: 'https://DEINE_PROJEKT_ID.supabase.co',
  supabaseAnonKey: 'DEIN_OEFFENTLICHER_SUPABASE_KEY',
  vapidPublicKey: 'DEIN_OEFFENTLICHER_VAPID_KEY',
};
```

Ohne Supabase-Konfiguration läuft die Demo ohne Push. Bei fehlendem VAPID-Key ist keine neue Push-Aktivierung möglich. Bereits verknüpfte Geräte können weiter deaktiviert werden.

1. `npx nx build shift-calendar --configuration=production` ausführen. Der Produktionsbuild enthält Manifest, Icons, `ngsw.json` und `ngsw-worker.js`. Der Entwicklungsserver registriert keinen Worker.
2. Auf Netlify aus dem Repository-Stamm mit `npm run build` bauen und `dist/apps/shift-calendar/browser` unter HTTPS am Domain-Stamm veröffentlichen. Die Einstellungen stehen in [netlify.toml](netlify.toml). Bei manueller Veröffentlichung den gesamten Inhalt des Browser-Verzeichnisses übernehmen. Netlify-Umgebungsvariablen werden nicht automatisch in `config.js` eingefügt.
3. `/calendar?date=2026-12-24` direkt öffnen und prüfen, dass der SPA-Fallback greift. Manifest, Worker und Runtime-Konfiguration müssen unter ihren eigenen URLs die korrekten Dateien liefern. In den Browser-Entwicklertools unter **Application** den aktiven Service Worker und das Manifest prüfen.

[ngsw-config.json](apps/shift-calendar/ngsw-config.json) speichert nur statische App-Dateien. `config.js`, die Konfigurationsvorlage, Auth- und Supabase-Anfragen bleiben außerhalb des Worker-Caches. Netlify liefert `config.js` mit `no-store` aus und lässt Worker und Versionsdatei neu validieren. Angular lädt neue Versionen im Hintergrund. Nach dem Hinweis „Jetzt neu laden“ zuerst offene Änderungen speichern. Der Kalender benötigt für Supabase eine Internetverbindung.

### 5. Installation und Aktivierung

- **iPhone und iPad ab 16.4** – Shiftly in Safari öffnen, „Teilen“ und „Zum Home-Bildschirm“ wählen. Shiftly über das neue Symbol starten und dort anmelden.
- **Android** – In Chrome über das Menü „App installieren“ oder „Zum Startbildschirm hinzufügen“ auswählen. Anschließend Shiftly öffnen.
- **Desktop** – In einem Browser mit Web-Push-Unterstützung öffnen. Über das Installationssymbol in der Adressleiste installieren, falls angeboten.

Unter dem Kalender **Push-Benachrichtigungen** aktivieren und die Systemabfrage bestätigen. Dies auf jedem gewünschten Gerät wiederholen. Auf dem Sperrbildschirm können Name, Schicht und Datum sichtbar sein. Die Vorschau lässt sich in den Systemeinstellungen einschränken.

Beim Start und bei Rückkehr in die PWA prüft Shiftly das Browser-Abo der aktiven Service-Worker-Registrierung. Bei erteilter Berechtigung kann die App ein fehlendes oder abgelaufenes Abo für ein bereits aktiviertes Gerät erneuern. Falls der Browser dazu eine Nutzeraktion verlangt, Push erneut über den Schalter aktivieren. Bewusst deaktivierte Geräte bleiben deaktiviert.

**Wechsel von einem gemeinsamen Konto zu Einzelkonten** – Für jede Person ein eigenes Auth-Konto mit zugehörigem `viewer`-Profil anlegen. Auf jedem bisherigen Gerät aus dem gemeinsamen Konto abmelden, mit dem persönlichen Konto anmelden und Push aktivieren. Noch registrierte Geräte des gemeinsamen Kontos erhalten weiterhin Nachrichten für dieses Konto. Historische Abholungen dürfen auf das bisherige Profil verweisen.

Deaktivieren und Abmelden betreffen das aktuelle Browserprofil. Das Abmelden verwendet den lokalen Supabase-Sitzungsbereich, damit andere Geräte mit denselben Zugangsdaten angemeldet bleiben. Beim Abmelden wird die Zustellung pausiert. Die PWA merkt sich die Entscheidung je Konto und Browserprofil und verbindet das Gerät beim nächsten Login automatisch, sofern die Browserberechtigung noch gilt. Nur das bewusste Ausschalten vergisst die Aktivierung für dieses Konto. Ein anderes Konto übernimmt die Freigabe nicht. Bei einem Netzwerkfehler versucht Shiftly die lokale Abmeldung und bereinigt veraltete Einträge beim nächsten Abgleich oder nach einer Antwort mit HTTP 404 oder 410.

## Prüfungen

### Automatisierte Tests

```bash
npx nx run-many -t lint typecheck build test
(
  cd supabase/functions/notify-pickup
  deno fmt --check
  deno lint
  deno check index.ts
  deno test --allow-env
)
```

Die Deno-Tests benötigen Umgebungszugriff für eine Node-Abhängigkeit, keine produktiven Secrets. Sie erzeugen flüchtige Testschlüssel, prüfen die Verschlüsselung und fangen ausgehende HTTP-Anfragen ab.

Für den Integrationstest einen **frischen lokalen** Supabase-Stack aus dem Repository-Stamm starten. Die SQL-Tests prüfen RLS, Sammelvorgänge, Datumsgrenzen, Rollbacks und einen absichtlich gestörten Versand. Sie rollen alle Teständerungen zurück. Die Warnung `calendar notification enqueue failed (P0001)` ist dabei erwartet.

```bash
npx supabase@3 start
psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f supabase/tests/push.sql
psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f supabase/tests/calendar_notifications.sql
psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f supabase/tests/past_calendar_days.sql
npx supabase@3 functions serve --env-file "$HOME/.config/shiftly/push.env"
```

Bei einer abweichenden lokalen Datenbankadresse die von `npx supabase@3 status` ausgegebene lokale URI einsetzen. Für den lokalen Versand eigene Testschlüssel nutzen. In Studio die Vault-Werte wie oben eintragen, als URL `http://host.docker.internal:54321/functions/v1/notify-pickup` oder intern `http://kong:8000/functions/v1/notify-pickup`. Die öffentlichen Werte des lokalen Stacks und den passenden VAPID-Key in die lokale Runtime-Konfiguration übernehmen. Testkonten und Profile wie oben anlegen. In einem zweiten Terminal mit `npx nx run shift-calendar:serve-static` den Produktionsbuild über localhost aufrufen. Für physische Geräte eine erreichbare HTTPS-Testumgebung verwenden.

### Abnahme auf Geräten

1. Mama, Fatih und Hatice mit eigenen Konten anmelden. Push je Konto auf einem oder mehreren Geräten aktivieren, dann eine App schließen.
2. Als Mama mehrere Dienste gemeinsam anlegen, darunter einen Frühdienst. Fatih und Hatice erhalten je eine Zusammenfassung. Für eine Gruppe neuer Termine wiederholen. Als Fatih zunächst nur Katzensitting eintragen. Mama und Hatice erhalten „Fatih geht zu Azula am [Datum]!“. Als Mama den Typ eines anderen Dienstes ändern und anschließend unverändert speichern. Nur der Wechsel erzeugt eine Meldung.
3. Als Fatih eine Abholung eintragen. Nur Mama und Hatice sollen benachrichtigt werden. Als Hatice die Abholperson wechseln. Nun sollen nur Mama und Fatih benachrichtigt werden. Jeweils alle Geräte des speichernden Kontos prüfen.
4. Prüfen, dass Fatih und Hatice jeweils nur ihren eigenen Namen auswählen können. Den Tag auf einem anderen Gerät geöffnet lassen. Eine Änderung muss auch ohne Push-Berechtigung im Kalender und im Dialog erscheinen. Beim Antippen einer Push-Nachricht muss sich der passende Kalendertag öffnen.
5. Dieselbe Person erneut speichern, nur Katzensitting ändern und anschließend die Abholung entfernen. Nur die Entfernung erzeugt eine weitere Abholnachricht.
6. Auf einem Gerät deaktivieren oder abmelden. Eine Abholung durch ein anderes Konto muss die übrigen aktivierten Geräte weiter erreichen.
7. Auf einem Gerät ohne Push die Glocke prüfen. Beim Öffnen müssen die sichtbaren ungelesenen Nachrichten hellblau bleiben und der Zähler sinken. Auf einem zweiten Gerät desselben Kontos den Lesestatus prüfen. Nach dem erneuten Öffnen müssen die gelesenen Nachrichten weiß sein.

### Grenzen und Fehlersuche

| Beobachtung                     | Prüfung                                                                                                                                                                                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nicht verfügbar                 | Produktionsbuild, HTTPS oder localhost, gültigen VAPID-Public-Key, Worker-Registrierung und auf iOS die Installation über den Home-Bildschirm prüfen.                                                                                                               |
| Durch Browser blockiert         | Mitteilungen in Browser und System erlauben, Fokusmodus prüfen und Shiftly wieder öffnen.                                                                                                                                                                           |
| Keine Zustellung                | In Supabase die Anzahl eigener Geräte, die beiden Vault-Namen, Funktionslogs und HTTP-Status in `net._http_response` prüfen. Keine Endpoints, Schlüssel oder vollständigen Request-Header protokollieren.                                                           |
| HTTP 401 am Webhook             | Secret in Vault und Function, Zeitstempel, unveränderten Request-Body und die Funktionskonfiguration prüfen.                                                                                                                                                        |
| Push-Anbieter weist Anfragen ab | Öffentliches und privates VAPID-Paar sowie Kontaktadresse prüfen. Bei einem neuen Browseranbieter müssen die erlaubten HTTPS-Hosts in Migration und `push.ts` geprüft und gegebenenfalls durch eine neue Migration erweitert werden. Weiterleitungen sind gesperrt. |
| Veraltete App                   | Neue Version laden, Netlify-Publish-Verzeichnis und Cache-Header prüfen. Nach dem Löschen von Website-Daten erneut anmelden und Push aktivieren.                                                                                                                    |

Der Versand erfolgt ohne garantierte Zustellung, dauerhafte Outbox oder Exactly-once-Garantie. Warteschlangen- und Versandfehler lassen die Abholung bestehen. Verzögerte Ereignisse mit inzwischen anderer Abholperson werden verworfen. Bei Abholungen ersetzt ein fester Benachrichtigungs-Tag pro Kalenderdatum ältere Meldungen, soweit der Browser dies unterstützt. Die Gültigkeitsdauer beim Anbieter beträgt eine Stunde. HTTP 429 und 5xx werden als temporäre Fehler protokolliert. Das Gerät bleibt für künftige Ereignisse registriert, es gibt keine automatische Wiederholungsschleife. Bereits an den Push-Dienst übergebene Nachrichten lassen sich nicht zurückrufen. Reine Notizänderungen, Änderungen bestehender Termine und das Entfernen von Katzensitting erzeugen keine eigenen Nachrichten.

Technische Referenzen sind die Dokumentationen zu [Angular Push](https://angular.dev/ecosystem/service-workers/push-notifications), [Web Push auf iOS und iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Vault](https://supabase.com/docs/guides/database/vault) und [Edge-Function-Konfiguration](https://supabase.com/docs/guides/functions/function-configuration).
