// Koordinator: lädt den Zustand, synchronisiert, lässt die Engine laufen und schreibt Entscheidungen ins Log.
import { db } from './db.js';
import { isoDate, addDays, diffDays, mondayOf, weekday, mean, sum } from './engine/util.js';
import { bestVdot, paces } from './engine/vdot.js';
import { createPlan, buildWeek, weekIndexFor, validateWeek } from './engine/plan.js';
import { computeReadiness, loadRatio } from './engine/readiness.js';
import { doseWorkout, matchActivity, compliance, paceAdjustment, handleMissed, daysWithoutTraining, reentryFactor, evaluateTest } from './engine/adapt.js';
import * as garmin from './sync/garmin.js';
import * as strava from './sync/strava.js';
import { mergeActivities, primary } from './sync/merge.js';

export const S = { pendingTest: null, profile: null, plan: null, workouts: [], activities: [], wellness: [], checkins: {}, readiness: {}, fitness: [], conns: {}, syncing: false, lastSync: null, syncMsg: '' };

export async function loadAll() {
  S.profile = await db.get('profile', 'me');
  const plans = await db.all('plan');
  S.plan = plans.find((p) => p.status !== 'ended') || null;
  S.workouts = (await db.all('workouts')).filter((w) => !S.plan || w.planId === S.plan.id).sort((a, b) => (a.date < b.date ? -1 : 1));
  S.activities = (await db.all('activities')).sort((a, b) => (a.date < b.date ? -1 : 1));
  S.wellness = (await db.all('wellness')).sort((a, b) => (a.date < b.date ? -1 : 1));
  S.checkins = Object.fromEntries((await db.all('checkins')).map((c) => [c.date, c]));
  S.readiness = Object.fromEntries((await db.all('readiness')).map((r) => [r.date, r]));
  S.fitness = (await db.all('fitness')).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  S.conns = Object.fromEntries((await db.all('connections')).map((c) => [c.id, c]));
  S.lastSync = await db.setting('lastSync');
  S.pendingTest = await db.setting('pendingTest');
  S.lastBackup = await db.setting('lastBackup');
  return S;
}

export const today = () => isoDate();
export const runs = () => primary(S.activities);
export function currentVdot() { return S.fitness.length ? S.fitness[S.fitness.length - 1].vdot : S.profile?.vdot || 40; }
export function currentPaces() { return paces(currentVdot()); }

export async function addFitness(vdot, source, note, date = today()) {
  const e = { id: `${date}-${Date.now()}`, date, vdot: Math.round(vdot * 10) / 10, source, note };
  await db.put('fitness', e);
  S.fitness.push(e);
  return e;
}

async function log(rule, text, data) { await db.log(rule, text, data); }

// ---------------- Historie für Onboarding ----------------
export function analyzeHistory(acts, efforts, t = today()) {
  const r = primary(acts).filter((a) => a.date > addDays(t, -365));
  const kmIn = (from) => sum(r.filter((a) => a.date > addDays(t, -from)).map((a) => a.km));
  const weeks12 = [];
  for (let i = 0; i < 12; i++) {
    const end = addDays(t, -7 * i), start = addDays(end, -7);
    weeks12.push(sum(r.filter((a) => a.date > start && a.date <= end).map((a) => a.km)));
  }
  const longest8 = Math.max(0, ...r.filter((a) => a.date > addDays(t, -56)).map((a) => a.km));
  const runs4 = r.filter((a) => a.date > addDays(t, -28)).length;
  const best = {};
  for (const e of efforts) if (!best[e.name] || e.seconds < best[e.name].seconds) best[e.name] = e;
  const vb = bestVdot(Object.values(best), t);
  return {
    avg4: Math.round(kmIn(28) / 4 * 10) / 10, avg12: Math.round(kmIn(84) / 12 * 10) / 10,
    max12: Math.round(Math.max(0, ...weeks12) * 10) / 10, longest8: Math.round(longest8 * 10) / 10,
    runsPerWeek: Math.round(runs4 / 4 * 10) / 10, best: Object.values(best).sort((a, b) => a.meters - b.meters),
    vdot: vb?.vdot || null, vdotFrom: vb?.from || null, needTest: !vb || diffDays(vb.from.date, t) > 84,
  };
}

