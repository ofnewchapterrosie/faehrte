// Onboarding in 9 Schritten, inklusive Einsteiger-Anleitungen für Garmin und Strava
import { db } from '../db.js';
import { S, loadAll, sync, analyzeHistory, addFitness, startPlan, currentVdot } from '../coach.js';
import { appUrl, appDomain } from '../config.js';
import { esc, toast, copyText, segBar, workoutMeta, SYSTEM_COLOR } from './h.js';
import { isoDate, addDays, fmtTime, fmtKm, fmtPace, DOW, DOW_LONG, fmtDateShort, diffDays, clamp } from '../engine/util.js';
import { DIST, DIST_LABEL, vdotFromRace, rateGoal, raceTime, paces, expectedGain } from '../engine/vdot.js';
import { createPlan, buildWeek, checkGoal, PHASE_LABEL } from '../engine/plan.js';
import { testGarmin } from '../sync/garmin.js';
import * as strava from '../sync/strava.js';

export const noNav = true;
let OB = null;
const EFFORT_LABEL = { '1K': '1 km', '1 mile': '1 Meile', '2 mile': '2 Meilen', '5K': '5 km', '10K': '10 km', '15K': '15 km', '10 mile': '10 Meilen', '20K': '20 km', 'Half-Marathon': 'Halbmarathon', '30K': '30 km', Marathon: 'Marathon' };
const STEPS = ['Willkommen', 'Über dich', 'Garmin', 'Strava', 'Profil', 'Ziel', 'Woche', 'Steuerung', 'Vorschau'];

const defaults = () => ({
  step: 0, sub: 1,
  about: { name: '', birthYear: '', sex: '', height: '', weight: '', years: '2', injuries: '', injuredNow: false },
  garmin: { ok: false, expiresDays: 90 },
  strava: { ok: false, skipped: false, clientId: '', clientSecret: '' },
  analysis: null, excluded: [], manual: null,
  goal: { distance: 'hm', raceDate: addDays(isoDate(), 98), weeks: 12, mode: 'best', targetSec: null },
  days: { run: [1, 3, 6], long: 6, strength: [], hills: false, maxMin: {} },
  control: { steer: 'pace', sleepNeedH: 7.5, maxHr: '', lthr: '' },
});

async function save() { await db.setSetting('ob', OB); }

export async function init(app, ob) {
  OB = ob || defaults();
  if (await db.setting('stravaJustConnected')) {
    await db.setSetting('stravaJustConnected', null);
    OB.step = 3; OB.sub = 6; OB.strava.ok = true; OB.strava.error = null;
    await loadAll();
    try {
      const list = await strava.fetchActivities(S.conns.strava, Math.floor(Date.now() / 1000) - 60 * 86400, 1);
      OB.strava.last = list.sort((a, b) => (a.start < b.start ? 1 : -1))[0] || null;
    } catch { OB.strava.last = null; }
    await save();
  }
  const err = await db.setting('stravaError');
  if (err) { OB.step = 3; OB.strava.error = err; OB.sub = err === 'badrequest' ? 5 : err === 'athletes' ? 2 : 6; await db.setSetting('stravaError', null); await save(); }
}

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

function top(back = true) {
  const first = OB.returnTo ? 5 : 0;
  const range = OB.returnTo ? STEPS.slice(5) : STEPS;
  const idx = OB.step - first;
  return `<div class="ob-top">${back && OB.step > first ? '<button class="linkbtn" data-action="ob-back" aria-label="Zurück">‹ Zurück</button>' : '<span></span>'}<div class="progress" aria-label="Schritt ${idx + 1} von ${range.length}">${range.map((_, i) => `<span class="${i <= idx ? 'on' : ''}"></span>`).join('')}</div>${OB.returnTo ? '<button class="linkbtn" data-action="ob-cancel">Abbrechen</button>' : ''}</div>`;
}

export function render() {
  const fn = [welcome, about, garminStep, stravaStep, analysisStep, goalStep, weekStep, controlStep, previewStep][OB.step];
  return `<div class="ob" style="display:flex;flex-direction:column;gap:18px;min-height:calc(100dvh - 60px)">${top()}${fn()}</div>`;
}

// ---------- 1 Willkommen ----------
function welcome() {
  return `<div style="display:flex;flex-direction:column;gap:14px;margin-top:24px">
    <svg width="56" height="56" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#17191C"/><ellipse cx="25" cy="38" rx="7" ry="10" fill="#FF5B2E" transform="rotate(-12 25 38)"/><ellipse cx="40" cy="24" rx="7" ry="10" fill="#FF5B2E" transform="rotate(-12 40 24)"/></svg>
    <h1>FÄHRTE</h1><p class="lead">Deine Spur zum Ziel. Ein Laufplan, der sich jeden Tag an deinen Schlaf, deine Erholung und deine Leistung anpasst.</p>
    <div class="alert">Deine Daten bleiben auf diesem Handy. Es gibt keinen zentralen Server, der sie speichert.</div>
    ${isStandalone() ? '' : `<div class="card"><h2>Erst auf den Home-Bildschirm</h2><p class="small quiet" style="line-height:1.5">${isIOS() ? 'Tippe unten in Safari auf <b>Teilen</b> und dann auf <b>Zum Home-Bildschirm</b>. Öffne FÄHRTE danach über das neue Symbol.' : 'Öffne das Browser-Menü (drei Punkte) und wähle <b>App installieren</b> oder <b>Zum Startbildschirm hinzufügen</b>.'} So bleiben deine Daten dauerhaft gespeichert.</p></div>`}
  </div>
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next">Los geht's</button></div>`;
}

