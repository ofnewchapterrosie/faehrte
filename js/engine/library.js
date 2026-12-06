// Workout-Bibliothek: parametrisierte Vorlagen in Familien. Jede Vorlage baut Blöcke,
// expand() macht daraus Segmente mit Dauer, Distanz und Pace für Anzeige und Summen.
import { mid } from './vdot.js';
import { round } from './util.js';
const k = (x) => String(x).replace('.', ',');

const WU = { zone: 'E', dur: 15 * 60, label: 'Einlaufen' };
const CD = { zone: 'E', dur: 10 * 60, label: 'Auslaufen' };
const jog = (sec) => ({ zone: 'P', dur: sec, label: 'Trabpause' });
const walkback = (sec) => ({ zone: 'P', dur: sec, label: 'Locker zurück' });
const lerp = (a, b, t) => a + (b - a) * t;
const stepInt = (a, b, t) => Math.round(lerp(a, b, t));

export const ZONE_LABEL = { E: 'Locker', M: 'Marathontempo', T: 'Schwelle', I: 'Intervall', R: 'Wiederholung', H: 'Bergauf', S: 'Steigerung', P: 'Pause', P5k: '5-km-Tempo', P10k: '10-km-Tempo', Phm: 'HM-Tempo', Pm: 'Marathontempo', X: 'Test', K: 'Kraft' };

