// Planerstellung: stabiles Gerüst (Phasen, Wochenvolumen) + Detailwochen aus der Bibliothek.
import { addDays, diffDays, mondayOf, weekday, clamp, round, seeded, hashStr } from './util.js';
import { paces, DIST, DIST_LABEL, mid } from './vdot.js';
import { byId, expand, totals, pickTemplate, pickLong, SLOT_SYSTEMS } from './library.js';

export const MIN_WEEKS = { '5k': 6, '10k': 8, hm: 10, m: 14, fit: 4 };
const TAPER = { '5k': 1, '10k': 1, hm: 2, m: 3, fit: 0 };
const PEAK = { '5k': 38, '10k': 46, hm: 54, m: 68, fit: 36 };
const LONG_CAP = { '5k': 16, '10k': 20, hm: 22, m: 32, fit: 18 };
const RACE_ZONE = { '5k': 'P5k', '10k': 'P10k', hm: 'Phm', m: 'Pm', fit: 'T' };
export const PHASE_LABEL = { base: 'Basis', build: 'Aufbau', spec: 'Spezifisch', taper: 'Taper' };

export function planWeeks(startDate, goal) {
  if (goal.distance === 'fit' || !goal.raceDate) return goal.weeks || 12;
  return Math.max(1, diffDays(mondayOf(startDate), mondayOf(goal.raceDate)) / 7 + 1);
}

export function checkGoal({ startDate, goal, days, history }) {
  const warnings = [];
  const n = planWeeks(startDate, goal);
  if (goal.distance !== 'fit' && n < MIN_WEEKS[goal.distance]) warnings.push({ code: 'short', text: `Bis zum Rennen sind es ${n} Wochen, empfohlen sind mindestens ${MIN_WEEKS[goal.distance]}. Der Plan wird verkürzt, Ziel: gut ankommen.` });
  if (goal.distance === 'm' && days.run.length < 4) warnings.push({ code: 'days', text: 'Für einen Marathon empfehlen sich mindestens 4 Lauftage.' });
  if ((goal.distance === 'hm' || goal.distance === 'm') && (history.avg4 || 0) < 15) warnings.push({ code: 'basefirst', text: 'Dein aktuelles Wochenvolumen liegt unter 15 km. Der Plan beginnt mit einer längeren Basisphase.' });
  return { weeks: n, warnings };
}

// Gerüst: eine Zeile pro Woche
export function buildSkeleton({ startDate, goal, days, history, injured }) {
  const d = goal.distance;
  const N = planWeeks(startDate, goal);
  const T = d === 'm' && N < 10 ? 2 : Math.min(TAPER[d], Math.max(0, N - 2));
  const R = N - T;
  let spec = Math.round(R * 0.25), build = Math.round(R * 0.375);
  let base = R - spec - build;
  if ((d === 'hm' || d === 'm') && (history.avg4 || 0) < 15) { base += Math.min(2, build); build -= Math.min(2, build); }
  const years = history.years ?? 2;
  const expF = years < 1 ? 0.8 : years < 3 ? 0.9 : 1;
  const dayF = Math.pow(days.run.length / 5, 0.6);
  let start = clamp(history.avg4 || 15, 8, Math.max(history.max12 || 0, history.avg4 || 15));
  if (injured) start *= 0.8;
  const peak = Math.max(start * 1.1, PEAK[d] * expF * dayF);
  const share = d === 'm' ? 0.33 : 0.28;
  const ePace = mid(paces(history.vdot || 40).E);
  const longMax = Math.min(LONG_CAP[d], (165 * 60) / ePace);

  const weeks = [];
  let load = start;
  for (let i = 0; i < N; i++) {
    const phase = i < base ? 'base' : i < base + build ? 'build' : i < R ? 'spec' : 'taper';
    const fromEnd = N - 1 - i;
    let deload = false, km;
    if (phase === 'taper') {
      const f = fromEnd === 0 ? 0.5 : fromEnd === 1 ? 0.65 : 0.8;
      km = peak * f;
    } else if ((i + 1) % 4 === 0 && i < R - 1) {
      deload = true; km = load * 0.78;
    } else {
      load = i === 0 ? start : Math.min(peak, load * 1.08);
      km = load;
    }
    const quality = phase === 'base' ? 1 : phase === 'taper' ? (fromEnd === 0 ? 1 : 2) : deload ? 1 : 2;
    const raceWeek = d !== 'fit' && goal.raceDate && i === N - 1;
    const longKm = raceWeek ? 0 : clamp(round(km * share, 0.5), 5, longMax);
    const test = (deload && (phase === 'base' || phase === 'build')) || (i === 0 && history.needTest) ? 'test_3k' : null;
    weeks.push({ idx: i, monday: addDays(mondayOf(startDate), i * 7), phase, deload, km: round(km, 0.5), longKm, quality, test, raceWeek: !!raceWeek });
  }
  return weeks;
}

