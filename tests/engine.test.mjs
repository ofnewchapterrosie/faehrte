import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, buildWeek, validateWeek, checkGoal } from '../js/engine/plan.js';
import { vdotFromRace, paces, raceTime, rateGoal } from '../js/engine/vdot.js';
import { doseWorkout, paceAdjustment, evaluateTest, handleMissed, matchActivity, compliance } from '../js/engine/adapt.js';
import { computeReadiness } from '../js/engine/readiness.js';
import { addDays } from '../js/engine/util.js';

const PROFILES = [
  { name: 'Einsteiger 5 km', goal: { distance: '5k', raceDate: '2027-02-21', mode: 'best' }, days: { run: [1, 3, 6], long: 6, strength: [] }, history: { avg4: 10, max12: 14, years: 0.5 }, vdot: 33 },
  { name: '10 km Hobby', goal: { distance: '10k', raceDate: '2027-03-14', mode: 'best' }, days: { run: [0, 2, 4, 6], long: 6, strength: [3] }, history: { avg4: 25, max12: 30, years: 2 }, vdot: 42 },
  { name: 'Halbmarathon', goal: { distance: 'hm', raceDate: '2027-03-14', mode: 'best' }, days: { run: [0, 1, 2, 5, 6], long: 6, strength: [3], hills: true }, history: { avg4: 32, max12: 38, years: 4 }, vdot: 44 },
  { name: 'Marathon ambitioniert', goal: { distance: 'm', raceDate: '2027-04-25', mode: 'best' }, days: { run: [0, 1, 2, 3, 4, 6], long: 6, strength: [] }, history: { avg4: 50, max12: 58, years: 6 }, vdot: 52 },
  { name: 'Fit bleiben', goal: { distance: 'fit', weeks: 12, mode: 'best' }, days: { run: [1, 3, 5], long: 5, strength: [0] }, history: { avg4: 18, max12: 22, years: 3 }, vdot: 40 },
];

function fullPlan(p) {
  const plan = createPlan({ startDate: '2026-12-07', goal: p.goal, days: p.days, history: p.history, injured: false, vdot: p.vdot });
  const all = [];
  for (let i = 0; i < plan.weeks.length; i++) {
    const recent = all.filter((w) => w.date >= addDays(plan.weeks[i].monday, -14)).map((w) => ({ templateId: w.templateId, date: w.date }));
    all.push(...buildWeek(plan, i, { vdot: p.vdot, recent }));
  }
  return { plan, all };
}

test('VDOT stimmt mit Daniels-Tabellen überein', () => {
  assert.ok(Math.abs(vdotFromRace(5000, 21 * 60 + 48) - 45) < 0.3);
  assert.ok(Math.abs(raceTime(50, 10000) - (41 * 60 + 21)) < 30);
  const p = paces(44);
  assert.ok(p.E[0] > p.M[0] && p.M[0] > p.T[0] && p.T[0] > p.I[0] && p.I[0] > p.R[0]);
});

for (const p of PROFILES) {
  test(`Plan hält alle Regeln ein: ${p.name}`, () => {
    const { plan, all } = fullPlan(p);
    assert.ok(plan.weeks.length >= 4);
    for (let i = 1; i < plan.weeks.length; i++) {
      const a = plan.weeks[i - 1], b = plan.weeks[i];
      if (!b.deload && !a.deload && b.phase !== 'taper') assert.ok(b.km <= a.km * 1.105 + 0.5, `Woche ${i}: ${a.km} -> ${b.km}`);
    }
    for (const w of plan.weeks) {
      const ws = all.filter((x) => x.week === w.idx);
      const issues = validateWeek(ws);
      assert.deepEqual(issues.filter((x) => x.code === 'back2back'), [], `Woche ${w.idx}: ${JSON.stringify(issues)}`);
      const long = ws.find((x) => x.system === 'long');
      if (long) assert.ok(long.dur <= 3 * 3600, 'langer Lauf unter 3 h');
      const runDates = ws.filter((x) => x.kind === 'run').map((x) => x.date);
      assert.equal(new Set(runDates).size, runDates.length, `Woche ${w.idx}: höchstens ein Lauf pro Tag`);
      const strength = ws.filter((x) => x.kind === 'strength');
      for (const s of strength) {
        const next = ws.find((x) => x.kind === 'run' && x.date === addDays(s.date, 1));
        assert.ok(!next || !(next.hard || next.system === 'long'), `Kraft am ${s.date} vor hartem Tag`);
      }
    }
    if (p.goal.raceDate) assert.ok(all.some((w) => w.templateId === 'race' && w.date === p.goal.raceDate), 'Renntag im Plan');
  });
}