export const TEMPLATES = [
  // Locker und Erholung
  { id: 'easy', family: 'easy', system: 'easy', title: () => 'Locker', purpose: 'Aerobe Basis, Erholung zwischen den Reizen.', build: (c) => [{ zone: 'E', dur: c.minutes * 60, label: 'Locker' }] },
  { id: 'easy_strides', family: 'easy', system: 'easy', title: () => 'Locker + Steigerungen', purpose: 'Lockerer Lauf, am Ende 6 kurze Steigerungen für Laufökonomie.', build: (c) => [{ zone: 'E', dur: Math.max(15, c.minutes - 4) * 60, label: 'Locker' }, { reps: 6, work: { zone: 'S', dur: 20, label: 'Steigerung' }, rest: walkback(40) }] },
  { id: 'recovery', family: 'easy', system: 'recovery', title: () => 'Erholungslauf', purpose: 'Sehr locker, nur Durchblutung.', build: (c) => [{ zone: 'E', dur: c.minutes * 60, label: 'Sehr locker', easyEnd: true }] },

  // Langer Lauf
  { id: 'long_steady', family: 'long', system: 'long', title: (c) => `Langer Lauf ${k(c.longKm)} km`, purpose: 'Ausdauer und Fettstoffwechsel, gleichmäßig locker.', build: (c) => [{ zone: 'E', dist: c.longKm * 1000, label: 'Gleichmäßig' }] },
  { id: 'long_prog', family: 'long', system: 'long', title: (c) => `Langer Lauf progressiv ${k(c.longKm)} km`, purpose: 'Letztes Drittel Richtung Marathontempo: Ausdauer unter Ermüdung.', build: (c) => [{ zone: 'E', dist: round(c.longKm * 0.67, 0.5) * 1000, label: 'Locker' }, { zone: 'M', dist: (c.longKm - round(c.longKm * 0.67, 0.5)) * 1000, label: 'Steigernd zu M' }] },
  { id: 'long_ff', family: 'long', system: 'long', title: (c) => `Langer Lauf Fast Finish ${k(c.longKm)} km`, purpose: 'Die letzten 3 km zügig: lehrt, müde schnell zu laufen.', build: (c) => [{ zone: 'E', dist: (c.longKm - 3) * 1000, label: 'Locker' }, { zone: 'T', dist: 3000, label: 'Zügig' }], minKm: 10 },
  { id: 'long_mp', family: 'long_spec', system: 'long', goals: ['m'], title: (c) => `Langer Lauf mit Marathontempo ${k(c.longKm)} km`, purpose: 'Renntempo eingebettet in den langen Lauf.', build: (c) => { const blk = c.longKm >= 26 ? 8 : 5; const reps = c.longKm >= 22 ? 2 : 1; const rest = c.longKm - reps * blk - (reps - 1) * 1; return [{ zone: 'E', dist: Math.max(3, rest * 0.6) * 1000, label: 'Locker' }, { reps, work: { zone: 'Pm', dist: blk * 1000, label: 'Marathontempo' }, rest: { zone: 'E', dist: 1000, label: 'Locker' } }, { zone: 'E', dist: Math.max(2, rest * 0.4) * 1000, label: 'Auslaufen' }]; }, minKm: 16 },
  { id: 'long_hmp', family: 'long_spec', system: 'long', goals: ['hm'], title: (c) => `Langer Lauf mit HM-Tempo ${k(c.longKm)} km`, purpose: 'Halbmarathontempo im ermüdeten Zustand.', build: (c) => { const reps = c.longKm >= 18 ? 3 : 2; const rest = c.longKm - reps * 3 - (reps - 1); return [{ zone: 'E', dist: Math.max(3, rest * 0.6) * 1000, label: 'Locker' }, { reps, work: { zone: 'Phm', dist: 3000, label: 'HM-Tempo' }, rest: { zone: 'E', dist: 1000, label: 'Locker' } }, { zone: 'E', dist: Math.max(2, rest * 0.4) * 1000, label: 'Auslaufen' }]; }, minKm: 14 },

  // Schwelle
  { id: 't_3x10', family: 'threshold', system: 'threshold', title: (c) => `${stepInt(3, 4, c.level)} × 10 min Schwelle`, purpose: 'Hebt die Laktatschwelle: lange zügig laufen können.', build: (c) => [WU, { reps: stepInt(3, 4, c.level), work: { zone: 'T', dur: 600, label: 'Schwelle' }, rest: jog(90) }, CD] },
  { id: 't_2x15', family: 'threshold', system: 'threshold', title: (c) => `2 × ${stepInt(12, 18, c.level)} min Schwelle`, purpose: 'Längere Schwellenblöcke für Tempohärte.', build: (c) => [WU, { reps: 2, work: { zone: 'T', dur: stepInt(12, 18, c.level) * 60, label: 'Schwelle' }, rest: jog(180) }, CD] },
  { id: 't_tempo', family: 'threshold_cont', system: 'threshold', title: (c) => `${stepInt(18, 28, c.level)} min Tempodauerlauf`, purpose: 'Gleichmäßig an der Schwelle am Stück.', build: (c) => [WU, { zone: 'T', dur: stepInt(18, 28, c.level) * 60, label: 'Tempo' }, CD] },
  { id: 't_cruise', family: 'threshold_cruise', system: 'threshold', title: (c) => `${stepInt(4, 6, c.level)} × 1,6 km Cruise Intervals`, purpose: 'Schwellenreiz in Häppchen, kurze Pausen.', build: (c) => [WU, { reps: stepInt(4, 6, c.level), work: { zone: 'T', dist: 1600, label: 'Schwelle' }, rest: jog(60) }, CD] },

  // VO2max
  { id: 'i_1000', family: 'vo2_long', system: 'vo2', title: (c) => `${stepInt(5, 6, c.level)} × 1000 m`, purpose: 'Hebt deine VO2max. Kernreiz der Aufbauphase.', build: (c) => [WU, { reps: stepInt(5, 6, c.level), work: { zone: 'I', dist: 1000, label: 'Intervall' }, rest: jog(120) }, CD] },
  { id: 'i_800', family: 'vo2_short', system: 'vo2', title: (c) => `${stepInt(6, 8, c.level)} × 800 m`, purpose: 'VO2max mit etwas kürzeren Wiederholungen.', build: (c) => [WU, { reps: stepInt(6, 8, c.level), work: { zone: 'I', dist: 800, label: 'Intervall' }, rest: jog(90) }, CD] },
  { id: 'i_4x4', family: 'vo2_time', system: 'vo2', title: (c) => `${stepInt(4, 5, c.level)} × 4 min`, purpose: 'Klassiker für die maximale Sauerstoffaufnahme.', build: (c) => [WU, { reps: stepInt(4, 5, c.level), work: { zone: 'I', dur: 240, label: 'Intervall' }, rest: jog(180) }, CD] },
  { id: 'i_pyr', family: 'vo2_pyr', system: 'vo2', title: () => 'Pyramide 1-2-3-2-1 min', purpose: 'Wechselnde Längen im Intervalltempo, kurzweilig.', build: () => [WU, ...[1, 2, 3, 2, 1].flatMap((m, i, a) => { const out = [{ zone: 'I', dur: m * 60, label: `${m} min` }]; if (i < a.length - 1) out.push(jog(Math.max(60, m * 45))); return out; }), CD] },

  // Speed & Ökonomie
  { id: 'r_200', family: 'speed_200', system: 'speed', title: (c) => `${stepInt(8, 12, c.level)} × 200 m`, purpose: 'Schnelligkeit und saubere Technik, volle Erholung.', build: (c) => [WU, { reps: stepInt(8, 12, c.level), work: { zone: 'R', dist: 200, label: 'Schnell' }, rest: jog(60) }, CD] },
  { id: 'r_300', family: 'speed_300', system: 'speed', title: (c) => `${stepInt(6, 8, c.level)} × 300 m`, purpose: 'Schnelligkeitsausdauer, locker zurücktraben.', build: (c) => [WU, { reps: stepInt(6, 8, c.level), work: { zone: 'R', dist: 300, label: 'Schnell' }, rest: jog(90) }, CD] },
  { id: 'hill_spr', family: 'speed_hill', system: 'speed', terrain: 'hills', title: (c) => `${stepInt(6, 10, c.level)} × 10 s Hügelsprints`, purpose: 'Kraft und Schritt, fast ohne Ermüdung.', build: (c) => [{ zone: 'E', dur: 25 * 60, label: 'Locker' }, { reps: stepInt(6, 10, c.level), work: { zone: 'H', dur: 10, label: 'Sprint bergauf' }, rest: walkback(80) }, CD] },

  // Hügel
  { id: 'h_60', family: 'hills_short', system: 'hills', terrain: 'hills', title: (c) => `${stepInt(6, 10, c.level)} × 60 s bergauf`, purpose: 'Kraftausdauer und Laufstil am Hang.', build: (c) => [WU, { reps: stepInt(6, 10, c.level), work: { zone: 'H', dur: 60, label: 'Bergauf' }, rest: walkback(90) }, CD] },
  { id: 'h_2min', family: 'hills_long', system: 'hills', terrain: 'hills', title: (c) => `${stepInt(4, 6, c.level)} × 2 min bergauf`, purpose: 'Längere Anstiege für Kraft und VO2max.', build: (c) => [WU, { reps: stepInt(4, 6, c.level), work: { zone: 'H', dur: 120, label: 'Bergauf' }, rest: walkback(150) }, CD] },

  // Fartlek
  { id: 'f_1on', family: 'fartlek_even', system: 'fartlek', title: (c) => `Fartlek ${stepInt(8, 12, c.level)} × 1 min`, purpose: 'Spielerischer Tempowechsel, 1 min zügig, 1 min locker.', build: (c) => [WU, { reps: stepInt(8, 12, c.level), work: { zone: 'T', dur: 60, label: 'Zügig' }, rest: jog(60) }, CD] },
  { id: 'f_pyr', family: 'fartlek_pyr', system: 'fartlek', title: () => 'Pyramiden-Fartlek', purpose: '1-2-3-4-3-2-1 min zügig, Pause halb so lang.', build: () => [WU, ...[1, 2, 3, 4, 3, 2, 1].flatMap((m, i, a) => { const out = [{ zone: 'T', dur: m * 60, label: `${m} min zügig` }]; if (i < a.length - 1) out.push(jog(m * 30)); return out; }), CD] },
  { id: 'f_mona', family: 'fartlek_mona', system: 'fartlek', title: () => 'Mona-Fartlek', purpose: '2 × 90 s, 4 × 60 s, 4 × 30 s, 4 × 15 s, Pause gleich lang.', build: () => [WU, { reps: 2, work: { zone: 'T', dur: 90, label: '90 s' }, rest: jog(90) }, { reps: 4, work: { zone: 'I', dur: 60, label: '60 s' }, rest: jog(60) }, { reps: 4, work: { zone: 'I', dur: 30, label: '30 s' }, rest: jog(30) }, { reps: 4, work: { zone: 'R', dur: 15, label: '15 s' }, rest: jog(15) }, CD] },

  // Renntempo
  { id: 'rp_5k', family: 'race_5k', system: 'race', goals: ['5k'], title: (c) => `${stepInt(4, 6, c.level)} × 1 km 5-km-Tempo`, purpose: 'Renntempo verinnerlichen.', build: (c) => [WU, { reps: stepInt(4, 6, c.level), work: { zone: 'P5k', dist: 1000, label: '5-km-Tempo' }, rest: jog(120) }, CD] },
  { id: 'rp_10k', family: 'race_10k', system: 'race', goals: ['10k'], title: (c) => `${stepInt(2, 3, c.level)} × 3 km 10-km-Tempo`, purpose: 'Renntempo über längere Abschnitte.', build: (c) => [WU, { reps: stepInt(2, 3, c.level), work: { zone: 'P10k', dist: 3000, label: '10-km-Tempo' }, rest: jog(150) }, CD] },
  { id: 'rp_hm', family: 'race_hm', system: 'race', goals: ['hm'], title: (c) => `2 × ${stepInt(4, 6, c.level)} km HM-Tempo`, purpose: 'Halbmarathontempo festigen.', build: (c) => [WU, { reps: 2, work: { zone: 'Phm', dist: stepInt(4, 6, c.level) * 1000, label: 'HM-Tempo' }, rest: jog(180) }, CD] },
  { id: 'rp_m', family: 'race_m', system: 'race', goals: ['m'], title: (c) => `${stepInt(8, 12, c.level)} km Marathontempo`, purpose: 'Marathontempo am Stück, Verpflegung üben.', build: (c) => [WU, { zone: 'Pm', dist: stepInt(8, 12, c.level) * 1000, label: 'Marathontempo' }, CD] },

  // Taper, Test, Rennen
  { id: 'tp_sharpen', family: 'taper', system: 'taper', title: () => 'Locker + 4 × 1 min Renntempo', purpose: 'Spritzig bleiben vor dem Rennen.', build: (c) => [{ zone: 'E', dur: 20 * 60, label: 'Locker' }, { reps: 4, work: { zone: c.raceZone, dur: 60, label: 'Renntempo' }, rest: jog(90) }, { zone: 'E', dur: 8 * 60, label: 'Auslaufen' }] },
  { id: 'test_3k', family: 'test', system: 'test', title: () => '3-km-Test', purpose: 'Bestimmt deine aktuelle Fitness. Gleichmäßig hart, letzter Kilometer alles.', build: () => [WU, { reps: 3, work: { zone: 'S', dur: 20, label: 'Steigerung' }, rest: walkback(60) }, { zone: 'X', dist: 3000, label: '3 km Test' }, CD] },
  { id: 'race', family: 'race_day', system: 'raceday', title: (c) => `Rennen: ${c.raceLabel}`, purpose: 'Dein Ziel. Ruhig starten, zweite Hälfte gleich schnell oder schneller.', build: (c) => [{ zone: 'E', dur: 10 * 60, label: 'Einlaufen' }, { zone: c.raceZone, dist: c.raceMeters, label: 'Rennen' }] },
];

