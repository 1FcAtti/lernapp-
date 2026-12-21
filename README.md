# Português — privater Single-User-Lerntrainer

Live: https://trainer.example.invalid

Site: `appgprj_REPLACE_ME`. Supabase: `SUPABASE_PROJECT_REF`. daily.drop bleibt unberührt.

## Fester Benutzer

- Name: `adrian`
- Dauerhafte UUID: `00000000-0000-4000-8000-000000000000`
- Diese UUID wurde vom bisherigen Adrian-Konto übernommen, nicht neu erzeugt.
- Die maßgebliche UUID liegt in Supabase in `public.single_user_id()`. `public.single_user_profile()` liefert sie und den Namen. `web/config.js` sowie `server/trainer-single-user.js` enthalten denselben festen Wert und prüfen die Übereinstimmung.
- **Bei App-Updates und Kartenimporten diese UUID niemals ändern oder neu generieren.**
- Die App braucht keinen Supabase-Login, keine E-Mail, keinen Code und kein Passwort. Alte Anmeldekomponenten und die Auth-Clientbibliothek wurden entfernt.
- Der bestehende private Work-Zugang zur Website bleibt erhalten. Ein neuer Browser kann daher weiterhin die Anmeldung bei ChatGPT verlangen; innerhalb der Lernapp gibt es keinen weiteren Login. Die Website darf ohne neue Sicherheitsentscheidung nicht öffentlich geschaltet werden.

## Server und Schutz

Das Frontend wird weiterhin vollständig von Work Sites geliefert. Der Sites Worker liefert die Dateien aus `web/` und bedient ausschließlich die festen `/api/profile`, `/api/learning`, `/api/sync`, `/api/stories`, `/api/seen`, `/api/review` und `/api/import`-Routen. Der bisherige private Zugriff schützt diese Routen; zusätzliche Herkunftsprüfungen blockieren fremde Browserseiten.

Der Worker ruft die Supabase-Backend-Funktion `trainer-single-user` mit dem serverseitigen Secret `TRAINER_BACKEND_TOKEN` auf. Das Secret liegt ausschließlich in der Sites-Umgebung; nur sein SHA-256-Prüfwert liegt im serverseitigen Funktionscode. Die Funktion lehnt fehlende/falsche Schlüssel ab, erlaubt nur die genannten Aktionen und liefert ausschließlich JSON, niemals das Frontend. Supabase-Datenbankzugangsschlüssel bleiben in der Edge-Umgebung. Der Browser erhält weder Datenbankzugangsschlüssel noch den Verbindungsschlüssel.

Die Datenbank-RPCs laufen als SECURITY INVOKER und sind nur für `service_role` freigegeben. Direkte Schreibzugriffe von `anon` und `authenticated` sind gesperrt. Es wurden keine anonymen Schreibrechte und keine SECURITY-DEFINER-RPCs hinzugefügt. Alle Änderungen verwenden serverseitig `single_user_id()`; andere Benutzer-IDs werden abgelehnt. Offline berechnete Phasen, Zeiten und Zähler werden über den privaten Worker validiert und nach LWW gespeichert, nicht direkt aus einem öffentlich schreibbaren Client. RLS bleibt eingeschaltet. Das bisherige Auth-Konto bleibt als unveränderte interne Referenz erhalten, benötigt aber keine Session; ON DELETE RESTRICT verhindert das versehentliche Mitlöschen von Fortschritten.

## Daten und Fortschritt

- `flashcards`: unveränderte Lerninhalte und stabile IDs; 152 ursprüngliche Karten. Ein Trigger verhindert ID-Änderungen. Normalisierte DE/PT-Paare haben einen eindeutigen Index. Lernende können Inhalte nicht verändern.
- `user_flashcard_progress`: `user_id`, `flashcard_id`, `phase`, `next_review_at`, `last_reviewed_at`, `first_seen_at`, `correct_count`, `incorrect_count`, `created_at`, `updated_at`. Primärschlüssel `(user_id, flashcard_id)`; CHECK erzwingt die feste UUID.
- `user_review_events`: unverändert getrennte Bewertungshistorie mit eindeutigen Ereignissen. Erneutes Senden derselben Bewertung zählt nicht doppelt.
- `user_legacy_imports`: bestätigt übernommene Altdaten. Diese Übernahme fügt nur fehlende Fortschrittszeilen hinzu und überschreibt keine bestehenden Phasen.