// ---------------- Sync ----------------
export async function sync({ force = false, initial = false, onProgress = () => {} } = {}) {
  if (S.syncing) return;
  const last = await db.setting('lastSync');
  if (!force && last && Date.now() - last < 5 * 60000) return { skipped: true };
  S.syncing = true;
  const msgs = [];
  try {
    const g = S.conns.garmin, s = S.conns.strava;
    let incoming = [];
    if (g?.key) {
      try {
        onProgress('Garmin: Gesundheitsdaten');
        const t = today();
        if (initial || S.wellness.length < 14) {
          await saveWellness(await garmin.fetchWellnessBetween(g, addDays(t, -27), t));
          await saveWellness(await garmin.fetchWellnessBetween(g, addDays(t, -55), addDays(t, -28)));
        } else {
          const lastDate = S.wellness[S.wellness.length - 1]?.date || addDays(t, -3);
          const days = Math.min(28, Math.max(3, diffDays(lastDate, t) + 2));
          await saveWellness(await garmin.fetchWellness(g, days));
        }
      } catch (e) { msgs.push('Garmin Gesundheit: ' + e.message); }
      try {
        onProgress('Garmin: Läufe');
        const since = g.actSince || addDays(today(), initial ? -365 : -30);
        const list = await garmin.fetchActivities(g, since, initial ? 200 : 50);
        incoming.push(...list);
        g.actSince = addDays(today(), -3); g.activitiesOk = true;
        await db.put('connections', g);
      } catch (e) { g.activitiesOk = false; await db.put('connections', g); msgs.push('Garmin-Läufe nicht verfügbar, Strava liefert sie'); }
    }
    if (s?.access || s?.refresh) {
      try {
        onProgress('Strava: Läufe');
        const after = s.lastActivityEpoch || Math.floor(Date.now() / 1000) - 365 * 86400;
        const list = await strava.fetchActivities(s, after);
        incoming.push(...list);
        const maxStart = Math.max(after, ...list.map((a) => Math.floor(new Date(a.start).getTime() / 1000) - 86400));
        s.lastActivityEpoch = maxStart;
        await db.put('connections', s);
      } catch (e) { msgs.push('Strava: ' + (e.code === 'ratelimit' ? e.message : e.message)); }
    }
    if (incoming.length) {
      const merged = mergeActivities(S.activities, incoming);
      await db.putMany('activities', merged);
      S.activities = merged.sort((a, b) => (a.date < b.date ? -1 : 1));
    }
    await db.setSetting('lastSync', Date.now());
    S.lastSync = Date.now();
    onProgress('Plan aktualisieren');
    await runEngine();
  } finally {
    S.syncing = false;
    S.syncMsg = msgs.join(' · ');
  }
  return { msgs };
}

async function saveWellness(rows) {
  if (!rows?.length) return;
  const map = Object.fromEntries(S.wellness.map((w) => [w.date, w]));
  for (const r of rows) map[r.date] = { ...(map[r.date] || {}), ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null)) };
  const list = Object.values(map).sort((a, b) => (a.date < b.date ? -1 : 1));
  await db.putMany('wellness', rows.map((r) => map[r.date]));
  S.wellness = list;
}

// ---------------- Engine ----------------
export async function runEngine() {
  const t = today();
  if (S.plan && S.plan.status === 'active') {
    await processActivities();
    await processMissed(t);
    await checkReentry(t);
    await checkPaceAdjust(t);
    await ensureWeeks(t);
    await extendFitPlan(t);
  }
  await computeToday(t);
  await backfillReadiness(t);
}

// Readiness der letzten 30 Tage aus vorhandenen Garmin-Daten nachrechnen (ohne Check-in, ohne Wahl)
async function backfillReadiness(t) {
  const rows = [];
  for (let i = 1; i <= 30; i++) {
    const d = addDays(t, -i);
    if (S.readiness[d] || !S.wellness.some((w) => w.date === d)) continue;
    const r = computeReadiness({ today: d, wellness: S.wellness, checkin: S.checkins[d], yesterdayCheckin: S.checkins[addDays(d, -1)], activities: runs(), profile: S.profile || {} });
    if (r.score == null) continue;
    const row = { ...r, choice: null, backfilled: true };
    S.readiness[d] = row; rows.push(row);
  }
  if (rows.length) await db.putMany('readiness', rows);
}

function recentFor(date) {
  return S.workouts.filter((w) => w.kind === 'run' && w.date >= addDays(date, -14) && w.date < addDays(date, 7)).map((w) => ({ templateId: w.templateId, date: w.date }));
}