export const byId = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

// Pace für eine Zone in s/km; Pausen als langsames Traben
export function zonePace(zone, P) {
  switch (zone) {
    case 'E': return mid(P.E);
    case 'P': return P.E[1] * 1.12;
    case 'S': return mid(P.R);
    case 'H': return mid(P.I) * 1.15;
    case 'X': return mid(P.I) * 1.03;
    case 'K': return null;
    default: return P[zone] ? mid(P[zone]) : mid(P.E);
  }
}

// Blöcke -> flache Segmentliste mit dur (s), dist (m), pace (s/km), range
export function expand(blocks, P) {
  const segs = [];
  const add = (b) => {
    const pace = zonePace(b.zone, P);
    const dur = b.dur ?? (b.dist / 1000) * pace;
    const dist = b.dist ?? (b.dur / pace) * 1000;
    const range = P[b.zone] && ['E', 'M', 'T', 'I', 'R', 'P5k', 'P10k', 'Phm', 'Pm'].includes(b.zone) ? P[b.zone] : null;
    segs.push({ zone: b.zone, label: b.label, dur: Math.round(dur), dist: Math.round(dist), pace, range, byDist: b.dist != null });
  };
  for (const b of blocks) {
    if (b.reps) {
      for (let i = 0; i < b.reps; i++) {
        add({ ...b.work, label: `${b.work.label} ${i + 1}/${b.reps}` });
        if (b.rest && i < b.reps - 1) add(b.rest);
      }
    } else add(b);
  }
  return segs;
}

