// Leistungskreis: Dosierung, Zuordnung, Compliance, Pace-Anpassung, verpasste Einheiten, Testläufe.
import { addDays, diffDays, clamp, mean, round, weekday } from './util.js';
import { paces, vdotFromRace, riegel } from './vdot.js';
import { totals } from './library.js';

// ---------- Dosierung ----------
// level: 'dose' (Dosiert) oder 'recovery' (Erholung)
export function doseWorkout(w, level, vdot) {
  if (w.kind !== 'run') return w;
  const P = paces(vdot);
  const ePace = (P.E[0] + P.E[1]) / 2;
  const easySeg = (min, label = 'Sehr locker') => ({ zone: 'E', label, dur: min * 60, dist: Math.round((min * 60 / (P.E[1])) * 1000), pace: P.E[1], range: P.E });
  let segs;
  if (level === 'recovery') {
    segs = [easySeg(w.system === 'long' ? 45 : 25, w.system === 'long' ? 'Locker' : 'Sehr locker')];
  } else if (['vo2', 'speed', 'hills', 'fartlek', 'race', 'test'].includes(w.system)) {
    // ein Drittel weniger Wiederholungen, Pace bleibt
    const work = w.segments.filter((s) => / \d+\/\d+$/.test(s.label));
    const reps = work.length ? Number(work[0].label.match(/\/(\d+)$/)[1]) : 0;
    const keep = Math.max(1, Math.ceil(reps * 2 / 3));
    let seen = 0, cut = false;
    segs = [];
    for (const s of w.segments) {
      const m = s.label.match(/ (\d+)\/(\d+)$/);
      if (m) { seen = Number(m[1]); cut = seen > keep; if (!cut) segs.push({ ...s, label: s.label.replace(/\/\d+$/, `/${keep}`) }); continue; }
      if (s.zone === 'P' && (seen >= keep)) continue;
      segs.push(s);
    }
    if (!work.length) segs = w.segments.map((s) => (s.zone !== 'E' && s.zone !== 'P' ? { ...s, dur: Math.round(s.dur * 0.7), dist: Math.round(s.dist * 0.7) } : s));
  } else if (w.system === 'threshold') {
    segs = w.segments.map((s) => (s.zone === 'T' ? { ...s, dur: Math.round(s.dur * 0.7), dist: Math.round(s.dist * 0.7) } : s));
  } else if (w.system === 'long') {
    const target = w.km * 0.75;
    segs = [{ zone: 'E', label: 'Locker', dist: Math.round(target * 1000), dur: Math.round(target * ePace), pace: ePace, range: P.E }];
  } else {
    const hrNote = 'HF eine Zone tiefer';
    segs = w.segments.map((s) => ({ ...s, dur: Math.round(s.dur * 0.7), dist: Math.round(s.dist * 0.7), label: s.zone === 'E' ? `${s.label} · ${hrNote}` : s.label }));
  }
  const t = totals(segs);
  const title = level === 'recovery' ? (w.system === 'long' ? 'Locker 45 min' : 'Erholung 25 min') : dosedTitle(w, segs);
  return { ...w, segments: segs, dur: t.dur, km: t.km, title, dosed: level };
}

function dosedTitle(w, segs) {
  const m = w.title.match(/^(\d+) × (.*)$/);
  const reps = segs.filter((s) => / \d+\/\d+$/.test(s.label)).length;
  if (m && reps) return `${reps} × ${m[2]}`;
  if (w.system === 'long') return `Langer Lauf ${round(totals(segs).km, 0.5).toString().replace('.', ',')} km locker`;
  return `${w.title} (dosiert)`;
}

// ---------- Zuordnung & Compliance ----------
export function matchActivity(activity, workouts) {
  const runs = workouts.filter((w) => w.kind === 'run' && !w.activityId && w.status !== 'skipped');
  const same = runs.filter((w) => w.date === activity.date);
  if (same.length) return same[0];
  const near = runs.filter((w) => Math.abs(diffDays(w.date, activity.date)) === 1 && w.status !== 'done');
  if (!near.length) return null;
  // passender Typ: hart zu hart, locker zu locker
  const pace = activity.movingSec / (activity.km || 1);
  return near.sort((a, b) => Math.abs(a.dur / (a.km || 1) - pace) - Math.abs(b.dur / (b.km || 1) - pace))[0];
}

export function compliance(w, a, vdot) {
  const volPlanned = w.km || w.dur / 360;
  const vol = clamp((a.km || 0) / (volPlanned || 1), 0, 1.2);
  const volScore = vol >= 0.9 ? 1 : vol / 0.9;
  const plannedPace = w.dur / (w.km || 1);
  const actualPace = a.movingSec / (a.km || 1);
  let paceDelta = null, intScore = 1;
  const work = w.segments.filter((s) => !['E', 'P', 'K'].includes(s.zone));
  if (a.laps?.length && work.length) {
    // Arbeitsrunden: Laps, deren Pace nahe einer Zielpace liegt
    const targets = work.map((s) => s.pace);
    const fast = Math.min(...targets) * 0.85, slow = Math.max(...targets) * 1.12;
    const wl = a.laps.filter((l) => l.km > 0.15 && l.sec / l.km >= fast && l.sec / l.km <= slow);
    if (wl.length) {
      const lapPace = wl.reduce((s, l) => s + l.sec, 0) / wl.reduce((s, l) => s + l.km, 0);
      const tgt = mean(targets);
      paceDelta = (tgt - lapPace) / tgt; // positiv = schneller als geplant
    }
  } else if (work.length) {
    paceDelta = (plannedPace - actualPace) / plannedPace;
  }
  if (paceDelta != null && work.length) intScore = paceDelta >= -0.03 ? 1 : clamp(1 + (paceDelta + 0.03) * 8, 0, 1);
  else if (!work.length && a.avgHr && w.hrCap) intScore = a.avgHr <= w.hrCap ? 1 : clamp(1 - (a.avgHr - w.hrCap) / 15, 0, 1);
  return { score: Math.round((0.5 * volScore + 0.5 * intScore) * 100), paceDelta, volRatio: vol };
}

