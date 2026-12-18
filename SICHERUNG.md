# Quellcode-Sicherung · Português

Stand: 18.12.2026 · ChatGPT Sites, veröffentlichte Version **15**.
Quellcommit im getrennten Sites-Repository: `3973fc5f558d976004c8d2a972912481f95c7962`.

Dieses Repository ist eine Momentaufnahme, kein automatisches Deployment. Die 71 versionierten Dateien des Quellcommits liegen unter ihren ursprünglichen Pfaden. Nur dieses Dokument ist zusätzlich. Die ursprüngliche Projektdokumentation steht in [README.md](README.md) und [STORIES.md](STORIES.md); die dortigen Betriebsangaben betreffen das Original, nicht diesen öffentlichen Export.

## Inhalt

- `web/`: Lernoberfläche, SRS, Sprachausgabe, Offline-Datenbank, Synchronisierung, PWA, Geschichten und Merkliste.
- `worker/` und `.openai/hosting.json`: Auslieferung, Worker und Hosting-Vorlage.
- `server/`: beide verwendeten Supabase Edge Functions und die KI-Logik; das Wörterbuch aus `web/story-lexicon.js` wird auch im Backend verwendet.
- `db/`: bestehende SQL-Skripte, Migrationen und Funktionsdefinitionen. **Kein Datenbank-Dump.** Die SQL-Skripte sind historische Einzelschritte und dürfen nicht pauschal gegen eine laufende Datenbank ausgeführt werden.
- `data/`, `extract.py` und `scripts/`: ursprüngliche Beispieldaten und Lerninhalte, Extraktion, Importe, lokale Vorschau und Build. Die Dateien in `data/` ersetzen keinen aktuellen Export der Supabase-Karten.
- `tests/`, `package.json`, `package-lock.json`, `.gitignore` und leere `.env.example`: Tests, Abhängigkeiten und Konfigurationsvorlage.

## Lokal prüfen

Mit Node.js 24 und npm: `npm ci`, dann `npm test` und `npm run build`. `npm run dev` verwendet lokale Beispieldaten. Für den optionalen alten PDF-Import werden Python, pdfplumber und die eigene PDF-Datei benötigt. Die JavaScript-Tests benötigen weder einen API-Schlüssel noch Zugriff auf die Produktivdatenbank.

## Platzhalter der öffentlichen Sicherung

Die Logik entspricht dem Quellcommit. Die folgenden Werte sind absichtlich ersetzt. Bei einer Wiederherstellung ausschließlich in einer **privaten Arbeitskopie** konfigurieren. Beim Anschluss an den bisherigen Lernstand unbedingt dieselbe Benutzer-ID beibehalten.

| Platzhalter | Herkunft im Original |
| --- | --- |
| `appgprj_REPLACE_ME` | Projekt-ID der ursprünglichen Site |
| `https://trainer.example.invalid` | Live-Adresse in der Dokumentation |
| `SUPABASE_PROJECT_REF` und `supabase.example.invalid` | Supabase-Projektreferenz bzw. Host des API-Endpunkts |
| `00000000-0000-4000-8000-000000000000` | Feste Benutzer-ID aus dem ursprünglichen Profil bzw. `public.single_user_id()`; konsistent in Code, SQL und Tests |
| `learner@example.invalid` | Alte Kontoadresse nur in der historischen Migration `db/schema-single-user.sql` |
| 64-mal `x` in `EXPECTED_TOKEN_DIGEST` | SHA-256-Prüfwert des serverseitigen Verbindungsgeheimnisses (kleine Hex-Ziffern). Der Platzhalter lässt keinen Zugriff zu. |
| `vokabeln.pdf` | Lokaler Quelldateipfad für den alten Import in `extract.py` |

Der Worker erhält `TRAINER_BACKEND_TOKEN` nur über seine Laufzeitumgebung. Die Supabase-Funktionen verwenden serverseitige Secrets für den Datenbankzugriff, die Gerätefreigabe und die KI. Keine echten Schlüssel, Gerätecodes oder Zugangsdaten in Git übernehmen. Nutzerfortschritt, Review-Historie, gespeicherte Geschichten, Merkliste, lokale Geräte- und Browserdaten sowie die alte Sites-Git-Historie sind nicht Teil des Codes.

## Zuordnung der ausgelieferten Edge Functions

Der ursprüngliche Quellcode verwendet wiederverwendbare Module. Die beiden aktiven Trainer-Funktionen (jeweils Version 4 zum Sicherungszeitpunkt) wurden mit folgenden Verpackungsschritten geprüft:

1. `trainer-single-user/index.js`: `server/trainer-single-user.js` ohne die einzelne Sammel-Exportzeile unmittelbar vor dem Startaufruf.
2. `trainer-stories/index.js`: `server/trainer-stories.js` mit direktem `Deno.serve(handler);` statt des von `import.meta.main` abhängigen Aufrufs. Daneben liegen `story-engine.js` aus `server/`, `story-lexicon.js` aus `web/` und die gemeinsamen Hilfsfunktionen aus `server/trainer-single-user.js` (Teil vor `export async function handler` plus die Sammel-Exportzeile). In beiden Modulen mit Wörterbuch-Import lautet der relative Pfad hierfür `./story-lexicon.js`.

Die Sicherung wurde ohne Live-Zugriff der Tests geprüft: 60 JavaScript-Tests bestanden. Nach Rückersetzung der lokalen Konfiguration entsprachen alle 71 Quelldateien dem Sites-Commit. Der resultierende Worker und das Hosting-Manifest stimmten byteweise mit dem Paket von Version 15 überein.
