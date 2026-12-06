// Tageskreis: Readiness-Score 0–100 aus HRV, Schlaf, Ruhepuls, Trainingslast und Check-in.
import { clamp, mean, sd, median, addDays, fmtDuration } from './util.js';

export const WEIGHTS = { hrv: 0.30, sleep: 0.25, rhr: 0.15, load: 0.15, checkin: 0.15 };
const fmtPct = (x) => `${Math.round(Math.abs(x) * 100)} %`;

// Trainingslast einer Aktivität: Minuten × Intensitätsfaktor (aus HF relativ zur Schwelle, sonst RPE)
export function activityLoad(a, profile = {}) {
  const min = (a.movingSec || a.durSec || 0) / 60;
  let f = 1;
  if (a.avgHr && profile.lthr) f = clamp((a.avgHr / profile.lthr) ** 3, 0.5, 1.6);
  else if (a.avgHr && profile.maxHr) f = clamp((a.avgHr / (profile.maxHr * 0.9)) ** 3, 0.5, 1.6);
  else if (a.rpe) f = clamp(a.rpe / 5, 0.5, 1.8);
  return min * f;
}

export function loadRatio(activities, today, profile) {
  const dayLoad = (from, to) => activities.filter((a) => a.date > from && a.date <= to).reduce((s, a) => s + activityLoad(a, profile), 0);
  const acute = dayLoad(addDays(today, -7), today) / 7;
  const chronic = dayLoad(addDays(today, -28), today) / 28;
  return { acute, chronic, ratio: chronic > 0 ? acute / chronic : null };
}

function minutesOfDay(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// wellness: Liste {date, hrv, rhr, sleepSec, sleepScore, deepSec, remSec, wake}
export function computeReadiness({ today, wellness, checkin, yesterdayCheckin, activities, profile }) {
  const byDate = Object.fromEntries(wellness.map((w) => [w.date, w]));
  const w = byDate[today] || {};
  const prior = (n) => wellness.filter((x) => x.date < today && x.date >= addDays(today, -n));
  const parts = {}, notes = [], flags = [];
  const hrvHist = prior(60).filter((x) => x.hrv).map((x) => Math.log(x.hrv));
  const calibrating = hrvHist.length < 14;

  // HRV
  let hrvZ = null;
  if (w.hrv && hrvHist.length >= 5) {
    const last7 = prior(7).filter((x) => x.hrv).map((x) => Math.log(x.hrv));
    const m7 = mean(last7.length >= 3 ? last7 : hrvHist);
    const s = Math.max(sd(hrvHist) || 0, 0.04);
    hrvZ = (Math.log(w.hrv) - m7) / s;
    parts.hrv = clamp(75 + 25 * hrvZ, 0, 100);
    const rel = w.hrv / Math.exp(m7) - 1;
    if (Math.abs(rel) >= 0.07) notes.push({ w: Math.abs(rel), text: `HRV ${fmtPct(rel)} ${rel < 0 ? 'unter' : 'über'} deinem 7-Tage-Mittel` });
  }

  // Schlaf
  if (w.sleepSec) {
    const need = (profile.sleepNeedH || 7.5) * 3600;
    let s = 0.5 * clamp((100 * w.sleepSec) / need, 0, 100), wsum = 0.5;
    if (w.sleepScore != null) { s += 0.3 * w.sleepScore; wsum += 0.3; }
    if (w.deepSec != null && w.remSec != null) { s += 0.2 * clamp(((w.deepSec + w.remSec) / w.sleepSec / 0.4) * 100, 0, 100); wsum += 0.2; }
    s /= wsum;
    const wakes = prior(14).map((x) => minutesOfDay(x.wake)).filter((x) => x != null);
    const wk = minutesOfDay(w.wake);
    if (wk != null && wakes.length >= 5) {
      const dev = Math.abs(wk - median(wakes));
      if (dev > 30) s -= Math.min(20, (dev - 30) / 3);
    }
    parts.sleep = clamp(s, 0, 100);
    if (w.sleepSec < need * 0.88) notes.push({ w: 1 - w.sleepSec / need, text: `${fmtDuration(w.sleepSec)} Schlaf` });
  }

  // Ruhepuls
  const rhrHist = prior(30).filter((x) => x.rhr).map((x) => x.rhr);
  let rhrDiff = null;
  if (w.rhr && rhrHist.length >= 5) {
    rhrDiff = w.rhr - mean(rhrHist);
    parts.rhr = clamp(90 - 10 * rhrDiff, 0, 100);
    if (rhrDiff >= 3) notes.push({ w: rhrDiff / 10, text: `Ruhepuls ${Math.round(rhrDiff)} Schläge über dem Mittel` });
  }

  // Last
  const lr = loadRatio(activities, today, profile);
  if (lr.ratio != null) {
    const r = lr.ratio;
    parts.load = r <= 1 ? 90 : r <= 1.3 ? 90 - (r - 1) * 100 : clamp(60 - (r - 1.3) * 150, 0, 60);
    notes.push({ w: r > 1.3 ? 0.5 : 0.01, text: r > 1.3 ? `Trainingslast hoch (${r.toFixed(2).replace('.', ',')})` : 'Trainingslast im Rahmen' });
  } else parts.load = 75;

  // Check-in
  if (checkin && checkin.legs) {
    const avg = mean([checkin.legs, checkin.energy, checkin.mood].filter(Boolean));
    parts.checkin = ((avg - 1) / 4) * 100;
    if (avg <= 2.5) notes.push({ w: 0.4, text: 'Du fühlst dich heute nicht frisch' });
  }

  // Warnsignale
  if (checkin?.sick) flags.push('Krankheitssymptome angegeben');
  if (checkin?.pain >= 4) flags.push(`Schmerz ${checkin.pain} von 10${checkin.painLoc ? ` (${checkin.painLoc})` : ''}`);
  else if (checkin?.pain > 0 && yesterdayCheckin?.pain > 0 && checkin.painLoc && checkin.painLoc === yesterdayCheckin.painLoc) flags.push(`Schmerz an derselben Stelle (${checkin.painLoc}) seit 2 Tagen`);
  if (rhrDiff != null && rhrDiff >= 7 && hrvZ != null && hrvZ < -1) flags.push('Ruhepuls deutlich erhöht und HRV unter dem Normalband');

  // Gewichtung
  let weights = { ...WEIGHTS };
  if (calibrating) weights = { checkin: 0.5, load: 0.5, sleep: parts.sleep != null ? 0.3 : 0 };
  let tot = 0, wsum = 0;
  for (const k in weights) if (parts[k] != null && weights[k]) { tot += parts[k] * weights[k]; wsum += weights[k]; }
  const onlyLoad = Object.keys(parts).filter((k) => k !== 'load').length === 0;
  const score = wsum && !onlyLoad ? Math.round(tot / wsum) : null;

  let color = score == null ? 'none' : score >= 70 ? 'green' : score >= 50 ? 'yellow' : 'red';
  if (flags.length) color = 'flag';
  notes.sort((a, b) => b.w - a.w);
  const reasons = flags.length ? flags : notes.slice(0, 3).map((n) => n.text);
  const verdict = { green: 'Wie geplant', yellow: 'Deine Wahl', red: 'Dosiert empfohlen', flag: 'Erholung empfohlen', none: 'Noch keine Daten' }[color];
  return { date: today, score, color, verdict, parts, flags, reasons, calibrating, ratio: lr.ratio, hrvZ, rhrDiff };
}

export function reasonSentence(r) {
  if (!r.reasons.length) return r.color === 'green' ? 'Alle Werte im Normalbereich.' : '';
  return r.reasons.join(', ') + '.';
}
