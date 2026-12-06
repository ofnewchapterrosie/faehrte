// Tab „Heute“: Readiness, heutiges Workout, Entscheidung, Ergebnis, nächste Tage
import { db } from '../db.js';
import { S, today, todayWorkout, currentVdot, currentPaces, choose, dosedPreview, weekSummary, runs } from '../coach.js';
import { esc, ring, segBar, legend, workoutMeta, ICONS, SYSTEM_LABEL, SYSTEM_COLOR, openSheet } from './h.js';
import { fmtDateLong, fmtDuration, fmtKm, fmtPace, addDays, diffDays, DOW, weekday, mean } from '../engine/util.js';
import { weekIndexFor, PHASE_LABEL } from '../engine/plan.js';
import { reasonSentence } from '../engine/readiness.js';
import { checkinSheet, feedbackSheet, workoutSheet, testSheet } from './sheets.js';

function minis(t) {
  const w = S.wellness.find((x) => x.date === t) || {};
  const prev = (n, f) => mean(S.wellness.filter((x) => x.date < t && x.date >= addDays(t, -n) && x[f]).map((x) => x[f]));
  const arrow = (v, m, higherGood = true, tol = 0.05) => {
    if (v == null || m == null) return '';
    const d = (v - m) / m;
    if (Math.abs(d) < tol) return '<span class="quiet">→</span>';
    const good = higherGood ? d > 0 : d < 0;
    return `<span style="color:${good ? 'var(--good)' : 'var(--mid)'}">${d > 0 ? '↑' : '↓'}</span>`;
  };
  const sl = w.sleepSec ? `${Math.floor(w.sleepSec / 3600)}:${String(Math.round((w.sleepSec % 3600) / 60)).padStart(2, '0')} h` : '–';
  return `<div class="grid3">
    <div class="mini"><div class="k">Schlaf</div><div class="v">${sl} ${arrow(w.sleepSec, prev(7, 'sleepSec'))}</div></div>
    <div class="mini"><div class="k">HRV</div><div class="v">${w.hrv ? w.hrv + ' ms' : '–'} ${arrow(w.hrv, prev(7, 'hrv'))}</div></div>
    <div class="mini"><div class="k">Ruhepuls</div><div class="v">${w.rhr || '–'} ${arrow(w.rhr, prev(30, 'rhr'), false, 0.04)}</div></div>
  </div>`;
}

function readinessCard(t) {
  const r = S.readiness[t];
  const hasCheckin = !!S.checkins[t];
  if (!r) return '';
  const nights = S.wellness.filter((x) => x.hrv && x.date < t).length;
  const label = r.color === 'none' ? 'Noch keine Daten' : r.color === 'green' ? 'Grün · wie geplant' : r.color === 'yellow' ? 'Gelb · deine Wahl' : r.color === 'red' ? 'Rot · dosiert empfohlen' : 'Erholung empfohlen';
  return `<section class="card" aria-label="Readiness">
    <div class="row top" style="justify-content:flex-start;gap:16px">${ring(r.score, r.color)}
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <span class="chip ${r.color}" style="align-self:flex-start">${label}</span>
        <p style="font-size:14px;line-height:1.4">${esc(reasonSentence(r) || (r.color === 'none' ? 'Mach den Check-in oder synchronisiere Garmin.' : ''))}</p>
        ${r.calibrating ? `<p class="small quiet">Vorläufig · ${Math.min(nights, 14)} von 14 Nächten</p>` : ''}
      </div></div>
    ${minis(t)}
    ${hasCheckin ? '' : '<button class="btn block" data-action="checkin">Morgen-Check-in · 10 Sekunden</button>'}
  </section>`;
}

