// Garmin Connect Personal API über den Relay. Endpunkte wie in Takt erprobt.
import { db } from '../db.js';
import { addDays, isoDate } from '../engine/util.js';

async function relay() { return (await db.setting('relayUrl')) || (await import('../config.js')).CONFIG.RELAY_URL; }

export class GarminError extends Error {}

export async function garminToken(conn, { force = false } = {}) {
  const now = Date.now() / 1000;
  if (!force && conn.token && conn.tokenExp > now + 600) return conn.token;
  const r = await fetch((await relay()) + '/garmin/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: conn.key }) });
  const t = (await r.text()).trim();
  if (!r.ok) throw new GarminError(r.status === 401 || r.status === 403 ? 'Garmin hat den Key abgelehnt. Ist er abgelaufen?' : `Garmin-Token fehlgeschlagen (${r.status})`);
  let exp = now + 3600;
  try { exp = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp || exp; } catch { /* eine Stunde */ }
  conn.token = t; conn.tokenExp = exp;
  await db.put('connections', conn);
  return t;
}

async function api(conn, path) {
  for (let i = 0; i < 2; i++) {
    const t = await garminToken(conn, { force: i > 0 });
    const r = await fetch((await relay()) + '/garmin/api' + path, { headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401 && i === 0) continue;
    if (!r.ok) throw new GarminError(`${path.split('?')[0].split('/')[1]} ${r.status}`);
    const text = await r.text();
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  }
  return null;
}

const hhmm = (ms) => (ms ? new Date(ms).toISOString().slice(11, 16) : null);
const sleepFinal = (d) => !!d && d.sleepTimeSeconds > 0 && (String(d.sleepWindowConfirmationType || '').includes('final') || Date.now() - (d.sleepEndTimestampGMT || 0) > 45 * 60000);

export async function fetchWellness(conn, days = 3) {
  const end = isoDate();
  return fetchWellnessBetween(conn, addDays(end, -(days - 1)), end);
}

export async function fetchWellnessBetween(conn, start, end) {
  const sleep = (await api(conn, `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${start}&endDate=${end}`)) || [];
  const hrv = ((await api(conn, `/hrv-service/hrv/daily/${start}/${end}`)) || {}).hrvSummaries || [];
  const daily = ((await api(conn, `/usersummary-service/v2/dailysummaries?startDate=${start}&endDate=${end}`)) || {}).data || [];
  let bb = [];
  try { bb = (await api(conn, `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${start}&endDate=${end}`)) || []; } catch { /* optional */ }
  const by = (arr, f) => Object.fromEntries((arr || []).filter((x) => x && x[f]).map((x) => [x[f], x]));
  const S = by(sleep, 'calendarDate'), H = by(hrv, 'calendarDate'), D = by(daily, 'calendarDate'), B = by(bb, 'date');
  const rows = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const s = S[d], h = H[d], dy = D[d], b = B[d];
    const fin = sleepFinal(s);
    const row = { date: d, source: 'garmin', fetchedAt: new Date().toISOString(), sleepFinal: fin };
    if (h) { row.hrv = h.lastNightAvg ?? null; row.hrvStatus = h.status ?? null; }
    if (dy) { row.rhr = dy.heartRate?.restingValue ?? null; row.stress = dy.stress?.averageStressLevel ?? dy.averageStressLevel ?? null; }
    if (fin) {
      row.sleepSec = s.sleepTimeSeconds; row.sleepScore = s.sleepScores?.overall?.value ?? null;
      row.deepSec = s.deepSleepSeconds ?? null; row.remSec = s.remSleepSeconds ?? null; row.lightSec = s.lightSleepSeconds ?? null; row.awakeSec = s.awakeSleepSeconds ?? null;
      row.bed = hhmm(s.sleepStartTimestampLocal); row.wake = hhmm(s.sleepEndTimestampLocal);
    }
    const vals = (b && b.bodyBatteryValuesArray) || [];
    if (vals.length) row.bodyBattery = Math.max(...vals.map((v) => v[1]));
    else if (dy?.bodyBattery?.maxValue) row.bodyBattery = dy.bodyBattery.maxValue;
    if (Object.keys(row).length > 4) rows.push(row);
  }
  return rows;
}

const RUN_TYPES = ['running', 'trail_running', 'treadmill_running', 'track_running', 'street_running', 'indoor_running', 'virtual_run', 'ultra_run'];

// Aktivitätsliste der Personal API (laut Garmin: Activity Data als JSON und .FIT).
// Pfad wie in Garmin Connect; mehrere Seiten für die Jahreshistorie.
const FAST = { fastestSplit_1000: ['1K', 1000], fastestSplit_1609: ['1 mile', 1609], fastestSplit_5000: ['5K', 5000], fastestSplit_10000: ['10K', 10000], fastestSplit_21098: ['Half-Marathon', 21097.5], fastestSplit_42195: ['Marathon', 42195] };

export async function fetchActivities(conn, startDate, maxPages = 6) {
  const end = isoDate();
  const out = [];
  for (let page = 0; page < maxPages; page++) {
    const list = (await api(conn, `/activitylist-service/activities/search/activities?startDate=${startDate}&endDate=${end}&start=${page * 100}&limit=100`)) || [];
    out.push(...list.filter((a) => RUN_TYPES.includes(a.activityType?.typeKey)).map(mapActivity));
    if (list.length < 100) break;
  }
  return out;
}

function mapActivity(a) {
  const fast = {};
  for (const [k, [name, m]] of Object.entries(FAST)) if (a[k] > 0) fast[name] = { meters: m, seconds: Math.round(a[k]) };
  return {
    id: 'garmin-' + a.activityId, extId: a.activityId, source: 'garmin',
    date: String(a.startTimeLocal).slice(0, 10), start: String(a.startTimeLocal).replace(' ', 'T'),
    name: a.activityName, km: Math.round((a.distance || 0) / 10) / 100,
    movingSec: Math.round(a.movingDuration || a.duration || 0), durSec: Math.round(a.duration || 0),
    avgHr: a.averageHR || null, maxHr: a.maxHR || null, elev: a.elevationGain || 0,
    type: a.activityType?.typeKey, fast: Object.keys(fast).length ? fast : null,
  };
}

const RACE = [['5K', 5000], ['10K', 10000], ['Half-Marathon', 21097.5], ['Marathon', 42195]];

// Bestzeiten: Garmins schnellste Abschnitte je Lauf, sonst ganze Läufe nahe einer Standarddistanz
export function effortsFromActivities(acts) {
  const out = [];
  for (const a of acts) {
    if (a.dupOf) continue;
    if (a.fast) for (const [name, e] of Object.entries(a.fast)) out.push({ name, meters: e.meters, seconds: e.seconds, date: a.date });
    else for (const [name, m] of RACE) {
      const ratio = (a.km * 1000) / m;
      if (ratio >= 0.99 && ratio <= 1.03) out.push({ name, meters: m, seconds: Math.round(a.movingSec / ratio), date: a.date });
    }
  }
  return out;
}

// Rückfall: aus den Kilometer-Splits der schnellsten Läufe die beste 5- und 10-km-Strecke suchen
export async function fetchLapEfforts(conn, acts, max = 12) {
  const cands = acts.filter((a) => !a.dupOf && a.km >= 5 && a.date >= addDays(isoDate(), -365)).sort((a, b) => a.movingSec / a.km - b.movingSec / b.km).slice(0, max);
  const out = [];
  for (const a of cands) {
    let laps;
    try { laps = await fetchLaps(conn, a.extId); } catch { continue; }
    for (const [name, m] of [['5K', 5000], ['10K', 10000]]) {
      const best = bestWindow(laps, m / 1000);
      if (best) out.push({ name, meters: m, seconds: Math.round(best), date: a.date });
    }
  }
  return out;
}

export function bestWindow(laps, km) {
  let best = null;
  for (let i = 0; i < laps.length; i++) {
    let d = 0, t = 0;
    for (let j = i; j < laps.length; j++) {
      d += laps[j].km; t += laps[j].sec;
      if (d >= km * 0.995) { const sec = t * (km / d); if (d <= km * 1.1 && (!best || sec < best)) best = sec; break; }
    }
  }
  return best;
}

export async function fetchLaps(conn, extId) {
  const r = await api(conn, `/activity-service/activity/${extId}/splits`);
  return ((r && r.lapDTOs) || []).map((l) => ({ km: (l.distance || 0) / 1000, sec: l.movingDuration || l.duration || 0, avgHr: l.averageHR || null }));
}

export async function testGarmin(conn) {
  await garminToken(conn, { force: true });
  const rows = await fetchWellness(conn, 2);
  return rows[rows.length - 1] || rows[0] || null;
}
