// Bottom Sheets: Check-in, Lauf-Feedback, Workout-Details, Verkürzen, Testergebnis, Verschieben
import { S, saveCheckin, saveFeedback, shortenToday, skipWorkout, confirmTest, currentPaces, currentVdot, moveWorkout, previewMove, resumePlan } from '../coach.js';
import { esc, openSheet, closeSheet, toast, segBar, legend, workoutMeta, ZONE_COLOR, SYSTEM_LABEL } from './h.js';
import { fmtDuration, fmtKm, fmtPace, fmtDateLong, fmtDateShort, DOW } from '../engine/util.js';
import { paces, hrZones } from '../engine/vdot.js';
import { startChange } from './onboarding.js';

let draft = {};
const LABELS = ['sehr schlecht', 'schlecht', 'mittel', 'gut', 'sehr gut'];

function scale(key, val) {
  return `<div class="scale" role="radiogroup">${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="${val === n}" aria-label="${LABELS[n - 1]}" class="${val === n ? 'on' : ''}" data-action="ci-set" data-k="${key}" data-v="${n}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="0.6" fill="currentColor"/><circle cx="15" cy="10" r="0.6" fill="currentColor"/><path d="${['M8 17c2-2.5 6-2.5 8 0', 'M8 16.5c2-1.5 6-1.5 8 0', 'M8 15.5h8', 'M8 14.5c2 1.5 6 1.5 8 0', 'M7.5 13.5c2 3 7 3 9 0'][n - 1]}"/></svg></button>`).join('')}</div>`;
}

function renderCheckin() {
  const d = draft;
  const ready = d.legs && d.energy && d.mood;
  return `<h2>Morgen-Check-in</h2>
  <div class="field"><span class="lbl">Beine</span>${scale('legs', d.legs)}</div>
  <div class="field"><span class="lbl">Energie</span>${scale('energy', d.energy)}</div>
  <div class="field"><span class="lbl">Stimmung</span>${scale('mood', d.mood)}</div>
  <label class="switch">Schmerzen?<input type="checkbox" data-bind="ci.painOn" ${d.painOn ? 'checked' : ''}></label>
  ${d.painOn ? `<div class="grid2"><div class="field"><label for="ci-loc">Wo?</label><input class="input" id="ci-loc" data-bind="ci.painLoc" value="${esc(d.painLoc || '')}" placeholder="z. B. Achilles links"></div><div class="field"><label for="ci-pain">Stärke 1–10</label><input class="input num" id="ci-pain" type="number" min="1" max="10" inputmode="numeric" data-bind="ci.pain" value="${d.pain || ''}"></div></div>` : ''}
  <label class="switch">Krank (Fieber, Hals, Magen-Darm)?<input type="checkbox" data-bind="ci.sick" ${d.sick ? 'checked' : ''}></label>
  <button class="btn primary block" data-action="ci-save" ${ready ? '' : 'disabled'}>Speichern</button>`;
}

export function checkinSheet(app) {
  draft = { legs: null, energy: null, mood: null };
  openSheet(renderCheckin());
  checkinSheet._app = app;
}

function rerender(fn) { const s = document.querySelector('.sheet'); if (s) s.innerHTML = '<div class="grab"></div>' + fn(); }

export function feedbackSheet(app, activityId) {
  const a = S.activities.find((x) => x.id === activityId);
  draft = { activityId, rpe: a?.rpe || null, pain: !!a?.pain };
  const render = () => `<h2>Wie war's?</h2><p class="small quiet">${a ? `${fmtKm(a.km)} km am ${fmtDateShort(a.date)}` : ''}</p>
    <div class="field"><span class="lbl">Anstrengung 1 (sehr leicht) bis 10 (maximal)</span><div style="display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="btn ${draft.rpe === n ? 'sel' : ''}" style="min-height:44px;padding:0" data-action="fb-rpe" data-v="${n}">${n}</button>`).join('')}</div></div>
    <label class="switch">Schmerzen beim Laufen?<input type="checkbox" data-bind="fb.pain" ${draft.pain ? 'checked' : ''}></label>
    <button class="btn primary block" data-action="fb-save" ${draft.rpe ? '' : 'disabled'}>Speichern</button>`;
  feedbackSheet._render = render;
  openSheet(render());
  feedbackSheet._app = app;
}

export function workoutSheet(app, id) {
  const w = S.workouts.find((x) => x.id === id);
  if (!w) return;
  const P = currentPaces();
  const z = hrZones(S.profile || {});
  const hrFor = (zone) => (z && z[zone] ? ` · HF ${zone === 'E' ? 'bis ' + z.E[1] : zone === 'I' ? 'ab ' + z.I[0] : z[zone][0] + '–' + z[zone][1]}` : '');
  const steer = S.profile?.steer || 'pace';
  const segs = w.segments.map((s) => {
    const target = s.zone === 'K' ? '' : s.range ? (steer === 'hr' && hrFor(s.zone === 'Pm' ? 'M' : s.zone) ? hrFor(s.zone === 'Pm' ? 'M' : s.zone).slice(3) : `${fmtPace(s.range[0])}–${fmtPace(s.range[1])}/km${hrFor(s.zone === 'Pm' ? 'M' : s.zone === 'P5k' || s.zone === 'P10k' ? 'I' : s.zone === 'Phm' ? 'T' : s.zone)}`) : s.zone === 'P' ? 'locker traben' : s.zone === 'S' ? 'zügig, locker' : s.zone === 'H' ? 'hart bergauf' : s.zone === 'X' ? 'alles geben' : '';
    const amount = s.byDist ? `${s.dist >= 1000 ? fmtKm(s.dist / 1000, s.dist % 1000 ? 1 : 0) + ' km' : s.dist + ' m'}` : fmtDuration(s.dur);
    return `<div class="s"><i style="background:${ZONE_COLOR[s.zone]}"></i><span>${esc(s.label)}<br><span class="small quiet num">${esc(target)}</span></span><span class="num">${amount}</span></div>`;
  });
  const sameWeek = S.workouts.filter((x) => x.week === w.week).map((x) => x.date);
  const monday = w.date;
  openSheet(`<p class="small quiet">${fmtDateLong(w.date)}${w.movedFrom ? ` · verschoben vom ${fmtDateShort(w.movedFrom)}` : ''}</p><h2>${esc(w.title)}</h2>
    <p class="num quiet">${workoutMeta(w)}${w.status === 'done' ? ' · erledigt' : w.status === 'missed' ? ' · verpasst' : w.status === 'skipped' ? ' · ausgelassen' : ''}</p>
    ${w.kind === 'run' ? segBar(w.segments) : ''}
    <p style="line-height:1.45">${esc(w.purpose)}</p>
    ${w.kind === 'run' ? `<div class="seglist">${segs.join('')}</div>` : ''}
    ${w.status === 'planned' ? `<button class="btn block" data-action="move-open" data-id="${w.id}">Verschieben</button>` : ''}
    <button class="btn ghost block" data-action="close-sheet">Schließen</button>`);
}

function movePicker(id) {
  const w = S.workouts.find((x) => x.id === id);
  const plan = S.plan;
  const week = plan.weeks[w.week];
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => { const d = new Date(week.monday + 'T12:00'); d.setDate(d.getDate() + i); return d.toISOString().slice(0, 10); });
  const t = new Date().toISOString().slice(0, 10);
  return `<h2>Verschieben</h2><p class="small quiet">${esc(w.title)} auf einen anderen Tag dieser Woche. Liegt dort schon eine Einheit, werden beide getauscht.</p>
  <div style="display:flex;flex-direction:column;gap:6px">${days.map((d, i) => {
    const other = S.workouts.find((x) => x.date === d && x.kind === 'run' && x.id !== id && !['moved', 'replaced'].includes(x.status));
    const disabled = d === w.date || d < t;
    return `<button class="btn" style="justify-content:space-between" data-action="move-to" data-id="${id}" data-to="${d}" ${disabled ? 'disabled' : ''}><span>${DOW[i]} ${Number(d.slice(8))}.</span><span class="small quiet">${other ? esc(other.title) : 'frei'}</span></button>`;
  }).join('')}</div><button class="btn ghost block" data-action="close-sheet">Abbrechen</button>`;
}

export function testSheet(app) {
  const p = S.pendingTest;
  if (!p) return;
  const oldP = paces(p.oldVdot), newP = p.ok ? paces(p.newVdot) : null;
  const row = (k, l) => `<div class="list-row"><span>${l}</span><span class="num">${fmtPace((oldP[k][0] + oldP[k][1]) / 2)} → <b>${newP ? fmtPace((newP[k][0] + newP[k][1]) / 2) : '–'}</b></span></div>`;
  openSheet(`<h2>3-km-Test vom ${fmtDateShort(p.date)}</h2>
    ${p.ok ? `<p>Test-VDOT ${String(p.testVdot).replace('.', ',')}. Neuer Wert: <b>${String(p.newVdot).replace('.', ',')}</b> (70 % Test, 30 % bisher, höchstens ±3).</p>` : ''}
    ${(p.issues || []).map((i) => `<div class="alert warn">${esc(i)}</div>`).join('')}
    ${p.ok ? `<div class="card tight" style="background:var(--bg)">${row('E', 'Locker')}${row('T', 'Schwelle')}${row('I', 'Intervall')}${row('M', 'Marathon')}</div>
    <button class="btn primary block" data-action="test-accept">Übernehmen</button>` : ''}
    <button class="btn ghost block" data-action="test-reject">${p.ok ? 'Verwerfen' : 'Schließen'}</button>`);
}

export const sheetActions = {
  'ci-set': (el) => { draft[el.dataset.k] = Number(el.dataset.v); rerender(renderCheckin); },
  'ci-save': async (el, app) => {
    const c = { legs: draft.legs, energy: draft.energy, mood: draft.mood, sick: !!draft.sick, pain: draft.painOn ? Number(draft.pain) || 1 : 0, painLoc: draft.painOn ? (draft.painLoc || '').trim() : '' };
    await saveCheckin(c);
    closeSheet(); app.refresh();
  },
  'fb-rpe': (el) => { draft.rpe = Number(el.dataset.v); rerender(feedbackSheet._render); },
  'fb-save': async (el, app) => { await saveFeedback(draft.activityId, { rpe: draft.rpe, pain: !!draft.pain }); closeSheet(); toast('Danke, gespeichert'); app.refresh(); },
  short: async (el, app) => { await shortenToday(el.dataset.id, 30); toast('Auf 30 Minuten verkürzt, Kern bleibt'); app.refresh(); },
  skip: async (el, app) => {
    openSheet(`<h2>Heute auslassen?</h2><p class="quiet">Die Einheit entfällt. Verpasste harte Einheiten verschiebt FÄHRTE, wenn diese Woche noch ein passender Tag frei ist.</p><button class="btn primary block" data-action="skip-confirm" data-id="${el.dataset.id}">Auslassen</button><button class="btn ghost block" data-action="close-sheet">Doch nicht</button>`);
  },
  'skip-confirm': async (el, app) => { await skipWorkout(el.dataset.id); closeSheet(); app.refresh(); },
  'move-open': (el) => { const s = document.querySelector('.sheet'); s.innerHTML = '<div class="grab"></div>' + movePicker(el.dataset.id); },
  'move-to': async (el, app) => {
    const { issues } = previewMove(el.dataset.id, el.dataset.to);
    if (issues.length && !el.dataset.force) {
      const s = document.querySelector('.sheet');
      s.innerHTML = `<div class="grab"></div><h2>Trotzdem verschieben?</h2>${issues.map((i) => `<div class="alert warn">${esc(i.text)}</div>`).join('')}<button class="btn primary block" data-action="move-to" data-id="${el.dataset.id}" data-to="${el.dataset.to}" data-force="1">Ja, verschieben</button><button class="btn ghost block" data-action="close-sheet">Abbrechen</button>`;
      return;
    }
    await moveWorkout(el.dataset.id, el.dataset.to);
    closeSheet(); toast('Verschoben'); app.refresh();
  },
  'test-accept': async (el, app) => { await confirmTest(true); closeSheet(); toast('Neue Paces übernommen'); app.refresh(); },
  'test-reject': async (el, app) => { await confirmTest(false); closeSheet(); app.refresh(); },
  resume: async (el, app) => { await resumePlan(); toast('Willkommen zurück. Wiedereinstieg startet.'); app.refresh(); },
  'new-goal': (el, app) => startChange(app),
  __input: (el) => {
    const k = el.dataset.bind;
    const v = el.type === 'checkbox' ? el.checked : el.value;
    if (k.startsWith('ci.')) { draft[k.slice(3)] = v; if (el.type === 'checkbox') rerender(renderCheckin); }
    if (k.startsWith('fb.')) draft[k.slice(3)] = v;
  },
};