test('Gleiche Eingaben ergeben den gleichen Plan', () => {
  const a = fullPlan(PROFILES[2]).all.map((w) => w.id + w.km).join();
  const b = fullPlan(PROFILES[2]).all.map((w) => w.id + w.km).join();
  assert.equal(a, b);
});

test('Workouts wiederholen sich nicht innerhalb von 14 Tagen', () => {
  const { all } = fullPlan(PROFILES[3]);
  const q = all.filter((w) => w.hard && !['test_3k', 'tp_sharpen', 'race'].includes(w.templateId));
  for (const w of q) {
    const dup = q.find((x) => x !== w && x.templateId === w.templateId && x.date > w.date && x.date < addDays(w.date, 14));
    assert.ok(!dup, `${w.templateId} am ${w.date} und ${dup?.date}`);
  }
});

test('Dosiert kürzt Intervalle um ein Drittel, Pace bleibt', () => {
  const { all } = fullPlan(PROFILES[2]);
  const iv = all.find((w) => w.system === 'vo2' && /^\d+ ×/.test(w.title));
  const d = doseWorkout(iv, 'dose', 44);
  assert.ok(d.km < iv.km);
  const pacesBefore = iv.segments.filter((s) => s.zone === 'I').map((s) => Math.round(s.pace));
  const pacesAfter = d.segments.filter((s) => s.zone === 'I').map((s) => Math.round(s.pace));
  assert.equal(pacesAfter[0], pacesBefore[0]);
  assert.ok(pacesAfter.length < pacesBefore.length);
  const r = doseWorkout(iv, 'recovery', 44);
  assert.ok(r.dur <= 26 * 60);
});

test('Warnsignale führen immer zu Erholung', () => {
  const wellness = Array.from({ length: 30 }, (_, i) => ({ date: addDays('2026-12-08', -30 + i), hrv: 55, rhr: 50, sleepSec: 27000 }));
  const base = { today: '2026-12-08', wellness: [...wellness, { date: '2026-12-08', hrv: 60, rhr: 49, sleepSec: 28800 }], activities: [], profile: {} };
  for (const checkin of [{ legs: 5, energy: 5, mood: 5, sick: true }, { legs: 5, energy: 5, mood: 5, pain: 5, painLoc: 'Achilles' }]) {
    assert.equal(computeReadiness({ ...base, checkin }).color, 'flag');
  }
  const same = computeReadiness({ ...base, checkin: { legs: 4, energy: 4, mood: 4, pain: 2, painLoc: 'Knie' }, yesterdayCheckin: { pain: 2, painLoc: 'Knie' } });
  assert.equal(same.color, 'flag');
  const ok = computeReadiness({ ...base, checkin: { legs: 4, energy: 4, mood: 4 } });
  assert.equal(ok.color, 'green');
});

test('Schlechte Nacht ergibt Gelb oder Rot mit Begründung', () => {
  const wellness = Array.from({ length: 30 }, (_, i) => ({ date: addDays('2026-12-08', -30 + i), hrv: 55 + (i % 3), rhr: 50, sleepSec: 27000 }));
  const r = computeReadiness({ today: '2026-12-08', wellness: [...wellness, { date: '2026-12-08', hrv: 44, rhr: 54, sleepSec: 21600 }], checkin: { legs: 3, energy: 3, mood: 3 }, activities: [], profile: {} });
  assert.ok(['yellow', 'red'].includes(r.color), r.color + ' ' + r.score);
  assert.ok(r.reasons.some((x) => x.startsWith('HRV')));
});