function circDist(a, b) { const x = Math.abs(a - b); return Math.min(x, 7 - x); }

function pickQualityDays(cands, fixed, q) {
  const chosen = [];
  for (let k = 0; k < q; k++) {
    let best = null, bestScore = -1;
    for (const c of cands) {
      if (chosen.includes(c)) continue;
      const ref = [...fixed, ...chosen];
      const score = ref.length ? Math.min(...ref.map((r) => circDist(c, r))) : 7 - c;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best == null || bestScore < 2) break; // nie zwei harte Tage hintereinander
    chosen.push(best);
  }
  return chosen;
}

function makeWorkout({ plan, week, date, tpl, ctx, kind = 'run' }) {
  const P = paces(ctx.vdot);
  const segs = expand(tpl.build(ctx), P);
  const t = totals(segs);
  return {
    id: `${date}-${tpl.id}`, planId: plan.id, date, week: week.idx, kind,
    templateId: tpl.id, system: tpl.system, title: tpl.title(ctx), purpose: tpl.purpose,
    segments: segs, dur: t.dur, km: t.km,
    hard: !['easy', 'recovery', 'long'].includes(tpl.system) || tpl.family === 'long_spec',
    status: 'planned', vdot: ctx.vdot,
  };
}

export function strengthWorkout(plan, week, date) {
  return { id: `${date}-strength`, planId: plan.id, date, week: week.idx, kind: 'strength', templateId: 'strength', system: 'strength', title: 'Kraft · Platzhalter', purpose: 'Dein eigenes Krafttraining. Zählt nicht zum Laufvolumen.', segments: [{ zone: 'K', label: 'Kraft', dur: (plan.days.strengthMin || 45) * 60, dist: 0 }], dur: (plan.days.strengthMin || 45) * 60, km: 0, hard: false, status: 'planned' };
}