Der Lernstand wird in IndexedDB zwischengespeichert und beim Öffnen, bei Rückkehr zur App, bei Wiederverbindung, über „Abgleichen“ und alle 30 Sekunden mit Supabase abgeglichen. Alle Browser und Home-Screen-Instanzen verwenden dieselbe UUID. LocalStorage ist nur ein rückwärtskompatibler UI-/Altdaten-Speicher, keine Quelle für Phasen oder Zähler. Ohne zuvor geladenen Offline-Datenbestand wird eine verständliche Ersteinrichtungsanzeige statt eines vorgetäuschten frischen Lernstands angezeigt.

Vor der Umstellung waren 152 Karten, ein Adrian-Konto und noch keine Supabase-Fortschrittseinträge vorhanden. Mögliche alte lokale Daten werden weiterhin ausdrücklich zur Übernahme angeboten; die Originaldaten bleiben erhalten. Nicht einsehbare iPhone-Daten werden nicht automatisch überschrieben.

## Sechs Phasen

Neue Karten ohne Fortschrittszeile gelten als Phase 1, ungelernt und sofort fällig. Inhalt hinzufügen oder laden erzeugt keine Fortschrittszeilen und verändert keine bestehenden Zeilen.

| Erreichte Phase | Abstand bis zur nächsten Wiederholung |
| --- | --- |
| 1, falsch | sofort wieder fällig; nach 3 anderen Karten in derselben Runde |
| 1, erstmals richtig | 30 Minuten, bleibt Phase 1 |
| 1, nach Pause erneut richtig → 2 | 1 Tag |
| 3 | 5 Tage |
| 4 | 10 Tage |
| 5 | 15 Tage |
| 6 | 30 Tage |

Ab Phase 2 gilt weiterhin: richtig und fällig → eine Phase höher, höchstens Phase 6; falsch → genau eine Phase zurück; das Intervall entspricht der erreichten Phase (2 → 1: ein Tag). Erfolgreich abgeschlossene Karten bleiben abgeschlossen. Richtig vor Fälligkeit erhöht nur den Zähler, nicht Phase oder Termin. Phase 1 speichert `phase1_correct_streak` (0/1); Fehler setzen ihn auf 0 zurück. `next_review_at` ist zugleich der persistente 30-Minuten-Timer. Bereits vorhandene Termine werden beim Update nie neu berechnet. Nur aufdecken verändert keine Phase. Die App wechselt nach dem lokalen Speichern automatisch weiter (bei Fehlern in 1/2 nach der Tippübung). Supabase bestätigt die endgültige Phase asynchron.

In Lernrunden wird eine falsch beantwortete Phase-1-Karte nach drei anderen Karten erneut eingefügt (bei kurzen Runden nach den noch übrigen Karten). Ist keine andere Karte übrig, wartet der erneute Versuch eine Minute. Die Reihenfolge, bewertete Versuche und diese kurze Pause sind Teil der gespeicherten Runde. Tests behalten genau 20 einzigartige Fragen; falsch beantwortete Phase-1-Karten bleiben anschließend im fälligen Lernpool.

## Lernupdate und Grammatik (11.10.2026)

