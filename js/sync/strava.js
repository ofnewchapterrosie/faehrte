// Strava über die eigene API-App der Person. Token-Tausch über den Relay.
// Strava-Daten werden nur der Person selbst angezeigt (API Policy §2.3) und nie an KI-Dienste gegeben.
import { db } from '../db.js';
import { CONFIG, appUrl } from '../config.js';

async function relay() { return (await db.setting('relayUrl')) || CONFIG.RELAY_URL; }
export class StravaError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

export function authorizeUrl(clientId, state) {
  const p = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: appUrl(), approval_prompt: 'auto', scope: CONFIG.STRAVA_SCOPE, state });
  return 'https://www.strava.com/oauth/authorize?' + p.toString();
}

async function tokenCall(body) {
  const r = await fetch((await relay()) + '/strava/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = JSON.stringify(j);
    if (/limit of connected athletes/i.test(msg)) throw new StravaError('athletes', 'athletes');
    if (r.status === 400 || r.status === 401) throw new StravaError('badrequest', 'badrequest');
    throw new StravaError(`Strava ${r.status}`, 'other');
  }
  return j;
}

export async function exchangeCode(conn, code) {
  const j = await tokenCall({ client_id: conn.clientId, client_secret: conn.clientSecret, code, grant_type: 'authorization_code' });
  Object.assign(conn, { access: j.access_token, refresh: j.refresh_token, expiresAt: j.expires_at, athleteId: j.athlete?.id, athleteName: j.athlete ? `${j.athlete.firstname || ''}`.trim() : null, connectedAt: new Date().toISOString() });
  await db.put('connections', conn);
  return conn;
}

async function accessToken(conn) {
  if (conn.access && conn.expiresAt > Date.now() / 1000 + 300) return conn.access;
  const j = await tokenCall({ client_id: conn.clientId, client_secret: conn.clientSecret, refresh_token: conn.refresh, grant_type: 'refresh_token' });
  Object.assign(conn, { access: j.access_token, refresh: j.refresh_token, expiresAt: j.expires_at });
  await db.put('connections', conn);
  return conn.access;
}

async function api(conn, path) {
  const t = await accessToken(conn);
  const r = await fetch((await relay()) + '/strava/api' + path, { headers: { Authorization: 'Bearer ' + t } });
  const usage = r.headers.get('x-readratelimit-usage');
  if (usage) await db.setSetting('stravaUsage', { usage, at: Date.now() });
  if (r.status === 429) throw new StravaError('Strava-Limit erreicht, später erneut versuchen.', 'ratelimit');
  if (!r.ok) throw new StravaError(`Strava ${r.status}`, 'other');
  return r.json();
}

const RUN = ['Run', 'TrailRun', 'VirtualRun'];

export function mapActivity(a) {
  return {
    id: 'strava-' + a.id, extId: a.id, source: 'strava',
    date: String(a.start_date_local).slice(0, 10), start: String(a.start_date_local).slice(0, 19),
    name: a.name, km: Math.round((a.distance || 0) / 10) / 100,
    movingSec: a.moving_time || 0, durSec: a.elapsed_time || 0,
    avgHr: a.average_heartrate || null, maxHr: a.max_heartrate || null, elev: a.total_elevation_gain || 0,
    type: a.sport_type || a.type,
  };
}

export async function fetchActivities(conn, afterEpoch, maxPages = 5) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const list = await api(conn, `/athlete/activities?after=${afterEpoch}&per_page=200&page=${page}`);
    out.push(...list.filter((a) => RUN.includes(a.sport_type || a.type)).map(mapActivity));
    if (list.length < 200) break;
  }
  return out;
}

const EFFORT_M = { '1K': 1000, '1 mile': 1609, '2 mile': 3219, '5K': 5000, '10K': 10000, '15K': 15000, '10 mile': 16093, '20K': 20000, 'Half-Marathon': 21097.5, '30K': 30000, Marathon: 42195 };

export async function fetchDetail(conn, extId) {
  const d = await api(conn, `/activities/${extId}?include_all_efforts=false`);
  return {
    efforts: (d.best_efforts || []).filter((e) => EFFORT_M[e.name]).map((e) => ({ name: e.name, meters: EFFORT_M[e.name], seconds: e.moving_time || e.elapsed_time, date: String(d.start_date_local).slice(0, 10) })),
    laps: (d.laps || []).map((l) => ({ km: (l.distance || 0) / 1000, sec: l.moving_time || l.elapsed_time || 0, avgHr: l.average_heartrate || null })),
    splits: (d.splits_metric || []).map((s) => ({ km: (s.distance || 0) / 1000, sec: s.moving_time || 0 })),
  };
}

// Für den Erstimport: Details nur für Kandidaten mit wahrscheinlichen Bestzeiten
export function pickEffortCandidates(acts, max = 25) {
  const fast = [...acts].filter((a) => a.km >= 3).sort((a, b) => a.movingSec / a.km - b.movingSec / b.km).slice(0, 15);
  const long = [...acts].sort((a, b) => b.km - a.km).slice(0, 10);
  const ids = new Set();
  return [...fast, ...long].filter((a) => !ids.has(a.id) && ids.add(a.id)).slice(0, max);
}
