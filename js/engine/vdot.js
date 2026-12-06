// Fitnessmodell nach Daniels/Gilbert: VDOT aus Renn- oder Testzeiten, Paces und Rennprognosen.
import { clamp } from './util.js';

export const DIST = { '3k': 3000, '5k': 5000, '10k': 10000, hm: 21097.5, m: 42195 };
export const DIST_LABEL = { '3k': '3 km', '5k': '5 km', '10k': '10 km', hm: 'Halbmarathon', m: 'Marathon', fit: 'Fit bleiben' };

// Sauerstoffbedarf bei Geschwindigkeit v (m/min)
const vo2At = (v) => -4.6 + 0.182258 * v + 0.000104 * v * v;
// Anteil der VO2max, der über t Minuten gehalten werden kann
const fracAt = (t) => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
// Geschwindigkeit (m/min) für einen Sauerstoffbedarf
const velFor = (vo2) => (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (4.6 + vo2))) / (2 * 0.000104);

export function vdotFromRace(meters, seconds) {
  const t = seconds / 60;
  return vo2At(meters / t) / fracAt(t);
}

// Rennzeit (s) für eine Distanz bei gegebenem VDOT, per Bisektion
export function raceTime(vdot, meters) {
  let lo = meters / 500 * 60, hi = meters / 50 * 60; // 30 km/h … 3 km/h
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdotFromRace(meters, mid) > vdot) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const paceAtFrac = (vdot, f) => 60000 / velFor(vdot * f); // s/km

// Trainingsbereiche in s/km: [schnell, langsam]
export function paces(vdot) {
  const race = (key) => raceTime(vdot, DIST[key]) / (DIST[key] / 1000);
  const m = race('m');
  return {
    E: [paceAtFrac(vdot, 0.70), paceAtFrac(vdot, 0.62)],
    M: [m - 3, m + 3],
    T: [paceAtFrac(vdot, 0.885) - 3, paceAtFrac(vdot, 0.885) + 3],
    I: [paceAtFrac(vdot, 0.975) - 3, paceAtFrac(vdot, 0.975) + 3],
    R: [paceAtFrac(vdot, 1.05) - 3, paceAtFrac(vdot, 1.05) + 3],
    P5k: [race('5k') - 2, race('5k') + 2],
    P10k: [race('10k') - 2, race('10k') + 2],
    Phm: [race('hm') - 2, race('hm') + 2],
    Pm: [m - 2, m + 2],
  };
}

export const mid = (range) => (range[0] + range[1]) / 2;

// Herzfrequenzzonen aus Schwellen-HF (Friel, Laufen) oder ersatzweise max. HF
export function hrZones({ lthr, maxHr }) {
  if (lthr) {
    return { E: [0, Math.round(lthr * 0.89)], M: [Math.round(lthr * 0.9), Math.round(lthr * 0.95)], T: [Math.round(lthr * 0.95), Math.round(lthr * 1.02)], I: [Math.round(lthr * 1.02), 250] };
  }
  if (maxHr) {
    return { E: [0, Math.round(maxHr * 0.79)], M: [Math.round(maxHr * 0.8), Math.round(maxHr * 0.86)], T: [Math.round(maxHr * 0.86), Math.round(maxHr * 0.91)], I: [Math.round(maxHr * 0.91), 250] };
  }
  return null;
}

// Bester VDOT aus einer Liste von Leistungen {meters, seconds, date, source}, mit Altersabschlag
export function bestVdot(efforts, today) {
  let best = null;
  for (const e of efforts) {
    if (!e.meters || !e.seconds || e.meters < 1500) continue;
    const ageDays = Math.max(0, (new Date(today) - new Date(e.date)) / 86400000);
    if (ageDays > 365) continue;
    const decay = ageDays > 84 ? (ageDays - 84) / 91 : 0; // 1 Punkt pro 3 Monate nach 12 Wochen
    const v = vdotFromRace(e.meters, e.seconds) - decay;
    if (!best || v > best.vdot) best = { vdot: Math.round(v * 10) / 10, from: e };
  }
  return best;
}

// Riegel-Prognose
export function riegel(t1, d1, d2) {
  return t1 * Math.pow(d2 / d1, 1.06);
}

// Typischer VDOT-Zuwachs über n Wochen (konservativ, für die Zielzeit-Bewertung)
export function expectedGain(weeks, vdot) {
  const perWeek = vdot < 40 ? 0.18 : vdot < 50 ? 0.12 : 0.08;
  return clamp(weeks * perWeek, 0, 5);
}

export function rateGoal({ vdot, distance, targetSec, weeks }) {
  const need = vdotFromRace(DIST[distance], targetSec);
  const gain = expectedGain(weeks, vdot);
  const gap = need - vdot;
  let level = 'realistisch';
  if (gap > gain * 1.5) level = 'nicht empfohlen';
  else if (gap > gain) level = 'ambitioniert';
  return { need: Math.round(need * 10) / 10, gain: Math.round(gain * 10) / 10, level };
}