- `db/learning-v3.sql` dokumentiert die additive Migration: `phase1_correct_streak` und `flashcards.learning_content`. Kein bestehender Fortschritt wird neu gesetzt. Die geänderten Online- und Sync-RPCs unterstützen den zusätzlichen Zustand. Alte Offline-Outbox-Einträge ohne dieses Feld bleiben lesbar/synchronisierbar; ein fehlendes Feld löscht keinen neueren Streak. Neue App-Version aktivieren, bevor weitere neue Bewertungen vorgenommen werden.
- `web/review-rules.js` enthält die reine Lernzustandsänderung. Phase 2–6 und bisherige Sperrzeiten bleiben erhalten. Die ersten zwei Phase-1-Erfolge müssen mindestens 30 Minuten auseinanderliegen. Zweiter Erfolg: nächste Wiederholung 24 Stunden später, also am Folgetag zur gleichen Zeit.
- `web/practice.js`: Nach Fehlern in Phase 1/2 wird die richtige zentrale portugiesische Lösung einmal abgetippt. Normalisierung ignoriert Großschreibung, Leerraum, Satzzeichen, Apostrophformen und Akzente, nicht aber andere Wörter. Explizite Alternativen wie à/pra werden unterstützt. Übersichten verlangen nur einen kurzen portugiesischen Merksatz, nicht die gesamte Tabelle. Die noch nicht abgeschlossene Übung und Eingabe bleiben in IndexedDB gespeichert. Die falsche Bewertung wird sofort gespeichert; die Tippübung löst keine zweite Bewertung aus. Navigation und Richtungswechsel umgehen die Übung nicht.
- `web/speech.js`: kostenlose System-Sprachausgabe per Klick, bevorzugt pt-BR; getrennte Buttons für Lösung und Beispiel. Offline nur lokal verfügbare portugiesische Stimmen. Fehlt eine Stimme, bleibt Lernen nutzbar und ein Hinweis erklärt die Einschränkung. Keine Audiodateien, keine bezahlten Dienste. Physische Stimme/Lautsprecher auf dem iPhone separat prüfen.
- `learning_content`: `kind` (normal/application/overview), kleine `table` mit Headers/Rows, `rule`, `explanation`, explizite `answers`, gegebenenfalls `practice_answer`. Reine Inhaltsdaten, automatisch mit den Karten offline verfügbar. Übersichten bleiben DE→PT, auch wenn normale Karten umgedreht werden.
- `data/grammar-update.mjs` ist der geprüfte Inhalt aus der gelieferten Alltagsgrammatik: 15 Alltagssätze, 46 Anwendungen, 9 Übersichten. Wiederholungen und ao/pro bzw. à/pra werden als Varianten einer Karte zusammengeführt. Wortkarten und ganze Satzkarten haben bewusst verschiedene Lernziele. Die Hunger-/Durst-Wortkarten behalten fome/sede; nur ihre Beispiele werden umgangssprachlich verbessert. Verbgrundformen ergänzen bestehende Beispiele; vollständige Konjugationen bleiben unangetastet.
- `scripts/grammar-import.mjs`: gegen aktuellen Supabase-Bestand prüfen, gezielte ID-Updates und Insert-only neuer Karten. Der Import vergleicht innerhalb einer kurzen Transaktion alle Fortschrittsdaten vor/nachher und bricht bei Änderungen ab. Keine Fortschrittseinträge für neue Karten nötig: fehlender Eintrag = Phase 1 / sofort fällig.
- Unveränderte IndexedDB-Version, feste Benutzer-ID, Manifest-Identität, Start-URL und Site. Der Build nimmt sämtliche neuen JS-Module in den versionierten Offline-App-Cache auf.
- `tests/learning-update.test.js`, die erweiterten UI-Tests sowie `tests/learning-database.sql` prüfen die neue Lernlogik, Eingabe, Audio-API-Auswahl, Offline-Persistenz, Varianten und wiederholsicheren Sync. Datenbank-Testkarten werden vollständig zurückgerollt. DOM-/Speech-Tests sind simuliert, kein physischer iPhone-Test.

## Anzeige der Wiederholungstermine

`web/phase-view.js` erstellt eine rein lesende Ansicht aus den vorhandenen `cards` und `progressRows`. Sie verwendet unverändert `cardProgress` und `isDue`. Pro Phase wird das Minimum der gültigen `next_review_at`-Werte ermittelt. Sobald mindestens eine Karte bereits fällig ist, zeigt die Kachel „jetzt fällig“. Neue Karten ohne Fortschrittszeile bleiben nach der bestehenden Logik Phase 1 und sofort verfügbar; es wird kein künstlicher Termin gespeichert. Leere Phasen zeigen „keine geplant“.

Alle sechs Kacheln öffnen eine lesende Detailansicht. Bereits fällige Karten stehen zuerst, innerhalb der Gruppen sind Termine aufsteigend sortiert. Noch ungelernte Karten ohne Termin stehen bei den sofort fälligen Karten; gleiche Termine werden stabil nach deutschem Wort und Karten-ID sortiert. Die Liste zeigt Deutsch, Portugiesisch, Phase, Termin und gegebenenfalls den letzten Lerntag. Alle Uhrzeiten beziehen sich auf die Gerätezeitzone; „morgen“ folgt dem lokalen Kalender, auch an Zeitumstellungstagen. Bei vergangenen Terminen bleiben konkretes Datum und Uhrzeit zusätzlich zum Hinweis „Jetzt fällig“ sichtbar.

Die Ansichten verwenden auch offline denselben IndexedDB-Stand einschließlich ausstehender lokaler Bewertungen. Nach einem Abgleich werden Kacheln und eine bereits geöffnete Liste neu berechnet. Öffnen/Schließen markiert keine Karte als angesehen oder bewertet. Keine Änderung an DB-Schema, RPCs, Lernintervallen, Service Worker oder IndexedDB-Schema war erforderlich; das bestehende Build-Verfahren nimmt das neue Modul automatisch in den Offline-Cache auf.

