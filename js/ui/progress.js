// Tab „Fortschritt“: Prognose, VDOT-Verlauf, Wochenkilometer, Readiness, Bestzeiten, Wochenrückblick
import { S, today, currentVdot, weekSummary, runs } from '../coach.js';
import { esc } from './h.js';
import { fmtTime, fmtKm, addDays, diffDays, fmtDateShort, mondayOf, sum, parseDate, MONTHS_SHORT } from '../engine/util.js';
import { raceTime, DIST, DIST_LABEL, vdotFromRace } from '../engine/vdot.js';
import { weekIndexFor } from '../engine/plan.js';

function prognosis() {
  const plan = S.plan;
  if (!plan || plan.goal.distance === 'fit') return '';
  const d = plan.goal.distance, v = currentVdot();
  const fast = raceTime(v + 0.6, DIST[d]), slow = raceTime(v - 0.6, DIST[d]);
  const startMid = raceTime(plan.vdotAtStart || v, DIST[d]), nowMid = raceTime(v, DIST[d]);
  const gain = Math.round((startMid - nowMid) / 60);
  let target = '';
  if (plan.goal.mode === 'target' && plan.goal.targetSec) {
    const need = vdotFromRace(DIST[d], plan.goal.targetSec);
    target = `<p class="small quiet">Zielzeit ${fmtTime(plan.goal.targetSec)} braucht VDOT ${need.toFixed(1).replace('.', ',')}${need <= v ? ', schon erreicht' : `, noch ${(need - v).toFixed(1).replace('.', ',')} Punkte`}.</p>`;
  }
  return `<section class="card" style="gap:6px"><p class="small quiet">Prognose ${DIST_LABEL[d]} · heute</p>
    <p class="num" style="font-size:clamp(26px,8.4vw,40px);font-weight:600;letter-spacing:-0.02em;white-space:nowrap">${fmtTime(fast)}–${fmtTime(slow)}</p>
    ${gain > 0 ? `<p class="small" style="color:var(--good)">${gain} min schneller als zum Planstart</p>` : gain < 0 ? `<p class="small quiet">${-gain} min langsamer als zum Planstart</p>` : '<p class="small quiet">Unverändert seit Planstart</p>'}${target}</section>`;
}

function vdotChart() {
  const pts = S.fitness;
  if (!pts.length) return '';
  const W = 330, H = 120, pad = 10;
  const first = pts[0].date, last = today();
  const span = Math.max(14, diffDays(first, last));
  const vs = pts.map((p) => p.vdot);
  const lo = Math.floor(Math.min(...vs) - 1), hi = Math.ceil(Math.max(...vs) + 1);
  const X = (d) => pad + (diffDays(first, d) / span) * (W - 2 * pad);
  const Y = (v) => H - pad - ((v - lo) / (hi - lo)) * (H - 2 * pad);
  // Treppenkurve: Wert gilt bis zur nächsten Änderung
  let path = '';
  pts.forEach((p, i) => { path += (i ? `H${X(p.date).toFixed(1)}V${Y(p.vdot).toFixed(1)}` : `M${X(p.date).toFixed(1)} ${Y(p.vdot).toFixed(1)}`); });
  path += `H${X(last).toFixed(1)}`;
  const tests = pts.filter((p) => p.source === 'test');
  return `<section class="card"><div class="row"><h2>VDOT</h2><span class="num" style="font-size:22px;font-weight:600">${currentVdot().toFixed(1).replace('.', ',')}</span></div>
    <svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="VDOT-Verlauf von ${vs[0]} auf ${currentVdot()}">
      <line x1="0" x2="${W}" y1="${H - pad}" y2="${H - pad}" stroke="var(--line)"/>
      <line x1="0" x2="${W}" y1="${Y((lo + hi) / 2)}" y2="${Y((lo + hi) / 2)}" stroke="var(--line)" stroke-dasharray="2 4"/>
      <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
      ${tests.map((p) => `<circle cx="${X(p.date)}" cy="${Y(p.vdot)}" r="5" fill="var(--bg)" stroke="var(--mid)" stroke-width="2"/>`).join('')}
      <circle cx="${X(last)}" cy="${Y(currentVdot())}" r="4.5" fill="var(--accent)"/>
    </svg>
    <div class="row small quiet"><span>${fmtDateShort(first)}</span><span><span style="color:var(--mid)">○</span> Testlauf</span><span>heute</span></div></section>`;
}

function weeklyKm() {
  const t = today(), r = runs();
  const weeks = Array.from({ length: 16 }, (_, i) => { const mon = addDays(mondayOf(t), -7 * (15 - i)); return { mon, km: sum(r.filter((a) => a.date >= mon && a.date < addDays(mon, 7)).map((a) => a.km)) }; });
  const max = Math.max(10, ...weeks.map((w) => w.km));
  const avg = sum(weeks.slice(-4).map((w) => w.km)) / 4;
  return `<section class="card"><div class="row"><h2>Wochenkilometer</h2><span class="num small quiet">Ø 4 Wochen ${fmtKm(avg)} km</span></div>
    <div class="bars" style="height:100px">${weeks.map((w, i) => `<div title="${fmtDateShort(w.mon)}: ${fmtKm(w.km)} km"><div class="b" style="height:${Math.max(2, Math.round((w.km / max) * 92))}px;background:${i === 15 ? 'var(--accent)' : 'var(--z-k)'}"></div></div>`).join('')}</div>
    <div class="row small quiet num"><span>vor 16 Wochen</span><span>diese Woche</span></div></section>`;
}

