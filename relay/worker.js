// FÄHRTE Relay – zustandsloser Cloudflare Worker.
// Leitet nur Aufrufe weiter, die ein Browser wegen CORS nicht direkt senden darf.
// Speichert nichts und loggt keine Inhalte.
//
// Einrichtung im Cloudflare-Dashboard: siehe relay/ANLEITUNG.md
// Optionale Variable (Settings → Variables): ALLOWED_ORIGIN, z. B. https://ofnewchapterrosie.github.io

const GARMIN = 'https://personal.connectapi.garmin.com';
const STRAVA_OAUTH = 'https://www.strava.com/oauth/token';
const STRAVA_API = 'https://www.strava.com/api/v3';

function cors(origin, env) {
  const allowed = env.ALLOWED_ORIGIN || '*';
  const ok = allowed === '*' || origin === allowed;
  return {
    'Access-Control-Allow-Origin': ok ? (allowed === '*' ? '*' : origin) : 'null',
    'Access-Control-Allow-Headers': 'authorization, content-type, x-faehrte',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function pass(resp, headers) {
  const body = await resp.arrayBuffer();
  const h = { ...headers, 'Content-Type': resp.headers.get('Content-Type') || 'application/json' };
  for (const k of ['x-ratelimit-limit', 'x-ratelimit-usage', 'x-readratelimit-limit', 'x-readratelimit-usage']) {
    const v = resp.headers.get(k);
    if (v) h[k] = v;
  }
  h['Access-Control-Expose-Headers'] = 'x-ratelimit-limit, x-ratelimit-usage, x-readratelimit-limit, x-readratelimit-usage';
  return new Response(body, { status: resp.status, headers: h });
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const h = cors(origin, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const path = url.pathname;
    if (path !== '/health' && env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' && origin !== env.ALLOWED_ORIGIN) {
      return new Response(JSON.stringify({ error: 'origin' }), { status: 403, headers: { ...h, 'Content-Type': 'application/json' } });
    }
    try {
      if (path === '/health') return new Response(JSON.stringify({ ok: true, app: 'faehrte-relay', v: 1 }), { headers: { ...h, 'Content-Type': 'application/json' } });

      // Garmin: Personal API Key gegen Access Token tauschen
      if (path === '/garmin/token' && req.method === 'POST') {
        const { key } = await req.json();
        if (!key) return new Response(JSON.stringify({ error: 'key fehlt' }), { status: 400, headers: h });
        const r = await fetch(GARMIN + '/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Accept: '*/*', Authorization: 'ApiKey ' + String(key).trim() } });
        return pass(r, h);
      }

      // Garmin: Datenabruf mit Bearer Token
      if (path.startsWith('/garmin/api/') && req.method === 'GET') {
        const target = GARMIN + path.slice('/garmin/api'.length) + url.search;
        const r = await fetch(target, { headers: { Accept: 'application/json', Authorization: req.headers.get('Authorization') || '' } });
        return pass(r, h);
      }

      // Strava: Token-Tausch und -Erneuerung (Client Secret kommt vom Handy der Person)
      if (path === '/strava/token' && req.method === 'POST') {
        const data = await req.json();
        const form = new URLSearchParams();
        for (const k of ['client_id', 'client_secret', 'code', 'refresh_token', 'grant_type']) if (data[k]) form.set(k, String(data[k]));
        const r = await fetch(STRAVA_OAUTH, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
        return pass(r, h);
      }

      // Strava: API-Aufrufe
      if (path.startsWith('/strava/api/') && req.method === 'GET') {
        const base = env.STRAVA_API_BASE || STRAVA_API;
        const target = base + path.slice('/strava/api'.length) + url.search;
        const r = await fetch(target, { headers: { Accept: 'application/json', Authorization: req.headers.get('Authorization') || '' } });
        return pass(r, h);
      }

      return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { ...h, 'Content-Type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: 'relay', detail: String(e && e.message || e).slice(0, 120) }), { status: 502, headers: { ...h, 'Content-Type': 'application/json' } });
    }
  },
};