`tests/phase-view.test.js` prüft Phase-1/2-Termine, Sortierung, fällige/neue/leere Phasen, lokale Kalendergrenzen und Offline-/Sync-Projektionen. Der UI-Test prüft Phasenwahl, Zurücknavigation, aktualisierte Listen und unveränderte Fortschrittsdaten.

## Neue Lerninhalte ergänzen

1. Text/Lied/Notizen analysieren; deutsche und portugiesische Lerninhalte, Kategorie, Beispiele und Verbgrundformen bilden.
2. Aktuelle `flashcards` aus Supabase lesen. `data/cards.json` ist nur das ursprüngliche Importarchiv, kein aktueller Datenbankexport.
3. `node scripts/prepare-import.mjs CURRENT.json CANDIDATES.json /absolute/report-prefix` prüft die Kandidaten.
4. NFC-Normalisierung, Groß-/Kleinschreibung und Leerzeichen erkennen klare Dopplungen. Portugiesische Akzente bleiben im eindeutigen Schlüssel erhalten. Ähnliche Akzentschreibungen, Übersetzungen und gleiche Verbgrundformen werden zur Prüfung markiert, nicht automatisch gelöscht.
5. Geprüfte neue Karten mit `INSERT ... ON CONFLICT (german_normalized,portuguese_normalized) DO NOTHING` einfügen; IDs vom Server erzeugen lassen. Bewusste Korrekturen ausschließlich gezielt per bestehender `id`.
6. **Keine Schreiboperation auf Fortschritts-, Ereignis- oder Importtabellen beim Kartenimport. Keine Löschung, kein TRUNCATE, keine Neuinitialisierung.** Neue Karten erscheinen automatisch als Phase 1.
7. Anzahl und IDs kontrollieren. Kein Frontend-Deployment nötig, wenn sich nur der Lerninhalt ändert.

## Updates und Tests

`npm test` prüft App-Start ohne Login, Datenwiederherstellung in unabhängigen Speichern, neue Karten ohne Reset, Kartennavigation, den 20-Fragen-Test, Wiederholung fehlgeschlagener Bewertungen, lokale Übernahme, Dubletten sowie die Servergrenzen. Browser-/DOM-Tests verwenden Stubs und sind kein physischer iPhone-Test.

`tests/database.sql` testet die echte Datenbank mit vollständig zurückgerollten Testkarten: Phase 3 bleibt nach zehn neuen Karten unverändert; neue Karten Phase 1; alle sechs Intervalle; Wiederholsicherheit; feste Identität; direkte anonyme/authentifizierte Schreibzugriffe gesperrt.

`npm run build` erzeugt einen einzelnen Worker mit eingebetteten Frontenddateien sowie einen Service Worker mit Inhalts-Hash und vollständiger Precache-Liste. Source- und Deployment-Workflow behalten dieselbe Site-ID, private Zielgruppe und Live-URL. `manifest.webmanifest` behält `start_url: /`. Der Service Worker ersetzt die App-Dateien vollständig statt einzelne Versionen zu mischen. Eine neue Version wird nach Schließen der alten Instanzen oder mit „Neue Version laden“ aktiv; IndexedDB und ausstehende Bewertungen werden bei Updates niemals gelöscht.

## Offline-PWA (09.10.2026)