function readiness30() {
  const t = today();
  const days = Array.from({ length: 30 }, (_, i) => S.readiness[addDays(t, -29 + i)]);
  const vals = days.filter((r) => r?.score != null);
  if (!vals.length) return '';
  const c = (r) => !r || r.score == null ? 'var(--line)' : r.color === 'flag' ? 'var(--low)' : r.score >= 70 ? 'var(--good)' : r.score >= 50 ? 'var(--mid)' : 'var(--low)';
  const g = vals.filter((r) => r.score >= 70 && r.color !== 'flag').length, y = vals.filter((r) => r.score >= 50 && r.score < 70 && r.color !== 'flag').length, rd = vals.length - g - y;
  const dosed = vals.filter((r) => r.choice === 'dose' || r.choice === 'recovery').length;
  return `<section class="card"><div class="row"><h2>Readiness · 30 Tage</h2><span class="num small quiet">Ø ${Math.round(sum(vals.map((r) => r.score)) / vals.length)}</span></div>
    <div class="bars" style="height:56px;gap:3px" aria-hidden="true">${days.map((r) => `<div><div class="b" style="height:${r?.score != null ? Math.max(3, Math.round(r.score / 100 * 56)) : 3}px;background:${c(r)}"></div></div>`).join('')}</div>
    <p class="small quiet">${g} grün · ${y} gelb · ${rd} rot${dosed ? ` · ${dosed}× dosiert gewählt` : ''}</p></section>`;
}

function bests() {
  const list = [...(S.profile?.history?.best || [])];
  const r = runs();
  // eigene Läufe als einfache Bestzeiten über ganze Distanzen ergänzen
  for (const [name, m] of [['5K', 5000], ['10K', 10000], ['Half-Marathon', 21097.5]]) {
    const cands = r.filter((a) => a.km * 1000 >= m * 0.99 && a.km * 1000 <= m * 1.03 && a.date >= addDays(today(), -365));
    for (const a of cands) {
      const sec = a.movingSec * (m / (a.km * 1000));
      const cur = list.find((x) => x.name === name);
      if (!cur || sec < cur.seconds) { const i = list.indexOf(cur); const e = { name, meters: m, seconds: sec, date: a.date, fresh: true }; if (i >= 0) list[i] = e; else list.push(e); }
    }
  }
  const tests = S.fitness.filter((f) => f.source === 'test');
  if (!list.length && !tests.length) return '';
  const label = { '1K': '1 km', '1 mile': '1 Meile', '2 mile': '2 Meilen', '5K': '5 km', '10K': '10 km', '15K': '15 km', '10 mile': '10 Meilen', '20K': '20 km', 'Half-Marathon': 'Halbmarathon', '30K': '30 km', Marathon: 'Marathon' };
  return `<section class="card tight"><h2 style="margin:12px 0 4px">Bestzeiten</h2>${list.sort((a, b) => a.meters - b.meters).filter((b) => b.meters >= 1000).map((b) => `<div class="list-row"><span>${label[b.name] || b.name}</span><span class="num">${fmtTime(b.seconds)}${b.fresh ? ' <span class="small" style="color:var(--good)">neu</span>' : ''}</span></div>`).join('')}
  ${tests.map((tt) => `<div class="list-row"><span>3-km-Test <span class="small quiet">${fmtDateShort(tt.date)}</span></span><span class="num">VDOT ${tt.vdot.toFixed(1).replace('.', ',')}</span></div>`).join('')}</section>`;
}

function review() {
  const plan = S.plan;
  if (!plan) return '';
  const cur = weekIndexFor(plan, today());
  const wi = cur - 1;
  if (wi < 0) return '';
  const s = weekSummary(wi);
  if (!s.count) return '';
  const best = S.workouts.filter((w) => w.week === wi && w.status === 'done' && w.hard && w.paceDelta != null).sort((a, b) => b.paceDelta - a.paceDelta)[0];
  const next = plan.weeks[cur];
  return `<section class="card"><h2>Rückblick Woche ${wi + 1}</h2>
    <div class="grid3"><div><p class="num" style="font-size:20px;font-weight:600">${fmtKm(s.done, 0)} km</p><p class="small quiet">von ${fmtKm(s.planned, 0)} geplant</p></div>
    <div><p class="num" style="font-size:20px;font-weight:600">${s.compliance != null ? s.compliance + ' %' : '–'}</p><p class="small quiet">Compliance</p></div>
    <div><p class="num" style="font-size:20px;font-weight:600">${s.dosed}</p><p class="small quiet">dosiert</p></div></div>
    ${best ? `<p style="font-size:14px;line-height:1.4">Bestes Workout: ${esc(best.title)}, ${best.paceDelta >= 0 ? `${Math.round(best.paceDelta * 100)} % schneller` : `${Math.round(-best.paceDelta * 100)} % langsamer`} als vorgegeben.</p>` : ''}
    ${next ? `<p class="small quiet">Diese Woche: rund ${fmtKm(next.km, 0)} km${next.deload ? ', Entlastung' : ''}${next.test ? ', mit 3-km-Test' : ''}.</p>` : ''}</section>`;
}

export function render() {
  const plan = S.plan;
  const since = plan ? `Seit Planstart · ${Math.max(1, Math.ceil((diffDays(plan.startDate, today()) + 1) / 7))} ${Math.ceil((diffDays(plan.startDate, today()) + 1) / 7) > 1 ? 'Wochen' : 'Woche'}` : '';
  return `<header class="head"><div><p>${since}</p><h1>Fortschritt</h1></div></header>${prognosis()}${vdotChart()}${review()}${weeklyKm()}${readiness30()}${bests()}`;
}
export const actions = {};
