# Geschichten und Lernabschluss

Produktivprojekt: bestehender Trainer, unveränderte Single-User-ID. Die bestehende Funktion trainer-single-user bedient weiter alle Lern- und Sync-Aufrufe. Das Frontend greift für Geschichten nur auf POST /api/stories zu. Der Worker sendet den vertraulichen TRAINER_BACKEND_TOKEN an trainer-stories und prüft Origin und Anfragetyp. Das Gerät erhält erst nach korrekter Freigabe ein signiertes HttpOnly-/Secure-/SameSite=Strict-Cookie für maximal ein Jahr. Ein neuer Gerätecode entwertet alte Freigaben und Vorschau-Signaturen. Safari und die installierte PWA können getrennte Cookies haben.

## Betrieb

In Supabase → Edge Functions → Secrets:
- STORY_DEVICE_CODE: mindestens 16, höchstens 512 Zeichen, zufällig generiert. Privat halten. In der App in „Geschichten“ einmal pro Gerät bzw. Browserspeicher eingeben.
- OPENAI_API_KEY: nur als Server-Secret. Erst danach kostenpflichtige Funktionen verwenden.
- Optional STORY_MODEL (Standard gpt-5.4-mini, Chat Completions mit strict JSON Schema).
- Optional STORY_MINUTE_LIMIT, STORY_DAILY_LIMIT, STORY_MONTHLY_LIMIT (Standard 3/12/100, gleitend 60 Sekunden/24 Stunden/30 Tage, gemeinsame Aufrufzahlen, keine Eurobeträge). Null blockiert KI-Aufrufe. Die DB deckelt auf 10/100/1000. Fehlgeschlagene KI-Versuche zählen. Gerätefreigaben haben getrennte Limits.

Nur „Geschichte erstellen“, „Karteikarten erstellen“ (je 12 Wörter ein Aufruf) und „Beispiel neu erstellen“ rufen das Modell auf. Keine automatischen Wiederholungen. Der Anbieter erhält nach Status gruppierte portugiesische Grundformen, bei Karten die ausgewählten Wörter mit Übersetzung und Satz, bzw. ein einzelnes zu ersetzendes Beispiel. Keine Review-Historie, Benutzerkennung oder Termine. Die tatsächliche Einstufung erfolgt über web/story-lexicon.js. Funktionswörter sind vom Nenner ausgenommen. Leicht, Mittel und Schwierig zielen auf 10, 20 oder 30 Prozent neue Inhaltswörter. Unter 50 verschiedenen abgeschlossenen Grundwörtern sind die abgeschlossenen Wörter im Schreibvorrat high enthalten. Ab 50 bzw. 150 bilden sie einen separaten Vorrat mit Ziel 30 bzw. 45 Prozent. Phase 1–3 ist mit 15 Prozent vorgesehen; bei Engpässen werden Ziele angepasst. Der Status im Text stammt weiterhin immer aus dem aktuellen Lernstand. Ohne Schwierigkeitsangabe (ältere PWA) gilt Leicht.

Die Anteile sind keine Ablehnungsgründe. Ab 8 Prozentpunkten Differenz erscheint ein kurzer Hinweis. Auch bei Lücken im Glossar bleibt die Geschichte lesbar und speicherbar. Die Lesefunktion ruft niemals selbst ein Modell auf. Im Supabase-Funktionslog enthält trainer_story_usage nur die Tokenzahlen und eine unverbindliche Kostenschätzung in US-Dollar (Standardtarif für gpt-5.4-mini; für unbekannte Modelle null). Bei Tarifänderung usageMetrics aktualisieren. Kein Text, Nutzerbezug oder Schlüssel im eigenen Log.

## Daten und Wiederherstellung

Vor Migration: db/stories-backup.sql sichert den unveränderten Bestand im geschützten Schema trainer_archive. Einmalig angewandt in der Reihenfolge stories-backup.sql, stories.sql, stories-confirm-lock.sql, stories-insert-role.sql. Nicht bei Releases neu ausführen. Nur die vorhandene, fällige Phase 6 bei erfolgreicher Bewertung abschließen. Ein Abschluss bleibt in Phase 6 und archiviert den Termin für freiwillige spätere Wiederholungen. Kein Rückschluss nur aus der Phasennummer.

Daten für Geschichten, Merkliste und Belege liegen in trainer_stories, trainer_wordlist und trainer_operations mit RLS und ohne direkte Clientrechte. IndexedDB: eigener Schlüssel reader-v1 im vorhandenen Store, unveränderter Schlüssel adrian für SRS. Offline nur explizite Speicher-, Merk- und Löschvorgänge wiederholen. Bestätigung ist eine separate atomare DB-Transaktion, keine KI-Anfrage. Die signierte Vorschau enthält editierbare Beispiele und wird nur lokal gespeichert. Die App übernimmt nach dem Import stets die echten Karten-IDs aus dem normalen Lern-Sync.

Rollback einer UI-Version: vorherige Sites-Version erneut ausliefern. Die additive Migration und neue Daten behalten. Wenn nötig, KI-Limit auf 0 setzen. Keine Bestandskopie pauschal zurückspielen: spätere echte Bewertungen würden verloren gehen. Im Fehlerfall nur konkret beschädigte IDs nach Vergleich von Zeitstempeln und Ereignissen gezielt rekonstruieren.

Tests: npm test, npm run build. tests/stories-db.sql ist ein einmaliger Integrationstest im Rollback mit Voraussetzungen des Bestands vor dem Release. Nur in isolierter Testumgebung wiederholen. Die Vorschau nutzt ausschließlich die mitgelieferten Seed-Daten; produktive Fortschritte werden dort nie geschrieben.

Edge-Paket: server/trainer-stories.js als index.js (Deno.serve(handler) im Einstiegspunkt), server/story-engine.js, web/story-lexicon.js und die gemeinsamen Hilfsfunktionen einschließlich rows aus server/trainer-single-user.js als gleichnamige Module in einem Verzeichnis. Beide Lexikon-Importe auf ./story-lexicon.js beziehen. JWT-Gateway deaktiviert nur wegen eigener serverseitiger Token- und Geräteprüfung. Niemals das Host-Geheimnis im Browser speichern.
