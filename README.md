# FÄHRTE

Adaptive Laufcoaching-App für eine Freundesgruppe. Jede Person nutzt sie auf dem eigenen Handy, mit eigenem Garmin- und Strava-Zugang. Alle Daten bleiben auf dem Gerät.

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
| `js/sync/` | Garmin Personal API, Strava, Duplikat-Zusammenführung |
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
2. Das Onboarding führt durch Garmin-Key und eigene Strava-App, mit Anleitung für Einsteiger.

## Datenquellen und Regeln

- **Garmin:** Personal API Key pro Person, Endpunkte über `personal.connectapi.garmin.com` (wie in Takt). Der Abruf der Aktivitätsliste ist über die Personal API noch nicht verifiziert; liefert er nichts, kommen die Läufe von Strava.
- **Strava:** eigene API-App pro Person im Single Player Mode. Strava-Daten werden nur der Person selbst angezeigt und nie an KI-Dienste gegeben (API Policy §2.3 und §5.3).

## Entwicklung

```
npm test                 # Engine-Tests
python3 -m http.server   # lokal unter http://localhost:8000
python3 tests/e2e.py     # Ende-zu-Ende mit simuliertem Relay
```