export function totals(segs) {
  const dur = segs.reduce((a, s) => a + s.dur, 0);
  const dist = segs.reduce((a, s) => a + s.dist, 0);
  const hard = segs.filter((s) => !['E', 'P'].includes(s.zone)).reduce((a, s) => a + s.dur, 0);
  return { dur, km: Math.round(dist / 100) / 10, hardShare: dur ? hard / dur : 0 };
}

// Kandidaten für einen Slot je Phase
export const SLOT_SYSTEMS = {
  base: [['fartlek', 'speed', 'hills']],
  build: [['vo2'], ['threshold']],
  spec: { '5k': [['race'], ['vo2']], '10k': [['race'], ['threshold']], hm: [['threshold'], ['race']], m: [['threshold'], ['vo2']], fit: [['threshold'], ['vo2']] },
};

// Vorlage für einen Slot wählen: keine Wiederholung in 14 Tagen, Familien rotieren, Gelände beachten
export function pickTemplate({ systems, goal, recent, terrainHills, rnd }) {
  const recentIds = new Set(recent.map((r) => r.templateId));
  const recentFamilies = recent.map((r) => byId[r.templateId]?.family).filter(Boolean);
  let cands = TEMPLATES.filter((t) => systems.includes(t.system)
    && (!t.goals || t.goals.includes(goal))
    && (!t.terrain || terrainHills));
  if (!cands.length) cands = TEMPLATES.filter((t) => systems.includes(t.system));
  const fresh = cands.filter((t) => !recentIds.has(t.id));
  const pool = fresh.length ? fresh : cands;
  const scored = pool.map((t) => {
    const lastIdx = recentFamilies.lastIndexOf(t.family);
    const novelty = lastIdx < 0 ? 2 : (recentFamilies.length - lastIdx) / recentFamilies.length;
    return { t, s: novelty + rnd() * 0.3 };
  }).sort((a, b) => b.s - a.s);
  return scored[0]?.t || byId.easy;
}

export function pickLong({ goal, phase, weekIdx, longKm, recent }) {
  if (phase === 'spec' && (goal === 'm' || goal === 'hm')) {
    const id = goal === 'm' ? 'long_mp' : 'long_hmp';
    if (longKm >= byId[id].minKm && weekIdx % 2 === 0) return byId[id];
  }
  if (phase === 'base' || phase === 'taper') return byId.long_steady;
  const opts = ['long_steady', 'long_prog', 'long_ff'].filter((id) => !byId[id].minKm || longKm >= byId[id].minKm);
  const last = recent.filter((r) => byId[r.templateId]?.family === 'long').map((r) => r.templateId);
  const next = opts.find((id) => !last.slice(-2).includes(id)) || opts[weekIdx % opts.length];
  return byId[next];
}