function weekFactor(t) {
  let f = 1;
  const lr = loadRatio(runs(), t, S.profile || {});
  if (lr.ratio && lr.ratio > 1.3) f *= 0.85;
  if (S.plan.reentry && t <= S.plan.reentry.until) f *= S.plan.reentry.factor;
  return f;
}

export async function ensureWeeks(t = today()) {
  const plan = S.plan;
  const wi = Math.max(0, weekIndexFor(plan, t < plan.startDate ? plan.startDate : t));
  for (const i of [wi, wi + 1]) {
    if (i < 0 || i >= plan.weeks.length) continue;
    if (S.workouts.some((w) => w.week === i)) continue;
    const ctx = { vdot: currentVdot(), recent: recentFor(plan.weeks[i].monday), factor: weekFactor(t), from: i === wi ? t : null };
    if (S.plan.reentry && plan.weeks[i].monday <= S.plan.reentry.until) ctx.noQuality = false;
    const ws = buildWeek(plan, i, ctx);
    await saveWorkouts(ws);
    await log('week', `Woche ${i + 1} erstellt: ${ws.filter((w) => w.kind === 'run').length} Läufe, ${ws.reduce((s, w) => s + w.km, 0).toFixed(1)} km, ${plan.weeks[i].phase}.`, { week: i, factor: ctx.factor });
  }
}