- `web/offline-db.js`: IndexedDB-Datenbank `portugues-offline-00000000-0000-4000-8000-000000000000`, Version 1. Profil, Karten inklusive Beispielen/Konjugationen, Fortschritt, Testereignisse, Altdaten-Importhistorie, UI/Runde und Outbox werden lokal gespeichert. Alle Änderungen an Stand + Outbox erfolgen in einer gemeinsamen read/write-Transaktion; auch parallele Tabs verlieren dadurch keine Warteschlangen-Einträge.
- `web/offline-state.js`: identisches Sechs-Phasen-Verhalten offline. Neue Karten ohne Fortschritt bleiben implizit Phase 1 und sofort fällig; bestehende Termine werden nicht neu initialisiert.
- `web/offline.js`: Beim Start lokalen Bestand samt Profil prüfen und direkt anzeigen. Ohne verwendbaren Bestand zuerst Supabase laden. Netzwerkaufrufe blockieren weder das Öffnen der fälligen Karten noch die nächste Karte. Antwort, Ereignis-ID und vorläufiger Stand werden bei jeder Verbindungslage in einer IndexedDB-Transaktion gesichert, die UI-Runde liegt separat. Die Warteschlange überträgt die Aktionen im Hintergrund in Batches an `/api/sync` und gleicht den Bestand regelmäßig ab. Eine Mutation wird erst nach Serverbestätigung aus der Outbox entfernt. Verbindungsabbruch nach Commit bleibt durch eindeutige Review-IDs wiederholsicher. Fehlversuche werden mit Wartezeiten bis 120 Sekunden wiederholt. Kein Hintergrund-Sync-Versprechen auf iOS: Abgleich bei geöffneter/reaktivierter App; offline geschlossene App behält ihre Warteschlange bis zum nächsten Online-Öffnen.
- `db/review-authority.sql` ersetzt nach allen früheren Migrationen die alten Bewertungsfunktionen. Keine historischen Skripte erneut ausführen. Einzige Bewertungslogik: `sync_offline_progress` (nur service_role). `review_flashcard` delegiert. Die Insel öffnet denselben Trainer. Zeilensperre, Basisversion bzw. Vorgänger-ID und eindeutige Event-ID verhindern veraltete oder doppelte Bewertungen. Der Client sendet keine Phasen, Termine oder Zähler. Historische Reviews behalten NULL in `srs`. Keine Korrektur historischer Daten in dieser Migration.
- Der Trainer benötigt weder Inselspielstand noch Münzen, Inselcache oder Spielserver. Bei Fokus, pageshow, Sichtbarkeit und Rundenstart werden aktive Fälligkeitslisten mit dem zentralen Stand abgeglichen. Anstehende Offline-Antworten werden vor dem Abruf hochgeladen. Tests: `tests/review-authority.sql` in einer zurückgerollten Transaktion, `npm test` für Wechsel und Offline-Modus. Siehe [AGENTS.md](AGENTS.md) für Freigaben.
- Zeitstempel sind die Zeit der Bewertung, nicht die Zeit des Uploads. `touch_progress` erhält sie nur im serverseitigen Offline-Sync; alte Online-RPCs setzen weiterhin Serverzeit. Der Client korrigiert seine Uhr anhand `server_time`; Zeitstempel mehr als fünf Minuten in der Zukunft werden abgelehnt und bleiben lokal erhalten. Bei stark verstellter Geräteuhr bitte die automatische Uhrzeit aktivieren.
- `web/sw.js`: versionierter Cache für HTML, CSS, alle JS-Module, Manifest und Icons. APIs, Anmeldeseiten, fremde URLs und Secrets werden nicht im Service-Worker-Cache gespeichert. Der private Work-Zugang schützt Online-Requests unverändert. Lokal verfügbare Inhalte können auf diesem Gerät offline geöffnet werden – nur auf einem eigenen Gerät einrichten.
- iPhone: bestehende URL in Safari öffnen, einmal vollständig online laden, Teilen → Zum Home-Bildschirm. Anschließend die Home-Screen-App ebenfalls einmal online öffnen und auf Offline-Bereitschaft + abgeschlossenen Abgleich warten. Safari und installierte App können getrennte Speicher haben. Kein neuer Link nötig.
- Gerätespeicher/Website-Daten nicht löschen, solange Bewertungen ausstehen. Der Browser entscheidet über Speicheraufbewahrung; persistenter Speicher wird angefragt, aber iOS kann keine unbegrenzte Aufbewahrung garantieren. Das Löschen lokaler Daten verliert noch nicht synchronisierte Bewertungen, nicht jedoch bereits gespeicherten Supabase-Fortschritt.

### Prüfumfang

`npm test` umfasst zusätzlich IndexedDB mit `fake-indexeddb`, Offline-Reload, vollständigen 20-Fragen-Test, Intervalle, gesperrte Karten, Konflikte, Verbindungsabbruch nach Server-Commit, Queue-Bestätigung während weiterer Bewertungen, zweite lokale Instanz und neue Karten ohne Reset. Der Service Worker wird in einer isolierten Event-/Cache-Umgebung mit abgeschaltetem Netzwerk getestet. `tests/offline-database.sql` prüft die echte Supabase-RPC als `service_role` und rollt sämtliche Testkarten/-bewertungen zurück. Dies ersetzt keinen physischen Safari-/iPhone-Flugmodus-Test; dieser ist separat auf dem Gerät durchzuführen.

Der Supabase-Sicherheitsberater meldete keine neuen Datenbank-/RLS-Probleme. Der bestehende Hinweis [Leaked Password Protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) betrifft den ungenutzten Passwort-Login; an Auth wurde nichts geändert.

`db/schema-v2.sql` dokumentiert die historische Multi-User-Struktur. `db/schema-single-user.sql` dokumentiert die bereits angewandte inkrementelle Umstellung. Beide Dateien niemals blind erneut ausführen oder zum Neuaufbau verwenden.