function decision(w, r) {
  if (!w || w.status === 'done' || w.kind !== 'run') return '';
  const color = r?.color || 'none';
  const show = ['yellow', 'red', 'flag'].includes(color) || w.choice || S.ui?.showChoices === w.id;
  if (!show) return `<div class="row" style="justify-content:center"><button class="linkbtn" data-action="show-choices" data-id="${w.id}">Heute lieber dosieren?</button></div>`;
  const base = w.original ? { ...w, ...w.original } : w;
  const dose = dosedPreview(base, 'dose');
  const rec = dosedPreview(base, 'recovery');
  const recommend = color === 'red' ? 'dose' : color === 'flag' ? 'recovery' : null;
  const btn = (k, title, sub) => `<button type="button" class="btn ${w.choice === k ? 'sel' : recommend === k && !w.choice ? 'rec' : ''}" data-action="choose" data-id="${w.id}" data-c="${k}">${title}<small class="num">${esc(sub)}</small></button>`;
  const opts = [btn('plan', 'Wie geplant', base.title), btn('dose', 'Dosiert', dose.title)];
  if (color === 'red' || color === 'flag' || w.choice === 'recovery') opts.push(btn('recovery', 'Erholung', rec.title));
  const note = w.choice ? { plan: 'Gespeichert: wie geplant.', dose: 'Gespeichert: dosiert.', recovery: 'Gespeichert: Erholung.', short: 'Gespeichert: verkürzt.' }[w.choice] : color === 'yellow' ? 'Beide Optionen sind heute vertretbar.' : color === 'red' ? 'Empfehlung: dosiert. Du entscheidest.' : color === 'flag' ? 'Empfehlung: Erholung. Bei Schmerz oder Krankheit bitte nicht hart trainieren.' : '';
  return `<section aria-label="Entscheidung" style="display:flex;flex-direction:column;gap:8px"><div class="choices">${opts.join('')}</div><p class="small quiet" style="text-align:center">${note}</p></section>`;
}

function workoutCard(w, t) {
  if (!w) {
    const next = S.workouts.find((x) => x.date > t && x.kind === 'run' && x.status === 'planned');
    const strength = S.workouts.find((x) => x.date === t && x.kind === 'strength');
    return `<section class="card"><h2>Ruhetag</h2><p class="small quiet">Erholung gehört zum Training.${next ? ` Nächste Einheit: ${esc(next.title)} am ${DOW[weekday(next.date)]}.` : ''}</p>${strength ? `<div class="list-row"><span>${esc(strength.title)}</span><span class="m num quiet">${fmtDuration(strength.dur)}</span></div>` : ''}</section>`;
  }
  const P = currentPaces();
  const done = w.status === 'done';
  const act = done ? S.activities.find((a) => a.id === w.activityId) : null;
  return `<section class="card" aria-label="Heutiges Workout">
    <div class="row"><h2 style="font-size:22px">${esc(w.title)}</h2><span class="small" style="font-weight:600;color:${SYSTEM_COLOR[w.system]}">${SYSTEM_LABEL[w.system] || ''}</span></div>
    <p class="num small quiet" style="font-size:14px">${workoutMeta(w)}${w.dosed ? ' · dosiert' : ''}</p>
    ${segBar(w.segments)}
    ${legend(w.segments, P)}
    <p style="font-size:14px;line-height:1.4">${esc(w.purpose)}</p>
    ${done ? `<div class="alert ok"><b>Erledigt.</b> ${fmtKm(w.doneKm)} km in ${fmtDuration(w.doneSec)} · Pace ${fmtPace(w.doneSec / (w.doneKm || 1))}/km${w.compliance != null ? ` · Compliance ${w.compliance} %` : ''}</div>${act && act.rpe == null ? `<button class="btn block" data-action="feedback" data-id="${act.id}">Wie war's? Kurzes Feedback</button>` : ''}` : ''}
    <div class="row" style="justify-content:flex-start;gap:16px;flex-wrap:wrap">
      <button class="linkbtn" data-action="detail" data-id="${w.id}">Details</button>
      ${done ? '' : `<button class="linkbtn" data-action="short" data-id="${w.id}">Heute nur 30 Minuten</button><button class="linkbtn" data-action="skip" data-id="${w.id}" style="color:var(--quiet)">Auslassen</button>`}
    </div>
  </section>`;
}

function nextDays(t) {
  const items = S.workouts.filter((x) => x.date > t && x.date <= addDays(t, 3) && !['moved', 'replaced'].includes(x.status));
  if (!items.length) return '';
  return `<section aria-label="Nächste Tage" style="display:flex;flex-direction:column;gap:8px"><h3 class="small quiet" style="font-weight:500;margin-top:4px">Nächste Tage</h3>${items.slice(0, 3).map((w) => `<button class="day" style="text-align:left;width:100%;color:inherit" data-action="detail" data-id="${w.id}"><div class="body"><div class="row"><span class="t"><span class="quiet">${DOW[weekday(w.date)]}</span>&nbsp; ${esc(w.title)}</span><span class="m">${workoutMeta(w)}</span></div>${w.kind === 'run' ? segBar(w.segments, true) : ''}</div></button>`).join('')}</section>`;
}

