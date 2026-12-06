# FÄHRTE

Adaptive Laufcoaching-App für eine Freundesgruppe. Jede Person nutzt sie auf dem eigenen Handy, mit ihrem eigenen Garmin-Zugang. Alle Daten bleiben auf dem Gerät.

- Progressiver Plan bis zum Zielrennen (5 km bis Marathon oder „Fit bleiben“), Phasen Basis, Aufbau, Spezifisch, Taper
- Tägliche Readiness aus HRV, Schlaf, Ruhepuls, Trainingslast und Check-in, mit Wahl „Wie geplant“ oder „Dosiert“
- Automatische Pace-Kalibrierung über 3-km-Tests und Trainingsdaten
- Verpasste Einheiten, Krankheit, Pause und Wiedereinstieg nach festen Regeln
- Regelbasiert und deterministisch: keine KI-Aufrufe, keine laufenden Kosten

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `index.html`, `css/`, `js/app.js` | PWA-Shell, Router, Design |
| `js/engine/` | Coach-Engine ohne DOM: VDOT, Bibliothek, Plan, Readiness, Anpassung |
| `js/sync/` | Garmin Personal API (Läufe, Splits, Bestzeiten, Schlaf, HRV, Ruhepuls), Zusammenführung |
| `js/coach.js` | Koordinator: Sync, Engine, Engine-Log |
| `js/ui/` | Onboarding und die vier Tabs |
| `relay/worker.js` | Zustandsloser Cloudflare Worker |
| `tests/` | Engine-Tests (`npm test`) und Browser-Test (`python3 tests/e2e.py`) |

## Veröffentlichen

1. Relay einrichten: [relay/ANLEITUNG.md](relay/ANLEITUNG.md)
2. Relay-Adresse in `js/config.js` eintragen.
3. GitHub → Repo → **Settings → Pages** → Source „Deploy from a branch“, Branch `main`, Ordner `/ (root)`.
4. Nach ein bis zwei Minuten läuft die App unter `https://ofnewchapterrosie.github.io/faehrte/`.

## Für jede Person

1. Die Adresse im Handy-Browser öffnen und auf den Home-Bildschirm legen (iOS: Safari → Teilen → Zum Home-Bildschirm).
2. Das Onboarding führt durch den Garmin-Key, mit Anleitung für Einsteiger. Strava wird nicht gebraucht.

## Datenquelle

Alles kommt von Garmin über den Personal API Key jeder Person (`personal.connectapi.garmin.com`, Endpunkte wie in Takt): Läufe mit Splits, Garmins schnellste Abschnitte als Bestzeiten, Schlaf, HRV, Ruhepuls, Body Battery. Strava wurde in Version 1.1 entfernt: Bei Garmin-Nutzern sind die Strava-Läufe ohnehin Kopien der Uhrdaten, und eine eigene Strava-App setzt ein Strava-Abo voraus.

## Entwicklung

```
npm test                 # Engine-Tests
python3 -m http.server   # lokal unter http://localhost:8000
python3 tests/e2e.py     # Ende-zu-Ende mit simuliertem Relay
```
