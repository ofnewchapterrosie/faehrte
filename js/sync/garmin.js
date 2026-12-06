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

// Aktivitätsliste: Endpunkt aus Garmin Connect, über die Personal API noch zu verifizieren.
export async function fetchActivities(conn, startDate, limit = 100) {
  const end = isoDate();
  const list = (await api(conn, `/activitylist-service/activities/search/activities?startDate=${startDate}&endDate=${end}&start=0&limit=${limit}`)) || [];
  return list.filter((a) => RUN_TYPES.includes(a.activityType?.typeKey)).map((a) => ({
    id: 'garmin-' + a.activityId, extId: a.activityId, source: 'garmin',
    date: String(a.startTimeLocal).slice(0, 10), start: String(a.startTimeLocal).replace(' ', 'T'),
    name: a.activityName, km: Math.round((a.distance || 0) / 10) / 100,
    movingSec: Math.round(a.movingDuration || a.duration || 0), durSec: Math.round(a.duration || 0),
    avgHr: a.averageHR || null, maxHr: a.maxHR || null, elev: a.elevationGain || 0,
    type: a.activityType?.typeKey,
  }));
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