// ---------- 2 Über dich ----------
function about() {
  const a = OB.about;
  const f = (k, label, type = 'text', extra = '') => `<div class="field"><label for="ob-${k}">${label}</label><input class="input" id="ob-${k}" type="${type}" data-bind="about.${k}" value="${esc(a[k])}" ${extra}></div>`;
  return `<h1>Über dich</h1><p class="lead">Damit Plan und Herzfrequenzbereiche zu dir passen.</p>
  ${f('name', 'Vorname', 'text', 'autocomplete="given-name"')}
  <div class="grid2">${f('birthYear', 'Geburtsjahr', 'number', 'inputmode="numeric"')}<div class="field"><label for="ob-sex">Geschlecht</label><select class="input" id="ob-sex" data-bind="about.sex"><option value="">–</option>${[['m', 'männlich'], ['w', 'weiblich'], ['d', 'divers']].map(([v, l]) => `<option value="${v}" ${a.sex === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  <div class="grid2">${f('height', 'Größe in cm', 'number', 'inputmode="numeric"')}${f('weight', 'Gewicht in kg', 'number', 'inputmode="decimal"')}</div>
  <div class="field"><label for="ob-years">Seit wann läufst du regelmäßig?</label><select class="input" id="ob-years" data-bind="about.years">${[['0.5', 'unter 1 Jahr'], ['2', '1 bis 3 Jahre'], ['5', 'mehr als 3 Jahre']].map(([v, l]) => `<option value="${v}" ${a.years === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="field"><label for="ob-inj">Verletzungen der letzten 12 Monate (Körperbereich)</label><input class="input" id="ob-inj" data-bind="about.injuries" value="${esc(a.injuries)}" placeholder="z. B. Achillessehne links"></div>
  <label class="switch">Aktuell Beschwerden?<input type="checkbox" data-bind="about.injuredNow" ${a.injuredNow ? 'checked' : ''}></label>
  ${a.injuredNow ? '<div class="alert warn">Der Plan startet mit 80 % Volumen und ohne Intervalle in den ersten 2 Wochen. Lass Beschwerden bitte ärztlich abklären.</div>' : ''}
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next" ${a.name.trim() ? '' : 'disabled'}>Weiter</button></div>`;
}

// ---------- 3 Garmin ----------
function garminStep() {
  const g = OB.garmin;
  return `<h1>Garmin verbinden</h1><p class="lead">FÄHRTE liest Schlaf, HRV und Ruhepuls von deiner Uhr. Dafür brauchst du einen persönlichen Schlüssel aus Garmin Connect. Das dauert 2 Minuten.</p>
  <ol class="steps">
    <li><span>Öffne <b>Garmin Connect im Browser</b> (nicht in der App) und melde dich an.<br><a href="https://connect.garmin.com/modern/settings" target="_blank" rel="noopener">connect.garmin.com öffnen</a></span></li>
    <li><span>Gehe zu <b>Einstellungen</b> und ganz unten zu <b>Personal API Key</b>.</span></li>
    <li><span>Tippe auf <b>Create Key</b> bzw. <b>Schlüssel erstellen</b> und wähle eine Laufzeit. Der Schlüssel wird nur einmal angezeigt.</span></li>
    <li><span>Kopiere ihn und füge ihn hier ein.</span></li>
  </ol>
  <div class="field"><label for="ob-gkey">Personal API Key</label><input class="input" id="ob-gkey" data-bind="garmin.key" value="${esc(g.key || '')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Schlüssel einfügen"></div>
  <div class="field"><label for="ob-gexp">Laufzeit, die du gewählt hast</label><select class="input" id="ob-gexp" data-bind="garmin.expiresDays">${[[30, '30 Tage'], [90, '90 Tage'], [180, '180 Tage'], [365, '1 Jahr']].map(([v, l]) => `<option value="${v}" ${Number(g.expiresDays) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  ${g.error ? `<div class="alert err">${esc(g.error)}</div>` : ''}
  ${g.ok ? `<div class="alert ok"><b>Verbunden.</b> ${esc(g.preview || 'Daten empfangen.')}</div>` : ''}
  <div class="ob-actions">
    ${g.ok ? '<button class="btn primary block" data-action="ob-next">Weiter</button>' : `<button class="btn primary block" data-action="ob-garmin-test" ${g.key ? '' : 'disabled'}>${g.testing ? 'Prüfe …' : 'Verbinden und testen'}</button>`}
    ${g.ok ? '' : '<button class="btn ghost block" data-action="ob-skip-garmin">Später einrichten</button>'}
  </div>`;
}

// ---------- 4 Strava ----------
function stravaStep() {
  const s = OB.strava, n = OB.sub;
  const name = `FÄHRTE ${OB.about.name || ''}`.trim();
  const copy = (v, key = false) => `<div class="copy${key ? ' key' : ''}"><code>${esc(v)}</code><button type="button" data-action="copy" data-text="${esc(v)}">Kopieren</button></div>`;
  const head = `<h1>Strava verbinden</h1><p class="small quiet">Schritt ${n} von 6</p>`;
  const errMap = { badrequest: 'Strava hat Client ID oder Secret nicht akzeptiert. Bitte beide noch einmal kopieren und einfügen.', athletes: 'Diese Strava-App ist schon mit einem anderen Konto verbunden. Jede Person braucht ihre eigene Strava-App.', denied: 'Du hast die Freigabe bei Strava abgelehnt. Tippe erneut auf „Mit Strava verbinden“ und dann auf „Authorize“.', redirect: 'Die Domain bei Strava stimmt nicht. Kopiere sie hier und ersetze den Eintrag unter „Authorization Callback Domain“.', other: 'Die Verbindung hat nicht geklappt. Prüfe deine Internetverbindung und versuche es erneut.' };
  const err = s.error ? `<div class="alert err">${esc(errMap[s.error] || errMap.other)}</div>` : '';
  const nav = (next = 'Weiter', disabled = false) => `<div class="ob-actions"><button class="btn primary block" data-action="ob-sub" data-d="1" ${disabled ? 'disabled' : ''}>${next}</button>${n === 1 ? '<button class="btn ghost block" data-action="ob-skip-strava">Später einrichten</button>' : '<button class="btn ghost block" data-action="ob-sub" data-d="-1">Einen Schritt zurück</button>'}</div>`;
  if (n === 1) return `${head}<p class="lead">Strava gibt deine Daten nur an Apps heraus, die du selbst freischaltest. Dafür legst du einmalig einen eigenen Zugang an. Kostet nichts, dauert 3 Minuten.</p><div class="alert">Am Computer geht es am bequemsten, am Handy funktioniert es auch. Garmin liefert deine Läufe übrigens auch ohne Strava.</div>${nav("Los geht's")}`;
  if (n === 2) return `${head}${err}<p class="lead">Öffne die Strava-Einstellungen für Entwickler im <b>Browser</b>, nicht in der Strava-App.</p><a class="btn block" href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api öffnen</a><p class="small quiet" style="line-height:1.5">Siehst du eine Anmeldeseite? Melde dich mit deinem normalen Strava-Konto an. Danach siehst du die Seite „My API Application“.</p>${nav('Seite ist offen')}`;
  if (n === 3) return `${head}${err}<p class="lead">Fülle das Formular so aus. Die Feldnamen stehen genau so auf der Strava-Seite.</p>
    <div class="shot">
      <div class="f"><b>Application Name</b>${copy(name)}</div>
      <div class="f"><b>Category</b><span>Training auswählen</span></div>
      <div class="f"><b>Club</b><span class="quiet">leer lassen</span></div>
      <div class="f"><b>Website</b>${copy(appUrl())}</div>
      <div class="f"><b>Application Description</b>${copy('Private Laufplanung')}</div>
      <div class="f mark"><b>Authorization Callback Domain · wichtig</b>${copy(appDomain(), true)}<span class="small quiet">Ohne https:// und ohne Schrägstrich.</span></div>
    </div><p class="small quiet">Dann die Nutzungsbedingungen abhaken und <b>Create</b> tippen.</p>${nav('Erledigt')}`;
  if (n === 4) return `${head}<p class="lead">Fragt Strava nach einem Bild für die App? Speichere dieses Icon und lade es dort hoch. Wenn nicht, einfach weiter.</p><a class="btn block" href="icons/icon-512.png" download="faehrte-icon.png">Icon speichern</a>${nav('Weiter')}`;
  if (n === 5) {
    const idOk = /^\d{3,10}$/.test((s.clientId || '').trim()), secOk = /^[a-z0-9]{20,64}$/i.test((s.clientSecret || '').trim());
    return `${head}${err}<p class="lead">Auf der Strava-Seite stehen jetzt <b>Client ID</b> (eine Zahl) und <b>Client Secret</b> (hinter „show“). Kopiere beide hierher.</p>
    <div class="field"><label for="ob-cid">Client ID</label><input class="input num" id="ob-cid" inputmode="numeric" data-bind="strava.clientId" value="${esc(s.clientId)}" autocomplete="off"></div>
    ${s.clientId && !idOk ? '<p class="small" style="color:var(--low)">Die Client ID besteht nur aus Ziffern.</p>' : ''}
    <div class="field"><label for="ob-csec">Client Secret</label><input class="input num" id="ob-csec" data-bind="strava.clientSecret" value="${esc(s.clientSecret)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    ${s.clientSecret && !secOk ? '<p class="small" style="color:var(--low)">Das Secret ist eine lange Kette aus Buchstaben und Ziffern.</p>' : ''}
    <div class="ob-actions"><button class="btn primary block" data-action="ob-sub" data-d="1" ${idOk && secOk ? '' : 'disabled'}>Weiter</button><button class="btn ghost block" data-action="ob-sub" data-d="-1">Einen Schritt zurück</button></div>`;
  }
  // 6
  if (s.ok) return `${head}<div class="alert ok"><b>Verbunden.</b> ${s.last ? `Dein letzter Lauf: ${fmtKm(s.last.km)} km am ${fmtDateShort(s.last.date)}.` : 'Strava ist bereit.'}</div><div class="ob-actions"><button class="btn primary block" data-action="ob-next">Weiter</button></div>`;
  return `${head}${err}<p class="lead">Letzter Schritt: Strava fragt dich, ob FÄHRTE deine Läufe lesen darf. Tippe dort auf <b>Authorize</b>, danach geht es automatisch hierher zurück.</p>
  ${s.error === 'redirect' ? copy(appDomain(), true) : ''}
  <div class="ob-actions"><button class="btn primary block" data-action="ob-strava-connect">Mit Strava verbinden</button><button class="btn ghost block" data-action="ob-sub" data-d="-1">Einen Schritt zurück</button><button class="linkbtn" data-action="ob-strava-redirect-help">Strava zeigt „redirect_uri invalid“?</button></div>`;
}

// ---------- 5 Analyse ----------
function analysisStep() {
  const a = OB.analysis;
  if (!a || OB.analyzing) return `<h1>Dein Läuferprofil</h1><div class="card"><div class="syncbar"><span class="spin"></span>${esc(OB.analyzeMsg || 'Lade deine Läufe …')}</div><p class="small quiet">Beim ersten Mal kann das eine Minute dauern.</p></div>`;
  const vd = effectiveVdot();
  const P = paces(vd.vdot);
  const wellCount = S.wellness.filter((w) => w.hrv).length;
  return `<h1>Dein Läuferprofil</h1><p class="lead">Das hat FÄHRTE aus deinen Daten erkannt. Stimmt etwas nicht, korrigiere es hier.</p>
  <div class="card"><div class="grid2">
    <div class="mini"><div class="k">Ø Woche, 4 Wochen</div><div class="v"><input class="input num" style="height:36px;font-size:16px;padding:0 8px" type="number" inputmode="decimal" data-bind="analysis.avg4" value="${a.avg4}" aria-label="Durchschnitt km pro Woche"> </div></div>
    <div class="mini"><div class="k">Ø Woche, 12 Wochen</div><div class="v">${fmtKm(a.avg12)} km</div></div>
    <div class="mini"><div class="k">Läufe pro Woche</div><div class="v">${fmtKm(a.runsPerWeek)}</div></div>
    <div class="mini"><div class="k">Längster Lauf, 8 Wochen</div><div class="v">${fmtKm(a.longest8)} km</div></div>
  </div></div>
  <div class="card tight"><h2 style="margin:12px 0 4px">Bestzeiten, 12 Monate</h2>
    ${a.best.length ? a.best.map((b) => `<div class="list-row"><span>${esc(EFFORT_LABEL[b.name] || b.name)} <span class="small quiet">${fmtDateShort(b.date)}</span></span><span class="row" style="gap:10px"><span class="num" style="${OB.excluded.includes(b.name) ? 'text-decoration:line-through;color:var(--quiet)' : ''}">${fmtTime(b.seconds)}</span><button class="linkbtn small" data-action="ob-exclude" data-name="${esc(b.name)}">${OB.excluded.includes(b.name) ? 'werten' : 'nicht werten'}</button></span></div>`).join('') : '<p class="small quiet" style="padding:10px 0">Keine Bestzeiten gefunden.</p>'}
    <div class="list-row"><span>Rennen eintragen</span><span class="row" style="gap:6px"><select class="input" style="height:36px;width:auto;font-size:14px" data-bind="manual.dist">${['3k', '5k', '10k', 'hm', 'm'].map((d) => `<option value="${d}" ${OB.manual?.dist === d ? 'selected' : ''}>${DIST_LABEL[d]}</option>`).join('')}</select><input class="input num" style="height:36px;width:96px;font-size:14px" placeholder="mm:ss" data-bind="manual.time" value="${esc(OB.manual?.time || '')}"></span></div>
  </div>
  <div class="card"><div class="row"><h2>Fitnesszahl (VDOT)</h2><span class="num" style="font-size:22px;font-weight:600">${vd.vdot.toFixed(1).replace('.', ',')}</span></div>
    <p class="small quiet">${esc(vd.note)}</p>
    <div class="grid3"><div class="mini"><div class="k">Locker</div><div class="v">${fmtPace(P.E[0])}</div></div><div class="mini"><div class="k">Schwelle</div><div class="v">${fmtPace(P.T[0] + 3)}</div></div><div class="mini"><div class="k">Intervall</div><div class="v">${fmtPace(P.I[0] + 3)}</div></div></div>
  </div>
  <div class="alert">${wellCount >= 14 ? `Gesundheitsdaten: ${wellCount} Nächte mit HRV, Baseline steht.` : `Gesundheitsdaten: ${wellCount} von 14 Nächten. Bis dahin ist die tägliche Bewertung vorläufig.`}</div>
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next">Passt so</button><button class="btn ghost block" data-action="ob-reanalyze">Neu laden</button></div>`;
}

function parseTime(s) {
  if (!s) return null;
  const p = String(s).trim().split(':').map(Number);
  if (p.some((x) => isNaN(x))) return null;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : null;
}

function effectiveVdot() {
  const a = OB.analysis || {};
  const ms = parseTime(OB.manual?.time);
  if (ms && OB.manual?.dist) return { vdot: Math.round(vdotFromRace(DIST[OB.manual.dist], ms) * 10) / 10, note: `Aus deinem eingetragenen Rennen über ${DIST_LABEL[OB.manual.dist]}.`, needTest: false };
  if (OB.returnTo && OB.keepVdot) return { vdot: OB.keepVdot, note: 'Deine aktuelle Fitnesszahl.', needTest: false };
  const usable = (a.best || []).filter((b) => !OB.excluded.includes(b.name));
  if (usable.length) {
    let best = null;
    for (const b of usable) {
      const age = diffDays(b.date, isoDate());
      const v = vdotFromRace(b.meters, b.seconds) - (age > 84 ? (age - 84) / 91 : 0);
      if (!best || v > best.v) best = { v, b };
    }
    return { vdot: Math.round(best.v * 10) / 10, note: `Aus deiner Bestzeit über ${EFFORT_LABEL[best.b.name] || best.b.name} vom ${fmtDateShort(best.b.date)}.`, needTest: diffDays(best.b.date, isoDate()) > 84 };
  }
  if (a.estVdot) return { vdot: a.estVdot, note: 'Geschätzt aus deinem Training, vorläufig. Der erste Lauf im Plan ist ein 3-km-Test.', needTest: true };
  const y = Number(OB.about.years);
  return { vdot: y < 1 ? 33 : y < 3 ? 38 : 42, note: 'Startwert ohne Daten. Der erste Lauf im Plan ist ein 3-km-Test.', needTest: true };
}

function estimateFromRuns(acts) {
  const recent = acts.filter((x) => !x.dupOf && x.km >= 3 && x.date > addDays(isoDate(), -90));
  if (!recent.length) return null;
  const vs = recent.map((x) => vdotFromRace(x.km * 1000, x.movingSec)).sort((a, b) => b - a);
  return Math.round(clamp(vs[0] + 2, 28, 65) * 10) / 10;
}

async function runAnalysis(app) {
  OB.analyzing = true; OB.analyzeMsg = 'Lade deine Läufe …'; app.refresh();
  await loadAll();
  try {
    await sync({ force: true, initial: true, onProgress: (m) => { OB.analyzeMsg = m; const el = document.querySelector('.syncbar'); if (el) el.innerHTML = `<span class="spin"></span>${esc(m)}`; } });
  } catch (e) { toast('Laden teilweise fehlgeschlagen: ' + e.message); }
  const efforts = [];
  if (S.conns.strava?.access) {
    const cands = strava.pickEffortCandidates(S.activities.filter((x) => x.source === 'strava'));
    let i = 0;
    for (const c of cands) {
      i++; OB.analyzeMsg = `Bestzeiten suchen (${i}/${cands.length})`;
      const el = document.querySelector('.syncbar'); if (el) el.innerHTML = `<span class="spin"></span>${esc(OB.analyzeMsg)}`;
      try { const d = await strava.fetchDetail(S.conns.strava, c.extId); efforts.push(...d.efforts); } catch (e) { if (e.code === 'ratelimit') break; }
    }
  }
  const a = analyzeHistory(S.activities, efforts);
  a.estVdot = estimateFromRuns(S.activities);
  OB.analysis = a; OB.analyzing = false;
  await save();
  app.refresh();
}

// ---------- 6 Ziel ----------
function goalStep() {
  const g = OB.goal;
  const vd = effectiveVdot();
  const startDate = isoDate();
  const chk = checkGoal({ startDate, goal: g, days: OB.days, history: OB.analysis || {} });
  let rating = '';
  if (g.mode === 'target' && g.targetSec && g.distance !== 'fit') {
    const r = rateGoal({ vdot: vd.vdot, distance: g.distance, targetSec: g.targetSec, weeks: chk.weeks });
    const cls = r.level === 'realistisch' ? 'ok' : r.level === 'ambitioniert' ? 'warn' : 'err';
    rating = `<div class="alert ${cls}"><b>${r.level[0].toUpperCase() + r.level.slice(1)}.</b> Erfordert VDOT ${String(r.need).replace('.', ',')}, aktuell ${String(vd.vdot).replace('.', ',')}. Typischer Zuwachs in ${chk.weeks} Wochen: etwa ${String(r.gain).replace('.', ',')} Punkte.</div>`;
  }
  return `<h1>Dein Ziel</h1>
  <div class="field"><span class="lbl">Distanz</span><div class="pills">${['5k', '10k', 'hm', 'm', 'fit'].map((d) => `<button type="button" data-action="ob-set" data-k="goal.distance" data-v="${d}" class="${g.distance === d ? 'on' : ''}">${DIST_LABEL[d]}</button>`).join('')}</div></div>
  ${g.distance === 'fit' ? `<div class="field"><label for="ob-weeks">Blocklänge</label><select class="input" id="ob-weeks" data-change="ob-change" data-k="goal.weeks">${[8, 12, 16].map((w) => `<option value="${w}" ${Number(g.weeks) === w ? 'selected' : ''}>${w} Wochen, verlängert sich automatisch</option>`).join('')}</select></div>`
    : `<div class="field"><label for="ob-date">Renndatum</label><input class="input" id="ob-date" type="date" min="${addDays(startDate, 14)}" value="${g.raceDate}" data-change="ob-change" data-k="goal.raceDate"></div>
  <div class="field"><span class="lbl">Zielmodus</span><div class="pills"><button type="button" data-action="ob-set" data-k="goal.mode" data-v="best" class="${g.mode === 'best' ? 'on' : ''}">So schnell wie möglich</button><button type="button" data-action="ob-set" data-k="goal.mode" data-v="target" class="${g.mode === 'target' ? 'on' : ''}">Zielzeit</button></div></div>
  ${g.mode === 'target' ? `<div class="field"><label for="ob-target">Zielzeit (h:mm:ss oder mm:ss)</label><input class="input num" id="ob-target" placeholder="1:45:00" value="${g.targetSec ? fmtTime(g.targetSec) : ''}" data-change="ob-change" data-k="goal.targetSec"></div>` : ''}`}
  ${rating}
  ${chk.warnings.map((w) => `<div class="alert warn">${esc(w.text)}</div>`).join('')}
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next">Weiter</button></div>`;
}

// ---------- 7 Woche ----------
function weekStep() {
  const d = OB.days;
  const runOpts = [...d.run].sort();
  return `<h1>Deine Woche</h1><p class="lead">An welchen Tagen möchtest du laufen?</p>
  <div class="daypick">${DOW.map((l, i) => `<button type="button" data-action="ob-toggle-day" data-i="${i}" class="${d.run.includes(i) ? 'on' : ''}" aria-pressed="${d.run.includes(i)}">${l}</button>`).join('')}</div>
  <p class="small quiet">${d.run.length} Lauftage${d.run.length < 3 ? ' · mindestens 3 empfohlen' : d.run.length > 6 ? ' · höchstens 6' : ''}</p>
  ${runOpts.length ? `<div class="field"><label for="ob-long">Tag für den langen Lauf</label><select class="input" id="ob-long" data-change="ob-change" data-k="days.long">${runOpts.map((i) => `<option value="${i}" ${d.long === i ? 'selected' : ''}>${DOW_LONG[i]}</option>`).join('')}</select></div>` : ''}
  <div class="field"><span class="lbl">Maximale Dauer pro Tag (optional)</span>${runOpts.map((i) => `<div class="list-row" style="padding:6px 0"><span>${DOW_LONG[i]}</span><select class="input" style="width:auto;height:40px;font-size:14px" data-change="ob-change" data-k="days.maxMin.${i}"><option value="">kein Limit</option>${[30, 45, 60, 75, 90, 120].map((m) => `<option value="${m}" ${Number(d.maxMin[i]) === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>`).join('')}</div>
  <div class="field"><span class="lbl">Krafttraining (als Platzhalter im Plan)</span><div class="daypick">${DOW.map((l, i) => `<button type="button" data-action="ob-toggle-strength" data-i="${i}" class="${d.strength.includes(i) ? 'alt' : ''}" aria-pressed="${d.strength.includes(i)}">${l}</button>`).join('')}</div></div>
  <label class="switch">Hügel in der Nähe?<input type="checkbox" data-bind="days.hills" ${d.hills ? 'checked' : ''}></label>
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next" ${d.run.length >= 2 && d.run.length <= 6 ? '' : 'disabled'}>Weiter</button></div>`;
}

// ---------- 8 Steuerung ----------
function controlStep() {
  const c = OB.control;
  return `<h1>Steuerung</h1>
  <div class="field"><span class="lbl">Hauptvorgabe in den Workouts</span><div class="pills"><button type="button" data-action="ob-set" data-k="control.steer" data-v="pace" class="${c.steer === 'pace' ? 'on' : ''}">Pace</button><button type="button" data-action="ob-set" data-k="control.steer" data-v="hr" class="${c.steer === 'hr' ? 'on' : ''}">Herzfrequenz</button></div><p class="small quiet">Auf lockeren Läufen gilt die Herzfrequenz-Obergrenze immer zuerst.</p></div>
  <div class="field"><label for="ob-sleep">Dein Schlafbedarf</label><select class="input" id="ob-sleep" data-change="ob-change" data-k="control.sleepNeedH">${[6.5, 7, 7.5, 8, 8.5, 9].map((h) => `<option value="${h}" ${Number(c.sleepNeedH) === h ? 'selected' : ''}>${String(h).replace('.', ',')} Stunden</option>`).join('')}</select></div>
  <div class="grid2"><div class="field"><label for="ob-maxhr">Max. Herzfrequenz (optional)</label><input class="input num" id="ob-maxhr" type="number" inputmode="numeric" data-bind="control.maxHr" value="${esc(c.maxHr)}"></div><div class="field"><label for="ob-lthr">Schwellen-HF (optional)</label><input class="input num" id="ob-lthr" type="number" inputmode="numeric" data-bind="control.lthr" value="${esc(c.lthr)}"></div></div>
  <p class="small quiet">Keine Werte? Kein Problem. Die Schwellen-HF ergibt sich später aus einem Testlauf.</p>
  <div class="ob-actions"><button class="btn primary block" data-action="ob-next">Plan erstellen</button></div>`;
}

// ---------- 9 Vorschau ----------
function previewStep() {
  const vd = effectiveVdot();
  const hist = { ...(OB.analysis || {}), years: Number(OB.about.years), needTest: vd.needTest };
  const startDate = isoDate();
  const goal = normGoal();
  const plan = createPlan({ id: 'preview', startDate, goal, days: OB.days, history: hist, injured: OB.about.injuredNow, vdot: vd.vdot });
  const w0 = buildWeek(plan, 0, { vdot: vd.vdot, recent: [] });
  const w1 = buildWeek(plan, 1, { vdot: vd.vdot, recent: w0.map((w) => ({ templateId: w.templateId, date: w.date })) });
  const maxKm = Math.max(...plan.weeks.map((w) => w.km));
  const phases = ['base', 'build', 'spec', 'taper'].map((p) => [p, plan.weeks.filter((w) => w.phase === p).length]).filter(([, n]) => n);
  const PC = { base: 'var(--z-e)', build: 'var(--z-t)', spec: 'var(--z-i)', taper: 'var(--z-m)' };
  let prog = '';
  if (goal.distance !== 'fit') {
    const gain = expectedGain(plan.weeks.length, vd.vdot);
    const fast = raceTime(vd.vdot + gain * 0.8, DIST[goal.distance]), slow = raceTime(vd.vdot + gain * 0.2, DIST[goal.distance]);
    prog = `<div class="card"><p class="small quiet">Prognose ${DIST_LABEL[goal.distance]}</p><p class="num" style="font-size:clamp(24px,8vw,34px);font-weight:600;letter-spacing:-0.02em;white-space:nowrap">${fmtTime(fast)}–${fmtTime(slow)}</p><p class="small quiet">Korridor, wenn du den Plan weitgehend umsetzt.</p></div>`;
  }
  const dayList = (ws) => ws.map((w) => `<div class="day"><div class="d"><div class="dw">${DOW[(new Date(w.date + 'T12:00').getDay() + 6) % 7]}</div><div class="dn">${Number(w.date.slice(8))}</div></div><div class="body"><div class="row"><span class="t">${esc(w.title)}</span><span class="m">${workoutMeta(w)}</span></div>${segBar(w.segments, true)}</div></div>`).join('');
  return `<h1>Dein Plan</h1>
  <div class="card"><h2>${plan.weeks.length} Wochen in ${phases.length} Phasen</h2>
    <div style="display:flex;gap:3px;height:32px;font-size:11px;font-weight:600;color:#0E0F11">${phases.map(([p, n]) => `<div style="flex:${n};background:${PC[p]};border-radius:6px;display:flex;align-items:center;justify-content:center;overflow:hidden">${n >= 2 ? PHASE_LABEL[p] : ''}</div>`).join('')}</div>
    <div class="bars" style="height:110px">${plan.weeks.map((w) => `<div><div class="b" style="height:${Math.round((w.km / maxKm) * 96)}px;background:${w.idx === 0 ? 'var(--accent)' : 'var(--z-k)'}"></div></div>`).join('')}</div>
    <div class="row small quiet num"><span>W1 · ${fmtKm(plan.weeks[0].km, 0)} km</span><span>Spitze ${fmtKm(maxKm, 0)} km</span><span>W${plan.weeks.length}</span></div>
  </div>
  ${prog}
  <h3 class="small quiet" style="font-weight:500">Diese Woche</h3>${dayList(w0) || '<p class="small quiet">Diese Woche keine Läufe mehr, es geht nächste Woche los.</p>'}
  <h3 class="small quiet" style="font-weight:500">Nächste Woche</h3>${dayList(w1)}
  <div class="ob-actions"><button class="btn primary block" data-action="ob-start">Plan starten</button></div>`;
}

function normGoal() {
  const g = { ...OB.goal };
  if (g.distance === 'fit') { g.raceDate = null; g.weeks = Number(g.weeks) || 12; }
  return g;
}

// ---------- Aktionen ----------
function setPath(obj, path, v) { const k = path.split('.'); let o = obj; while (k.length > 1) { const x = k.shift(); o[x] ||= {}; o = o[x]; } o[k[0]] = v; }

export function onInput(el, app) {
  const k = el.dataset.bind;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (k === 'analysis.avg4') v = Number(v) || 0;
  if (k === 'garmin.expiresDays') v = Number(v);
  setPath(OB, k, v);
  save();
  if (el.type === 'checkbox' || k.startsWith('strava.') || k === 'about.name' || k === 'garmin.key' || k.startsWith('manual.')) {
    const pos = el.selectionStart;
    const id = el.id;
    app.refresh();
    const n = id && document.getElementById(id);
    if (n && n.type !== 'checkbox') { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* */ } }
  }
}

export const actions = {
  'ob-back': async (el, app) => { OB.step = Math.max(OB.returnTo ? 5 : 0, OB.step - 1); await save(); app.refresh(); },
  'ob-cancel': async (el, app) => { OB = null; await db.setSetting('ob', null); app.go('profile'); },
  'ob-next': async (el, app) => {
    OB.step++;
    if (OB.step === 2 && OB.about.injuredNow == null) OB.about.injuredNow = false;
    await save(); app.refresh();
    if (OB.step === 4 && !OB.analysis) runAnalysis(app);
  },
  'ob-set': async (el, app) => { setPath(OB, el.dataset.k, el.dataset.v); await save(); app.refresh(); },
  'ob-change': async (el, app) => {
    const k = el.dataset.k;
    let v = el.value;
    if (k === 'goal.targetSec') v = parseTime(v);
    else if (k === 'days.long' || k === 'goal.weeks' || k === 'control.sleepNeedH') v = Number(v);
    else if (k.startsWith('days.maxMin.')) v = v ? Number(v) : null;
    setPath(OB, k, v); await save(); app.refresh();
  },
  'ob-toggle-day': async (el, app) => {
    const i = Number(el.dataset.i), d = OB.days;
    d.run = d.run.includes(i) ? d.run.filter((x) => x !== i) : [...d.run, i].sort();
    if (!d.run.includes(d.long)) d.long = d.run.includes(6) ? 6 : d.run[d.run.length - 1];
    await save(); app.refresh();
  },
  'ob-toggle-strength': async (el, app) => { const i = Number(el.dataset.i), d = OB.days; d.strength = d.strength.includes(i) ? d.strength.filter((x) => x !== i) : [...d.strength, i]; await save(); app.refresh(); },
  'ob-exclude': async (el, app) => { const n = el.dataset.name; OB.excluded = OB.excluded.includes(n) ? OB.excluded.filter((x) => x !== n) : [...OB.excluded, n]; await save(); app.refresh(); },
  'ob-reanalyze': async (el, app) => { OB.analysis = null; runAnalysis(app); },
  'ob-garmin-test': async (el, app) => {
    const g = OB.garmin;
    g.testing = true; g.error = null; app.refresh();
    const conn = { id: 'garmin', key: g.key.trim(), expires: addDays(isoDate(), Number(g.expiresDays) || 90), connectedAt: new Date().toISOString() };
    await db.put('connections', conn);
    try {
      const row = await testGarmin(conn);
      g.ok = true;
      g.preview = row ? [row.sleepSec ? `${Math.floor(row.sleepSec / 3600)}:${String(Math.round((row.sleepSec % 3600) / 60)).padStart(2, '0')} h Schlaf` : null, row.hrv ? `HRV ${row.hrv} ms` : null, row.rhr ? `Ruhepuls ${row.rhr}` : null].filter(Boolean).join(', ') || 'Verbindung steht, die letzte Nacht ist noch nicht ausgewertet.' : 'Verbindung steht.';
    } catch (e) {
      g.ok = false; g.error = /Failed to fetch|NetworkError/.test(e.message) ? 'Der Relay-Server ist nicht erreichbar. Ist die Relay-Adresse unter Profil → Erweitert richtig?' : e.message;
      await db.del('connections', 'garmin');
    }
    g.testing = false; await save(); app.refresh();
  },
  'ob-skip-garmin': async (el, app) => { OB.garmin.skipped = true; OB.step++; await save(); app.refresh(); },
  'ob-skip-strava': async (el, app) => { OB.strava.skipped = true; OB.step++; await save(); app.refresh(); if (!OB.analysis) runAnalysis(app); },
  'ob-sub': async (el, app) => { OB.sub = clamp(OB.sub + Number(el.dataset.d), 1, 6); OB.strava.error = OB.sub === 6 ? OB.strava.error : null; await save(); app.refresh(); },
  'ob-strava-connect': async () => {
    const s = OB.strava;
    const conn = { ...(await db.get('connections', 'strava') || {}), id: 'strava', clientId: s.clientId.trim(), clientSecret: s.clientSecret.trim() };
    await db.put('connections', conn);
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    await db.setSetting('stravaState', state);
    await save();
    location.href = strava.authorizeUrl(conn.clientId, state);
  },
  'ob-strava-redirect-help': async (el, app) => { OB.strava.error = 'redirect'; OB.sub = 3; await save(); app.refresh(); },
  copy: (el) => copyText(el.dataset.text),
  'ob-start': async (el, app) => {
    el.disabled = true;
    const vd = effectiveVdot();
    const a = OB.about, c = OB.control;
    const hist = { ...(OB.analysis || {}), years: Number(a.years), needTest: vd.needTest };
    const prof = { ...(S.profile || {}), id: 'me', name: a.name.trim(), birthYear: Number(a.birthYear) || null, sex: a.sex, height: Number(a.height) || null, weight: Number(a.weight) || null, years: Number(a.years), injuries: a.injuries, steer: c.steer, sleepNeedH: Number(c.sleepNeedH) || 7.5, maxHr: Number(c.maxHr) || (a.birthYear ? Math.round(208 - 0.7 * (new Date().getFullYear() - Number(a.birthYear))) : null), lthr: Number(c.lthr) || null, history: hist, onboarded: true, onboardedAt: S.profile?.onboardedAt || new Date().toISOString() };
    await db.put('profile', prof);
    S.profile = prof;
    if (!OB.returnTo || Math.abs(vd.vdot - currentVdot()) > 0.05) await addFitness(vd.vdot, 'start', vd.note);
    await startPlan({ goal: normGoal(), days: OB.days, injured: a.injuredNow });
    OB = null; await db.setSetting('ob', null);
    await loadAll();
    app.go('today');
    toast('Dein Plan steht.');
    (await import('./today.js')).maybeCheckin(app);
  },
};

// Aus dem Profil: Ziel oder Woche ändern (Schritte 6–9)
export async function startChange(app) {
  OB = defaults();
  const p = S.profile, plan = S.plan;
  OB.about = { name: p.name, birthYear: p.birthYear || '', sex: p.sex || '', height: p.height || '', weight: p.weight || '', years: String(p.years || 2), injuries: p.injuries || '', injuredNow: false };
  OB.control = { steer: p.steer || 'pace', sleepNeedH: p.sleepNeedH || 7.5, maxHr: p.maxHr || '', lthr: p.lthr || '' };
  OB.analysis = { ...(p.history || {}), avg4: analyzeHistory(S.activities, [], isoDate()).avg4 };
  OB.manual = null; OB.excluded = [];
  OB.analysis.best = []; OB.keepVdot = currentVdot();
  if (plan) { OB.goal = { ...plan.goal, raceDate: plan.goal.raceDate || addDays(isoDate(), 98) }; OB.days = { ...plan.days, maxMin: { ...(plan.days.maxMin || {}) } }; }
  OB.step = 5; OB.returnTo = 'profile';
  await save();
  app.go('onboarding');
}
