# Relay im Cloudflare-Dashboard einrichten

Der Relay ist ein kleiner Cloudflare Worker. Er leitet nur Anfragen an Garmin und Strava weiter, die ein Browser nicht direkt senden darf (CORS), und speichert nichts. Einer reicht für die ganze Gruppe. Der kostenlose Cloudflare-Plan genügt (100.000 Anfragen pro Tag).

## 1. Worker anlegen

1. Auf [dash.cloudflare.com](https://dash.cloudflare.com) anmelden.
2. Links **Workers & Pages** → **Create** → **Create Worker** (bzw. „Start with Hello World“).
3. Als Namen `faehrte-relay` eingeben → **Deploy**.
4. **Edit code** öffnen, den gesamten Beispielcode löschen und den Inhalt von `relay/worker.js` einfügen.
5. Oben rechts **Deploy**.

Die Adresse steht danach oben, z. B. `https://faehrte-relay.flo.workers.dev`.

## 2. Zugriff auf die App beschränken (empfohlen)

1. Im Worker **Settings** → **Variables and Secrets** → **Add**.
2. Name `ALLOWED_ORIGIN`, Wert `https://ofnewchapterrosie.github.io` (ohne Schrägstrich am Ende).
3. **Deploy**.

Damit beantwortet der Relay nur Anfragen von der FÄHRTE-Seite.

## 3. Testen

`https://faehrte-relay.DEIN-NAME.workers.dev/health` im Browser öffnen. Antwort: `{"ok":true,"app":"faehrte-relay","v":1}`.

## 4. Adresse in die App eintragen

Entweder in `js/config.js` bei `RELAY_URL` eintragen und pushen (gilt dann für alle), oder in der App unter **Profil → Erweitert → Relay-Adresse**.

## Strava-Umzug 2027

Strava stellt am 4. Januar 2027 eine neue API-Adresse bereit. Falls nötig, im Worker unter **Variables** `STRAVA_API_BASE` auf `https://api-v3.strava.com/api/v3` setzen. Ein neues App-Release ist dafür nicht nötig.