test('Pace-Anpassung nur nach Muster aus 3 Einheiten', () => {
  const recs = [{ paceDelta: 0.03 }, { paceDelta: 0.025 }, { paceDelta: 0.04 }];
  assert.equal(paceAdjustment({ records: recs, today: '2026-12-20' }).delta, 0.5);
  assert.equal(paceAdjustment({ records: recs.slice(0, 2), today: '2026-12-20' }), null);
  assert.equal(paceAdjustment({ records: recs, lastChange: '2026-12-15', today: '2026-12-20' }), null);
  assert.equal(paceAdjustment({ records: [{ paceDelta: -0.05 }, { paceDelta: 0 }, { paceDelta: -0.04 }], today: '2026-12-20' }).delta, -0.5);
});

test('Testlauf: gewichtet, gedeckelt, nicht ausgereizt senkt nie', () => {
  const r = evaluateTest({ activity: { km: 3, movingSec: 12 * 60 + 31 }, oldVdot: 44 });
  assert.ok(r.ok && r.newVdot > 44 && r.newVdot <= 47);
  const slow = evaluateTest({ activity: { km: 3, movingSec: 15 * 60, avgHr: 140 }, oldVdot: 44, lthrGuess: 168 });
  assert.equal(slow.newVdot, 44);
  assert.equal(evaluateTest({ activity: { km: 2, movingSec: 500 }, oldVdot: 44 }).ok, false);
});

test('Verpasste Qualität wird verschoben, wenn ein freier Tag passt', () => {
  const ws = [
    { id: 'a', kind: 'run', date: '2026-12-08', hard: true, system: 'vo2', status: 'planned' },
    { id: 'b', kind: 'run', date: '2026-12-10', hard: false, system: 'easy', status: 'planned' },
    { id: 'c', kind: 'run', date: '2026-12-13', hard: false, system: 'long', status: 'planned' },
  ];
  const acts = handleMissed({ workouts: ws, today: '2026-12-09' });
  assert.equal(acts[0].type, 'move');
  assert.ok(['2026-12-09', '2026-12-10', '2026-12-11'].includes(acts[0].to));
});

test('Zuordnung und Compliance', () => {
  const w = { id: 'x', kind: 'run', date: '2026-12-08', km: 9.4, dur: 3120, status: 'planned', segments: [{ zone: 'E', pace: 340 }, { zone: 'I', pace: 260 }] };
  const a = { date: '2026-12-08', km: 9.5, movingSec: 3050 };
  assert.equal(matchActivity(a, [w]).id, 'x');
  const c = compliance(w, a, 44);
  assert.ok(c.score >= 90);
});

test('Zielzeit-Bewertung', () => {
  assert.equal(rateGoal({ vdot: 44, distance: 'hm', targetSec: 1 * 3600 + 42 * 60, weeks: 14 }).level, 'realistisch');
  assert.equal(rateGoal({ vdot: 44, distance: 'hm', targetSec: 1 * 3600 + 30 * 60, weeks: 14 }).level, 'nicht empfohlen');
  assert.ok(checkGoal({ startDate: '2026-12-07', goal: { distance: 'm', raceDate: '2027-01-10' }, days: { run: [1, 3, 6] }, history: { avg4: 10 } }).warnings.length >= 2);
});

test('Bestzeiten aus Garmin: schnellste Abschnitte und ganze Läufe', async () => {
  const { effortsFromActivities, bestWindow } = await import('../js/sync/garmin.js');
  const acts = [
    { date: '2026-11-01', km: 12, movingSec: 3600, fast: { '5K': { meters: 5000, seconds: 1400 }, '10K': { meters: 10000, seconds: 2900 } } },
    { date: '2026-10-20', km: 5.02, movingSec: 1320, fast: null },
    { date: '2026-10-21', km: 8, movingSec: 2600, fast: null },
  ];
  const e = effortsFromActivities(acts);
  assert.equal(e.filter((x) => x.name === '5K').length, 2);
  assert.ok(e.some((x) => x.name === '5K' && Math.abs(x.seconds - 1315) < 3));
  const laps = [300, 290, 280, 285, 290, 330, 340].map((sec) => ({ km: 1, sec }));
  assert.equal(Math.round(bestWindow(laps, 5)), 1445);
});