function banners(t) {
  const out = [];
  const g = S.conns.garmin;
  if (g?.expires) {
    const left = diffDays(t, g.expires);
    if (left <= 7) out.push(`<div class="alert warn">Dein Garmin-Key läuft ${left <= 0 ? 'heute ab oder ist abgelaufen' : `in ${left} Tagen ab`}. <button class="linkbtn" data-action="go" data-to="profile">Neuen Key eintragen</button></div>`);
  }
  if (S.pendingTest) {
    const p = S.pendingTest;
    out.push(`<section class="card accent"><h2>Testergebnis</h2><p class="small">${p.ok ? `VDOT ${String(p.oldVdot).replace('.', ',')} → ${String(p.newVdot).replace('.', ',')}. Neue Paces ansehen und übernehmen?` : 'Der Test war nicht verwertbar.'}</p><button class="btn block" data-action="test-result">Ansehen</button></section>`);
  }
  if (S.syncMsg && !S.syncing) out.push(`<div class="alert">${esc(S.syncMsg)}</div>`);
  return out.join('');
}

export function render(app) {
  const t = today();
  const plan = S.plan;
  const wi = plan ? weekIndexFor(plan, t) : -1;
  const wk = wi >= 0 ? plan.weeks[wi] : null;
  const headLine = !plan ? 'Kein aktiver Plan' : plan.status === 'paused' ? 'Plan pausiert' : wk ? `Woche ${wi + 1} von ${plan.weeks.length} · ${PHASE_LABEL[wk.phase]}` : t < plan.startDate ? 'Plan startet bald' : 'Plan abgeschlossen';
  const w = plan?.status === 'active' ? todayWorkout(t) : null;
  const r = S.readiness[t];
  let body;
  if (!plan) body = `<section class="card"><h2>Kein aktiver Plan</h2><p class="small quiet">Lege ein neues Ziel fest.</p><button class="btn primary block" data-action="new-goal">Ziel festlegen</button></section>`;
  else if (plan.status === 'paused') body = `${readinessCard(t)}<section class="card"><h2>Pausiert seit ${diffDays(plan.pausedAt, t)} Tagen</h2><p class="small quiet">Beim Fortsetzen startet ein Wiedereinstieg mit 70 % Volumen.</p><button class="btn primary block" data-action="resume">Weiter trainieren</button></section>`;
  else body = `${readinessCard(t)}${workoutCard(w, t)}${decision(w, r)}${nextDays(t)}`;
  return `<header class="head"><div><p>${fmtDateLong(t)}</p><h1>${esc(headLine)}</h1></div><button class="avatar" data-action="go" data-to="profile" aria-label="Profil öffnen">${esc((S.profile?.name || 'F')[0].toUpperCase())}</button></header>
  <div class="row"><div class="syncbar" data-syncbar>${S.syncing ? `<span class="spin"></span>${esc(S.syncMsg || 'Synchronisiere')}` : ''}</div><button class="linkbtn small" data-action="sync" style="display:flex;gap:6px;align-items:center">${ICONS.sync} Sync</button></div>
  ${banners(t)}${body}`;
}

export async function maybeCheckin(app) {
  const t = today();
  if (!S.plan || S.checkins[t] || document.querySelector('.sheet')) return;
  if ((await db.setting('checkinPrompted')) === t) return;
  await db.setSetting('checkinPrompted', t);
  checkinSheet(app);
}

export const actions = {
  sync: (el, app) => app.sync(true),
  checkin: (el, app) => checkinSheet(app),
  choose: async (el, app) => { await choose(el.dataset.id, el.dataset.c); app.refresh(); },
  'show-choices': (el, app) => { S.ui = { ...(S.ui || {}), showChoices: el.dataset.id }; app.refresh(); },
  detail: (el, app) => workoutSheet(app, el.dataset.id),
  feedback: (el, app) => feedbackSheet(app, el.dataset.id),
  'test-result': (el, app) => testSheet(app),
};