// ---------- Pace-Anpassung ----------
// records: abgeschlossene Qualitätseinheiten {date, paceDelta, rpe, hrOver}
export function paceAdjustment({ records, lastChange, today }) {
  if (lastChange && diffDays(lastChange, today) < 14) return null;
  const q = records.filter((r) => r.paceDelta != null).slice(-3);
  if (q.length < 3) return null;
  const up = q.every((r) => r.paceDelta > 0.02 && !r.hrOver && (r.rpe == null || r.rpe <= 7));
  const downCount = q.filter((r) => r.paceDelta < -0.03 || r.hrOver || (r.rpe != null && r.rpe >= 9)).length;
  if (up) return { delta: 0.5, reason: 'Die letzten 3 Qualitätseinheiten waren im Mittel mehr als 2 % schneller als geplant, bei passender Belastung.' };
  if (downCount >= 2) return { delta: -0.5, reason: 'Mehrere der letzten 3 Qualitätseinheiten lagen deutlich hinter dem Plan oder waren sehr hart.' };
  return null;
}

// ---------- Verpasste Einheiten ----------
export function daysWithoutTraining(activities, today) {
  const runs = activities.filter((a) => a.date <= today).map((a) => a.date).sort();
  if (!runs.length) return null;
  return diffDays(runs[runs.length - 1], today);
}

// Liefert Aktionen für vergangene, nicht erledigte Einheiten der laufenden Woche
export function handleMissed({ workouts, today }) {
  const actions = [];
  const past = workouts.filter((w) => w.kind === 'run' && w.date < today && w.status === 'planned');
  for (const w of past) {
    if (!w.hard) { actions.push({ type: 'missed', id: w.id }); continue; }
    const weekEnd = addDays(w.date, 6 - weekday(w.date));
    const hardDates = new Set(workouts.filter((x) => x.kind === 'run' && (x.hard || x.system === 'long') && x.id !== w.id).map((x) => x.date));
    let target = null;
    for (let d = today; d <= weekEnd; d = addDays(d, 1)) {
      const taken = workouts.some((x) => x.date === d && x.kind === 'run' && (x.hard || x.system === 'long'));
      if (taken) continue;
      if (hardDates.has(addDays(d, -1)) || hardDates.has(addDays(d, 1))) continue;
      target = d; break;
    }
    if (target) actions.push({ type: 'move', id: w.id, to: target, replaceEasyOn: target });
    else actions.push({ type: 'missed', id: w.id });
  }
  return actions;
}

export function reentryFactor(gapDays) {
  if (gapDays == null || gapDays < 3) return { factor: 1, mode: null };
  if (gapDays < 7) return { factor: 0.85, mode: 'short' };
  return { factor: 0.7, mode: 'reentry', easyDays: 3 };
}

// ---------- Testläufe ----------
export function evaluateTest({ activity, oldVdot, lthrGuess, tempC }) {
  const issues = [];
  let weight = 0.7;
  const km = activity.testKm || activity.km;
  const sec = activity.testSec || activity.movingSec;
  if (!km || km < 2.7) return { ok: false, issues: ['Testabschnitt kürzer als 2,7 km, Ergebnis nicht verwertbar.'] };
  const sec3k = Math.abs(km - 3) < 0.05 ? sec : riegel(sec, km * 1000, 3000);
  const splits = activity.splits || [];
  if (splits.length >= 2) {
    const half = Math.floor(splits.length / 2);
    const a = mean(splits.slice(0, half).map((s) => s.sec / s.km));
    const b = mean(splits.slice(half).map((s) => s.sec / s.km));
    if (b > a * 1.06) { weight = 0.5; issues.push('Zweite Hälfte mehr als 6 % langsamer: wahrscheinlich zu schnell gestartet.'); }
    const jumps = splits.some((s) => s.km > 0.3 && Math.abs(s.sec / s.km - (sec / km)) / (sec / km) > 0.25);
    if (jumps) issues.push('Auffällige Sprünge in den Splits, GPS prüfen.');
  }
  let exhausted = true;
  if (activity.avgHr && lthrGuess && activity.avgHr < lthrGuess * 0.95) { exhausted = false; issues.push('Herzfrequenz eher niedrig: Test vermutlich nicht ausgereizt.'); }
  let testVdot = vdotFromRace(3000, sec3k);
  if (tempC != null && tempC > 22) { testVdot += Math.min(1.5, (tempC - 22) * 0.15); issues.push(`Wärme (${Math.round(tempC)} °C) berücksichtigt.`); }
  let next = weight * testVdot + (1 - weight) * oldVdot;
  next = clamp(next, oldVdot - 3, oldVdot + 3);
  if (!exhausted && next < oldVdot) next = oldVdot;
  return { ok: true, testVdot: Math.round(testVdot * 10) / 10, newVdot: Math.round(next * 10) / 10, weight, exhausted, issues, sec3k };
}