// Detailwoche bauen. ctx: { vdot, recent:[{templateId,date}], factor, from }
export function buildWeek(plan, weekIdx, ctx) {
  const week = plan.weeks[weekIdx];
  if (!week) return [];
  const goal = plan.goal.distance;
  const rnd = seeded(hashStr(plan.id + ':' + weekIdx));
  const from = ctx.from && ctx.from > week.monday ? ctx.from : week.monday;
  const runDays = [...plan.days.run].sort((a, b) => a - b).filter((d) => addDays(week.monday, d) >= from && addDays(week.monday, d) >= plan.startDate);
  const P = paces(ctx.vdot);
  const ePace = mid(P.E);
  const full = plan.days.run.length;
  let km = week.km * (ctx.factor ?? 1) * (runDays.length / full);
  const level = clamp((weekIdx - plan.weeks.findIndex((w) => w.phase === week.phase)) / Math.max(1, plan.weeks.filter((w) => w.phase === week.phase).length - 1), 0, 1);
  const base = { level, raceZone: RACE_ZONE[goal], raceLabel: DIST_LABEL[goal], raceMeters: DIST[goal] };
  const out = [];
  if (!runDays.length) return out;

  // Renntag
  let raceDay = null;
  if (week.raceWeek && plan.goal.raceDate) {
    raceDay = weekday(plan.goal.raceDate);
    if (addDays(week.monday, raceDay) >= from) out.push(makeWorkout({ plan, week, date: plan.goal.raceDate, tpl: byId.race, ctx: { ...ctx, ...base } }));
  }

  // Langer Lauf
  let longDay = null;
  if (!week.raceWeek && week.longKm && !ctx.noLong) {
    longDay = runDays.includes(plan.days.long) ? plan.days.long : runDays[runDays.length - 1];
    const longKm = Math.min(week.longKm * (ctx.factor ?? 1), week.km * (ctx.factor ?? 1) * 0.45);
    const lk = Math.max(5, round(longKm, 0.5));
    const tpl = pickLong({ goal, phase: week.phase, weekIdx, longKm: lk, recent: ctx.recent });
    out.push(makeWorkout({ plan, week, date: addDays(week.monday, longDay), tpl, ctx: { ...ctx, ...base, longKm: lk } }));
  }

  // Qualität
  const fixed = [longDay, raceDay].filter((x) => x != null);
  let q = ctx.noQuality ? 0 : week.quality;
  if (full <= 3) q = Math.min(q, 1);
  if (raceDay != null) q = Math.min(q, 1);
  const qDays = pickQualityDays(runDays.filter((d) => !fixed.includes(d) && (raceDay == null || d < raceDay)), fixed, q);
  const recent = [...ctx.recent];
  let slotSystems;
  if (week.phase === 'spec') slotSystems = qDays.length === 1 ? [SLOT_SYSTEMS.spec[goal][weekIdx % 2]] : SLOT_SYSTEMS.spec[goal];
  else if (week.phase === 'build') slotSystems = qDays.length === 1 ? [weekIdx % 2 ? ['threshold'] : ['vo2']] : SLOT_SYSTEMS.build;
  else slotSystems = SLOT_SYSTEMS.base;
  qDays.forEach((d, i) => {
    const date = addDays(week.monday, d);
    let tpl;
    if (raceDay != null || week.phase === 'taper') tpl = byId.tp_sharpen;
    else if (week.test && i === 0) tpl = byId[week.test];
    else if (plan.injured && weekIdx < 2) tpl = byId.easy_strides;
    else tpl = pickTemplate({ systems: slotSystems[i % slotSystems.length], goal, recent, terrainHills: !!plan.days.hills, rnd });
    const w = makeWorkout({ plan, week, date, tpl, ctx: { ...ctx, ...base, minutes: 40 } });
    recent.push({ templateId: tpl.id, date });
    out.push(w);
  });

  // Lockere Läufe auf die übrigen Tage
  const used = new Set(out.map((w) => weekday(w.date)));
  let easyDays = runDays.filter((d) => !used.has(d) && (raceDay == null || d !== raceDay - 1 || runDays.length < 3));
  if (raceDay != null) easyDays = easyDays.filter((d) => d < raceDay);
  const done = out.reduce((a, w) => a + w.km, 0);
  let left = Math.max(0, km - done);
  if (raceDay != null) { easyDays = easyDays.slice(0, 2); left = easyDays.length * 4.5; }
  while (easyDays.length && left / easyDays.length < 3) easyDays.pop();
  const maxMin = plan.days.maxMin || {};
  easyDays.forEach((d, i) => {
    const per = left / (easyDays.length - i);
    let minutes = clamp(Math.round((per * ePace) / 60 / 5) * 5, 20, maxMin[d] || 90);
    if (raceDay != null) minutes = Math.min(minutes, 35);
    const date = addDays(week.monday, d);
    const afterLong = longDay != null && (d === longDay + 1 || (d === 0 && plan.days.long === 6 && weekIdx > 0 && addDays(week.monday, 0) > plan.startDate));
    const tpl = afterLong ? byId.recovery : (i === easyDays.length - 1 && week.phase !== 'base' && raceDay == null && !plan.injured ? byId.easy_strides : byId.easy);
    const w = makeWorkout({ plan, week, date, tpl, ctx: { ...ctx, ...base, minutes: afterLong ? Math.min(minutes, 40) : minutes } });
    left -= w.km;
    out.push(w);
  });

  // Kraft als Platzhalter, nie am Tag vor einem harten Tag oder dem langen Lauf
  const hardDays = new Set(out.filter((w) => w.hard || w.system === 'long' || w.templateId === 'race').map((w) => weekday(w.date)));
  for (const s of plan.days.strength || []) {
    let day = s;
    if (hardDays.has((s + 1) % 7)) {
      const alt = [0, 1, 2, 3, 4, 5, 6].find((x) => !hardDays.has((x + 1) % 7) && !(plan.days.strength || []).includes(x) && !hardDays.has(x));
      if (alt != null) day = alt;
    }
    const date = addDays(week.monday, day);
    if (date >= from && date >= plan.startDate) out.push(strengthWorkout(plan, week, date));
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'strength' ? 1 : -1));
}

export function createPlan({ id, startDate, goal, days, history, injured, vdot }) {
  const weeks = buildSkeleton({ startDate, goal, days, history: { ...history, vdot }, injured });
  return {
    id: id || `plan-${startDate}-${goal.distance}`, startDate, goal, days, injured: !!injured,
    weeks, status: 'active', createdAt: new Date().toISOString(), vdotAtStart: vdot,
    raceDate: goal.raceDate || null,
  };
}

export function weekIndexFor(plan, date) {
  const i = Math.floor(diffDays(plan.weeks[0].monday, date) / 7);
  return i >= 0 && i < plan.weeks.length ? i : -1;
}

// Regelprüfung für eine Woche (für Tests und Warnungen beim Verschieben)
export function validateWeek(workouts) {
  const issues = [];
  const runs = workouts.filter((w) => w.kind === 'run').sort((a, b) => (a.date < b.date ? -1 : 1));
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i - 1], b = runs[i];
    const hardA = a.hard || a.system === 'long', hardB = b.hard || b.system === 'long';
    if (hardA && hardB && diffDays(a.date, b.date) === 1) issues.push({ code: 'back2back', text: `Zwei harte Tage hintereinander: ${a.title} und ${b.title}.` });
  }
  const total = runs.reduce((s, w) => s + w.km, 0);
  const long = runs.filter((w) => w.system === 'long').reduce((s, w) => Math.max(s, w.km), 0);
  if (total > 0 && long / total > 0.4 && total > 20) issues.push({ code: 'longshare', text: 'Der lange Lauf ist mehr als 40 % des Wochenvolumens.' });
  return issues;
}
