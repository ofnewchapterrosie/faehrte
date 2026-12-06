// Tab „Plan“: Wochenliste mit Verschieben per Gedrückthalten, Gesamtansicht mit Phasen und Wochenkilometern
import { S, today, weekSummary, previewMove, moveWorkout } from '../coach.js';
import { esc, segBar, workoutMeta, openSheet, toast } from './h.js';
import { workoutSheet } from './sheets.js';
import { addDays, DOW, fmtKm, weekday, fmtDateShort, MONTHS_SHORT, parseDate } from '../engine/util.js';
import { weekIndexFor, PHASE_LABEL } from '../engine/plan.js';
import { DIST_LABEL } from '../engine/vdot.js';

let view = 'week', weekOffset = 0;
const PC = { base: 'var(--z-e)', build: 'var(--z-t)', spec: 'var(--z-i)', taper: 'var(--z-m)' };
const STATUS = { done: ['erledigt', 'done'], planned: ['', ''], missed: ['verpasst', 'missed'], skipped: ['ausgelassen', 'missed'] };

function dayLabel(d) { const x = parseDate(d); return `${x.getDate()}. ${MONTHS_SHORT[x.getMonth()]}`; }

function weekView(plan, t) {
  const cur = Math.max(0, weekIndexFor(plan, t));
  const wi = Math.min(plan.weeks.length - 1, Math.max(0, cur + weekOffset));
  const wk = plan.weeks[wi];
  const sum = weekSummary(wi);
  const hasWorkouts = S.workouts.some((w) => w.week === wi);
  const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const date = addDays(wk.monday, i);
    const items = S.workouts.filter((w) => w.date === date && !['moved', 'replaced'].includes(w.status));
    const isToday = date === t;
    if (!items.length) return `<div class="day rest${isToday ? ' today' : ''}" data-date="${date}"><div class="d"><div class="dw">${DOW[i]}</div><div class="dn">${Number(date.slice(8))}</div></div><div class="body"><span class="t quiet">${date < plan.startDate ? '–' : 'Ruhetag'}</span></div></div>`;
    return items.map((w) => {
      const st = isToday && w.status === 'planned' ? ['heute', 'today'] : STATUS[w.status] || ['', ''];
      return `<div class="day${isToday ? ' today' : ''}${w.status === 'done' ? ' done' : ''}" data-date="${date}" data-id="${w.id}" data-draggable="${w.status === 'planned' && date >= t ? 1 : 0}" role="button" tabindex="0" aria-label="${esc(w.title)}, ${DOW[i]}">
        <div class="d"><div class="dw">${DOW[i]}</div><div class="dn">${Number(date.slice(8))}</div></div>
        <div class="body"><div class="row"><span class="t">${esc(w.title)}${w.dosed ? ' <span class="small quiet">dosiert</span>' : ''}</span><span class="m">${workoutMeta(w)}</span></div>${w.kind === 'run' ? segBar(w.segments, true) : ''}</div>
        ${st[0] ? `<span class="chip ${st[1]}">${st[0]}</span>` : ''}</div>`;
    }).join('');
  }).join('');
  const hard = Math.round(sum.hardShare * 100);
  return `<section class="card">
      <div class="row"><button class="linkbtn" data-action="wk" data-d="-1" ${wi === 0 ? 'disabled' : ''} aria-label="Vorige Woche">‹</button>
      <div style="text-align:center"><h2>Woche ${wi + 1} · ${dayLabel(wk.monday)}–${dayLabel(addDays(wk.monday, 6))}</h2><p class="small quiet">${PHASE_LABEL[wk.phase]}${wk.deload ? ' · Entlastung' : ''}${wk.test ? ' · mit Test' : ''}</p></div>
      <button class="linkbtn" data-action="wk" data-d="1" ${wi >= plan.weeks.length - 1 ? 'disabled' : ''} aria-label="Nächste Woche">›</button></div>
      ${hasWorkouts ? `<div class="row"><span class="small quiet">Gelaufen / geplant</span><span class="num small">${fmtKm(sum.done)} / ${fmtKm(sum.planned)} km</span></div>
      <div class="seg thin" aria-hidden="true" style="height:8px"><div style="flex:${100 - hard};background:var(--z-e)"></div><div style="flex:${Math.max(1, hard)};background:var(--z-i)"></div></div>
      <p class="small quiet">${100 - hard} % locker · ${hard} % intensiv</p>` : `<p class="small quiet">Geplant: rund ${fmtKm(wk.km, 0)} km. Die Einheiten entstehen, wenn die Woche näher rückt.</p>`}
    </section>
    <section aria-label="Tage" style="display:flex;flex-direction:column;gap:8px" data-daylist>${rows}</section>
    <p class="small quiet" style="text-align:center">Gedrückt halten und ziehen, um eine Einheit zu verschieben. Antippen zeigt Details.</p>`;
}