async function saveWorkouts(ws) {
  if (!ws.length) return;
  await db.putMany('workouts', ws);
  const ids = new Set(ws.map((w) => w.id));
  S.workouts = [...S.workouts.filter((w) => !ids.has(w.id)), ...ws].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Zukünftige, unangetastete Einheiten ab `from` neu bauen (z. B. nach VDOT-Änderung)
export async function regenerateFrom(from, reason, extra = {}) {
  const plan = S.plan;
  const wi = weekIndexFor(plan, from);
  if (wi < 0) return;
  const drop = S.workouts.filter((w) => w.date >= from && w.status === 'planned' && !w.choice && !w.movedByUser);
  await db.delMany('workouts', drop.map((w) => w.id));
  const dropIds = new Set(drop.map((w) => w.id));
  S.workouts = S.workouts.filter((w) => !dropIds.has(w.id));
  const keepDates = new Set(S.workouts.filter((w) => w.date >= from && w.kind === 'run').map((w) => w.date));
  for (const i of [wi, wi + 1]) {
    if (i >= plan.weeks.length) continue;
    const ctx = { vdot: currentVdot(), recent: recentFor(plan.weeks[i].monday), factor: weekFactor(from), from: i === wi ? from : null, ...extra };
    const ws = buildWeek(plan, i, ctx).filter((w) => !(w.kind === 'run' && keepDates.has(w.date)) && !S.workouts.some((x) => x.id === w.id));
    await saveWorkouts(ws);
  }
  await log('regenerate', `Plan ab ${from} neu berechnet: ${reason}`, { from });
}

async function processActivities() {
  const plan = S.plan;
  const fresh = runs().filter((a) => a.date >= plan.startDate && !a.workoutId && !a.extra);
  for (const a of fresh) {
    const w = matchActivity(a, S.workouts.filter((x) => x.date <= today()));
    if (!w) { a.extra = true; await db.put('activities', a); continue; }
    if (w.hard && !a.laps) {
      try {
        if (a.source === 'garmin' && S.conns.garmin?.key) a.laps = await garmin.fetchLaps(S.conns.garmin, a.extId);
        else if (a.source === 'strava' && S.conns.strava) { const d = await strava.fetchDetail(S.conns.strava, a.extId); a.laps = d.laps; a.splits = d.splits; }
      } catch { /* ohne Laps bewerten */ }
    }
    const c = compliance(w, a, currentVdot());
    Object.assign(w, { status: 'done', activityId: a.id, compliance: c.score, paceDelta: c.paceDelta, doneKm: a.km, doneSec: a.movingSec, doneHr: a.avgHr });
    a.workoutId = w.id;
    await db.put('workouts', w); await db.put('activities', a);
    await log('match', `${a.date}: ${a.km.toFixed(1).replace('.', ',')} km zugeordnet zu „${w.title}“, Compliance ${c.score} %.`, { workout: w.id, activity: a.id });
    if (w.templateId === 'test_3k') {
      const testAct = { ...a, testKm: a.km >= 2.9 && a.km <= 3.3 ? a.km : null };
      const work = (a.laps || []).filter((l) => l.km >= 2.7 && l.km <= 3.3);
      if (work.length) { testAct.testKm = work[0].km; testAct.testSec = work[0].sec; }
      else if (a.km > 3.3) { const fast = (a.splits || []).slice().sort((x, y) => x.sec / x.km - y.sec / y.km).slice(0, 3); if (fast.length === 3) { testAct.testKm = 3; testAct.testSec = sum(fast.map((x) => x.sec / x.km)); } }
      const res = evaluateTest({ activity: testAct, oldVdot: currentVdot(), lthrGuess: S.profile?.lthr || (S.profile?.maxHr ? S.profile.maxHr * 0.88 : null) });
      S.pendingTest = { ...res, workoutId: w.id, date: a.date, oldVdot: currentVdot() };
      await db.setSetting('pendingTest', S.pendingTest);
    }
  }
}

async function processMissed(t) {
  const wi = weekIndexFor(S.plan, t);
  const weekWs = S.workouts.filter((w) => w.week === wi);
  const actions = handleMissed({ workouts: weekWs, today: t });
  for (const act of actions) {
    const w = S.workouts.find((x) => x.id === act.id);
    if (!w) continue;
    if (act.type === 'missed') { w.status = 'missed'; await db.put('workouts', w); await log('missed', `${w.date}: „${w.title}“ verpasst.`); continue; }
    const easy = S.workouts.find((x) => x.date === act.to && x.kind === 'run' && x.status === 'planned' && !x.hard);
    if (easy) { easy.status = 'replaced'; await db.put('workouts', easy); }
    const moved = { ...w, id: `${act.to}-${w.templateId}`, date: act.to, movedFrom: w.date };
    w.status = 'moved'; await db.put('workouts', w);
    await saveWorkouts([moved]);
    await log('move', `„${w.title}“ von ${w.date} auf ${act.to} verschoben, weil die Einheit verpasst wurde.`);
  }
}

async function checkReentry(t) {
  const gap = daysWithoutTraining(runs(), t);
  if (gap == null || gap < 3) return;
  const key = `${t}:${gap >= 7 ? 'long' : 'short'}`;
  if (S.plan.reentryKey && S.plan.reentryKey.split(':')[1] === key.split(':')[1] && diffDays(S.plan.reentryKey.split(':')[0], t) < gap) return;
  const rf = reentryFactor(gap);
  S.plan.reentryKey = key;
  S.plan.reentry = { from: t, until: addDays(t, rf.mode === 'reentry' ? 9 : 6), factor: rf.factor, easyUntil: rf.easyDays ? addDays(t, rf.easyDays - 1) : null };
  await db.put('plan', S.plan);
  await regenerateFrom(t, rf.mode === 'reentry' ? `${gap} Tage ohne Training: Wiedereinstieg mit 70 % Volumen, erste 3 Tage nur locker.` : `${gap} Tage ohne Training: Rest der Woche mit 85 % Volumen.`, rf.easyDays ? { noQualityUntil: S.plan.reentry.easyUntil } : {});
  if (rf.easyDays) {
    for (const w of S.workouts.filter((x) => x.date >= t && x.date <= S.plan.reentry.easyUntil && x.hard && x.status === 'planned')) {
      const easy = doseWorkout(w, 'recovery', currentVdot());
      Object.assign(w, { ...easy, title: 'Locker (Wiedereinstieg)', hard: false, system: 'easy' });
      await db.put('workouts', w);
    }
  }
}

async function checkPaceAdjust(t) {
  const records = S.workouts.filter((w) => w.status === 'done' && w.hard && !['test_3k', 'race'].includes(w.templateId) && w.paceDelta != null)
    .map((w) => { const a = S.activities.find((x) => x.id === w.activityId); return { date: w.date, paceDelta: w.paceDelta, rpe: a?.rpe ?? null, hrOver: false }; });
  const lastChange = [...S.fitness].reverse().find((f) => f.source !== 'start')?.date;
  const adj = paceAdjustment({ records: records.filter((r) => !lastChange || r.date > lastChange), lastChange, today: t });
  if (!adj) return;
  const nv = currentVdot() + adj.delta;
  await addFitness(nv, 'anpassung', adj.reason, t);
  await log('pace', `VDOT ${adj.delta > 0 ? '+' : ''}${String(adj.delta).replace('.', ',')} auf ${nv.toFixed(1).replace('.', ',')}: ${adj.reason}`);
  await regenerateFrom(addDays(t, 1), 'neue Paces nach Pace-Analyse');
}

async function extendFitPlan(t) {
  const plan = S.plan;
  if (plan.goal.distance !== 'fit') return;
  const wi = weekIndexFor(plan, t);
  if (wi >= 0 && wi < plan.weeks.length - 2) return;
  await replan(t, 'Fit-bleiben-Block verlängert');
}

// ---------------- Tageskreis ----------------
export async function computeToday(t = today()) {
  const r = computeReadiness({ today: t, wellness: S.wellness, checkin: S.checkins[t], yesterdayCheckin: S.checkins[addDays(t, -1)], activities: runs(), profile: S.profile || {} });
  const old = S.readiness[t];
  const merged = { ...r, choice: old?.choice || null };
  S.readiness[t] = merged;
  await db.put('readiness', merged);
  return merged;
}

export async function saveCheckin(c) {
  const t = today();
  S.checkins[t] = { ...c, date: t };
  await db.put('checkins', S.checkins[t]);
  return computeToday(t);
}

export function todayWorkout(t = today()) {
  return S.workouts.find((w) => w.date === t && w.kind === 'run' && !['moved', 'replaced'].includes(w.status));
}

// Wahl des Nutzers: 'plan' | 'dose' | 'recovery'
export async function choose(workoutId, choice) {
  const w = S.workouts.find((x) => x.id === workoutId);
  if (!w || w.status === 'done') return;
  const original = w.original || { segments: w.segments, dur: w.dur, km: w.km, title: w.title };
  let next;
  if (choice === 'plan') next = { ...w, ...original, dosed: null };
  else next = { ...doseWorkout({ ...w, ...original }, choice, currentVdot()) };
  next.original = original; next.choice = choice;
  Object.assign(w, next);
  await db.put('workouts', w);
  const r = S.readiness[today()];
  if (r) { r.choice = choice; await db.put('readiness', r); }
  await log('choice', `${w.date}: ${choice === 'plan' ? 'wie geplant' : choice === 'dose' ? 'dosiert' : 'Erholung'} gewählt (Readiness ${r?.score ?? '–'}).`, { workout: w.id, readiness: r?.score });
}

export function dosedPreview(w, level) { return doseWorkout(w.original ? { ...w, ...w.original } : w, level, currentVdot()); }

// ---------------- Manuelle Eingriffe ----------------
export function previewMove(id, toDate) {
  const w = S.workouts.find((x) => x.id === id);
  const week = S.workouts.filter((x) => x.week === w.week && !['moved', 'replaced', 'missed'].includes(x.status));
  const other = week.find((x) => x.date === toDate && x.kind === w.kind && x.id !== id);
  const sim = week.map((x) => (x.id === id ? { ...x, date: toDate } : other && x.id === other.id ? { ...x, date: w.date } : x));
  return { issues: validateWeek(sim), swapWith: other || null };
}

export async function moveWorkout(id, toDate) {
  const w = S.workouts.find((x) => x.id === id);
  const { swapWith } = previewMove(id, toDate);
  if (swapWith) { swapWith.date = w.date; swapWith.movedByUser = true; await db.put('workouts', swapWith); }
  const from = w.date;
  w.date = toDate; w.movedByUser = true;
  await db.put('workouts', w);
  S.workouts.sort((a, b) => (a.date < b.date ? -1 : 1));
  await log('usermove', `„${w.title}“ von ${from} auf ${toDate} verschoben${swapWith ? ` (getauscht mit „${swapWith.title}“)` : ''}.`);
}

export async function shortenToday(id, minutes) {
  const w = S.workouts.find((x) => x.id === id);
  const original = w.original || { segments: w.segments, dur: w.dur, km: w.km, title: w.title };
  const ratio = Math.min(1, (minutes * 60) / original.dur);
  const d = doseWorkout({ ...w, ...original }, 'dose', currentVdot());
  const pick = ratio < 0.75 ? d : { ...w, ...original };
  Object.assign(w, pick, { original, choice: 'short', title: `${pick.title} · ${minutes} min` });
  await db.put('workouts', w);
  await log('short', `${w.date}: auf ${minutes} min verkürzt.`);
}

export async function skipWorkout(id) {
  const w = S.workouts.find((x) => x.id === id);
  w.status = 'skipped';
  await db.put('workouts', w);
  await log('skip', `${w.date}: „${w.title}“ ausgelassen.`);
}

export async function saveFeedback(activityId, fb) {
  const a = S.activities.find((x) => x.id === activityId);
  if (!a) return;
  Object.assign(a, fb);
  await db.put('activities', a);
}

export async function confirmTest(accept) {
  const p = await db.setting('pendingTest');
  if (!p) return;
  if (accept && p.ok) {
    await addFitness(p.newVdot, 'test', `3-km-Test am ${p.date}: Test-VDOT ${p.testVdot}`, p.date);
    await log('test', `Testlauf übernommen: VDOT ${p.oldVdot} → ${p.newVdot}.`);
    await regenerateFrom(addDays(today(), 1), 'neue Paces nach Testlauf');
  } else await log('test', 'Testergebnis verworfen.');
  await db.setSetting('pendingTest', null);
  S.pendingTest = null;
}

// ---------------- Planverwaltung ----------------
export async function startPlan({ goal, days, injured }) {
  const t = today();
  const hist = S.profile.history || {};
  const old = S.plan;
  if (old) { old.status = 'ended'; await db.put('plan', old); }
  const plan = createPlan({ id: `plan-${t}-${goal.distance}-${Date.now() % 100000}`, startDate: t, goal, days, history: hist, injured, vdot: currentVdot() });
  await db.put('plan', plan);
  S.plan = plan; S.workouts = [];
  await log('plan', `Neuer Plan: ${goal.distance}, ${plan.weeks.length} Wochen, VDOT ${currentVdot()}.`);
  await ensureWeeks(t);
  return plan;
}

export async function replan(t, reason) {
  const hist = { ...(S.profile.history || {}), ...analyzeHistory(S.activities, [], t), needTest: false };
  const old = S.plan;
  const goal = old.goal.distance === 'fit' ? old.goal : old.goal;
  old.status = 'ended'; await db.put('plan', old);
  const future = S.workouts.filter((w) => w.date >= t && w.status === 'planned');
  await db.delMany('workouts', future.map((w) => w.id));
  const plan = createPlan({ id: `plan-${t}-${goal.distance}-${Date.now() % 100000}`, startDate: t, goal, days: old.days, history: hist, injured: false, vdot: currentVdot() });
  plan.reentry = old.reentry;
  await db.put('plan', plan);
  S.plan = plan; S.workouts = [];
  await log('plan', `Plan neu berechnet: ${reason}.`);
  await ensureWeeks(t);
}

export async function pausePlan() {
  S.plan.status = 'paused'; S.plan.pausedAt = today();
  await db.put('plan', S.plan);
  const future = S.workouts.filter((w) => w.date >= today() && w.status === 'planned');
  await db.delMany('workouts', future.map((w) => w.id));
  const ids = new Set(future.map((w) => w.id));
  S.workouts = S.workouts.filter((w) => !ids.has(w.id));
  await log('pause', 'Plan pausiert.');
}

export async function resumePlan() {
  const gap = diffDays(S.plan.pausedAt, today());
  const rf = reentryFactor(Math.max(gap, 7));
  S.plan.status = 'active';
  S.plan.reentry = { from: today(), until: addDays(today(), 9), factor: rf.factor, easyUntil: addDays(today(), 2) };
  await db.put('plan', S.plan);
  await replan(today(), `Fortsetzung nach ${gap} Tagen Pause, Wiedereinstieg mit 70 % Volumen`);
}

export async function engineLog(days = 30) {
  const all = await db.all('engineLog');
  const from = new Date(Date.now() - days * 86400000).toISOString();
  return all.filter((e) => e.at >= from).reverse();
}

export function weekSummary(weekIdx) {
  const ws = S.workouts.filter((w) => w.week === weekIdx && w.kind === 'run' && !['moved', 'replaced'].includes(w.status));
  const planned = sum(ws.map((w) => w.km));
  const done = sum(ws.filter((w) => w.status === 'done').map((w) => w.doneKm || w.km));
  const hardSec = sum(ws.map((w) => sum(w.segments.filter((s) => !['E', 'P'].includes(s.zone)).map((s) => s.dur))));
  const allSec = sum(ws.map((w) => w.dur));
  const comp = ws.filter((w) => w.status === 'done' && w.compliance != null).map((w) => w.compliance);
  const dosed = ws.filter((w) => w.choice === 'dose' || w.choice === 'recovery').length;
  return { planned, done, hardShare: allSec ? hardSec / allSec : 0, compliance: comp.length ? Math.round(mean(comp)) : null, dosed, count: ws.length, doneCount: ws.filter((w) => w.status === 'done').length };
}