function allView(plan, t) {
  const cur = weekIndexFor(plan, t);
  const maxKm = Math.max(...plan.weeks.map((w) => w.km));
  const phases = ['base', 'build', 'spec', 'taper'].map((p) => [p, plan.weeks.filter((w) => w.phase === p).length]).filter(([, n]) => n);
  return `<section class="card"><h2>${plan.weeks.length} Wochen in ${phases.length} Phasen</h2>
    <div style="display:flex;gap:3px;height:32px;font-size:11px;font-weight:600;color:#0E0F11">${phases.map(([p, n]) => `<div style="flex:${n};background:${PC[p]};border-radius:6px;display:flex;align-items:center;justify-content:center;overflow:hidden">${n >= 2 ? PHASE_LABEL[p] : ''}</div>`).join('')}</div>
    <div class="legend">${phases.map(([p, n]) => `<span><span class="dot" style="background:${PC[p]}"></span>${PHASE_LABEL[p]} ${n} W.</span>`).join('')}</div></section>
  <section class="card"><div class="row"><h2>Wochenkilometer</h2><span class="num small quiet">Spitze ${fmtKm(maxKm, 0)} km</span></div>
    <div class="bars" style="height:150px">${plan.weeks.map((w) => {
      const done = weekSummary(w.idx).done;
      const isCur = w.idx === cur;
      return `<div title="Woche ${w.idx + 1}: ${fmtKm(w.km, 0)} km"><span style="font-size:9px;color:var(--mid);height:12px">${w.test ? '▲' : ''}</span><div class="b" style="height:${Math.round((w.km / maxKm) * 120)}px;background:${isCur ? 'var(--accent)' : w.idx < cur ? 'var(--z-k)' : 'var(--surface-2)'};position:relative">${done && w.idx <= cur ? `<div style="position:absolute;bottom:0;left:0;right:0;height:${Math.min(100, Math.round((done / w.km) * 100))}%;background:var(--z-e);border-radius:3px;opacity:.75"></div>` : ''}</div></div>`;
    }).join('')}</div>
    <div class="row small quiet num"><span>W1</span><span>${cur >= 0 ? `W${cur + 1} heute` : ''}</span><span>W${plan.weeks.length}</span></div>
    <p class="small quiet"><span style="color:var(--mid)">▲</span> 3-km-Test · grün: gelaufen · jede 4. Woche ist Entlastung</p></section>
  ${plan.goal.raceDate ? `<section class="card"><div class="row"><span>${DIST_LABEL[plan.goal.distance]}</span><span class="num">${fmtDateShort(plan.goal.raceDate)}</span></div></section>` : ''}`;
}

export function render(app) {
  const plan = S.plan, t = today();
  const sub = plan ? (plan.goal.distance === 'fit' ? 'Fit bleiben' : `${DIST_LABEL[plan.goal.distance]} · ${fmtDateShort(plan.goal.raceDate)}`) : '';
  if (!plan) return `<header class="head"><div><h1>Plan</h1></div></header><section class="card"><p>Noch kein Plan.</p><button class="btn primary" data-action="new-goal">Ziel festlegen</button></section>`;
  return `<header class="head"><div><p>${esc(sub)}</p><h1>Dein Plan</h1></div></header>
  <div class="tabs2" role="group" aria-label="Ansicht"><button type="button" data-action="pv" data-v="week" class="${view === 'week' ? 'on' : ''}">Woche</button><button type="button" data-action="pv" data-v="all" class="${view === 'all' ? 'on' : ''}">Gesamt</button></div>
  ${plan.status === 'paused' ? '<div class="alert warn">Der Plan ist pausiert.</div>' : ''}
  ${view === 'week' ? weekView(plan, t) : allView(plan, t)}`;
}

// Verschieben per Gedrückthalten und Ziehen
export function mount(root, app) {
  const list = root.querySelector('[data-daylist]');
  if (!list) return;
  let timer = null, drag = null, startY = 0, moved = false;
  const clear = () => { clearTimeout(timer); timer = null; };
  list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.day[data-id]');
    if (!row) return;
    startY = e.clientY; moved = false;
    if (row.dataset.draggable !== '1') return;
    timer = setTimeout(() => {
      drag = { row, id: row.dataset.id, from: row.dataset.date, target: null };
      row.classList.add('dragging');
      try { row.setPointerCapture(e.pointerId); } catch { /* */ }
      navigator.vibrate?.(15);
    }, 380);
  });
  list.addEventListener('pointermove', (e) => {
    if (Math.abs(e.clientY - startY) > 8) moved = true;
    if (!drag) { if (moved) clear(); return; }
    e.preventDefault();
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.day[data-date]');
    list.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    if (el && el.dataset.date !== drag.from && el.dataset.date >= today()) { el.classList.add('drop'); drag.target = el.dataset.date; } else drag.target = null;
  });
  const end = async (e) => {
    clear();
    if (!drag) {
      const row = e.target.closest('.day[data-id]');
      if (row && !moved && e.type === 'pointerup') workoutSheet(app, row.dataset.id);
      return;
    }
    const d = drag; drag = null;
    list.querySelectorAll('.drop,.dragging').forEach((x) => x.classList.remove('drop', 'dragging'));
    if (!d.target) return;
    const { issues, swapWith } = previewMove(d.id, d.target);
    if (issues.length) {
      openSheet(`<h2>Trotzdem verschieben?</h2>${issues.map((i) => `<div class="alert warn">${esc(i.text)}</div>`).join('')}<button class="btn primary block" data-action="move-to" data-id="${d.id}" data-to="${d.target}" data-force="1">Ja, verschieben</button><button class="btn ghost block" data-action="close-sheet">Abbrechen</button>`);
      return;
    }
    await moveWorkout(d.id, d.target);
    toast(swapWith ? 'Getauscht' : 'Verschoben');
    app.refresh();
  };
  list.addEventListener('pointerup', end);
  list.addEventListener('pointercancel', () => { clear(); if (drag) { drag.row.classList.remove('dragging'); drag = null; } });
  list.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const row = e.target.closest('.day[data-id]'); if (row) workoutSheet(app, row.dataset.id); } });
  list.addEventListener('contextmenu', (e) => { if (e.target.closest('.day[data-id]')) e.preventDefault(); });
}

export const actions = {
  pv: (el, app) => { view = el.dataset.v; app.refresh(); },
  wk: (el, app) => { weekOffset += Number(el.dataset.d); app.refresh(); },
};
