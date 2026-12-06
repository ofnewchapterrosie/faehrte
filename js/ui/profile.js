// Tab „Profil“: Ziel, Woche, Paces, Verbindungen, Pause, Backup, Engine-Log, Erweitert
import { db, exportAll, importAll, encryptJson, decryptJson } from '../db.js';
import { S, loadAll, currentVdot, currentPaces, addFitness, regenerateFrom, pausePlan, resumePlan, engineLog, today } from '../coach.js';
import { esc, openSheet, closeSheet, toast, copyText } from './h.js';
import { fmtPace, fmtDateShort, diffDays, addDays, isoDate, DOW, DOW_LONG } from '../engine/util.js';
import { DIST_LABEL, hrZones } from '../engine/vdot.js';
import { CONFIG, appUrl, appDomain } from '../config.js';
import { startChange } from './onboarding.js';
import { testGarmin } from '../sync/garmin.js';
import { authorizeUrl } from '../sync/strava.js';

const v1 = (x) => x.toFixed(1).replace('.', ',');

export function render() {
  const p = S.profile || {}, plan = S.plan, P = currentPaces(), z = hrZones(p);
  const g = S.conns.garmin, s = S.conns.strava;
  const lastBackup = S.lastBackup;
  const goalText = plan ? (plan.goal.distance === 'fit' ? 'Fit bleiben' : DIST_LABEL[plan.goal.distance]) : '–';
  const pace = (k, label, color) => `<div class="list-row"><span><b style="color:${color}">${k}</b>&nbsp; ${label}</span><span class="num">${fmtPace(P[k][0])}–${fmtPace(P[k][1])}${z && z[k] ? ` <span class="small quiet">· HF ${k === 'E' ? '≤' + z.E[1] : k === 'I' ? '≥' + z.I[0] : z[k][0] + '–' + z[k][1]}</span>` : ''}</span></div>`;
  return `<header class="head" style="justify-content:flex-start;gap:14px"><div class="avatar" style="width:56px;height:56px;border-radius:28px;font-size:22px">${esc((p.name || 'F')[0].toUpperCase())}</div><div><h1>${esc(p.name || '')}</h1><p>VDOT ${v1(currentVdot())}${p.lthr ? ` · Schwellen-HF ${p.lthr}` : ''}</p></div></header>

  <section class="card"><div class="row"><h2>Ziel</h2><button class="linkbtn" data-action="change-goal">Ändern</button></div>
    <div class="grid2"><div class="mini"><div class="k">Rennen</div><div class="v" style="font-family:var(--font)">${goalText}</div></div><div class="mini"><div class="k">${plan?.goal.raceDate ? 'Datum' : 'Block'}</div><div class="v" style="font-family:var(--font)">${plan?.goal.raceDate ? fmtDateShort(plan.goal.raceDate) : plan ? plan.weeks.length + ' Wochen' : '–'}</div></div></div>
    <p class="small quiet">Modus: ${plan?.goal.mode === 'target' ? 'Zielzeit' : 'So schnell wie möglich'}</p></section>

  <section class="card"><div class="row"><h2>Trainingstage</h2><button class="linkbtn" data-action="change-goal">Ändern</button></div>
    <div class="daypick">${DOW.map((l, i) => `<span class="${plan?.days.run.includes(i) ? 'on' : (plan?.days.strength || []).includes(i) ? 'alt' : ''}" style="height:36px;border-radius:10px;display:grid;place-items:center;font-size:13px;font-weight:600;border:1.5px ${(plan?.days.strength || []).includes(i) && !plan?.days.run.includes(i) ? 'dashed var(--quiet)' : 'solid ' + (plan?.days.run.includes(i) ? 'var(--accent)' : 'var(--line)')};background:${plan?.days.run.includes(i) ? 'var(--accent-soft)' : 'var(--bg)'};color:${plan?.days.run.includes(i) ? 'var(--text)' : 'var(--quiet)'}">${l}</span>`).join('')}</div>
    ${plan ? `<p class="small quiet">Langer Lauf am ${DOW_LONG[plan.days.long]}${(plan.days.strength || []).length ? ` · Kraft: ${plan.days.strength.map((i) => DOW[i]).join(', ')} als Platzhalter` : ''}</p>` : ''}</section>

  <section class="card tight"><div class="row" style="margin:12px 0 4px"><h2>Paces pro km</h2><button class="linkbtn" data-action="vdot-edit">VDOT ändern</button></div>
    ${pace('E', 'Locker', 'var(--z-e)')}${pace('M', 'Marathon', 'var(--z-m)')}${pace('T', 'Schwelle', 'var(--z-t)')}${pace('I', 'Intervall', 'var(--z-i)')}${pace('R', 'Wiederholung', 'var(--z-r)')}
    <div class="list-row"><span class="small quiet">Herzfrequenz und Schlafbedarf</span><button class="linkbtn" data-action="hr-edit">Bearbeiten</button></div></section>

  <section class="card tight"><h2 style="margin:12px 0 4px">Verbindungen</h2>
    <div class="list-row"><div><p style="font-weight:500;font-size:15px">Garmin</p><p class="small quiet">${g?.key ? (g.expires ? `Key läuft ${diffDays(today(), g.expires) <= 0 ? 'ab' : `in ${diffDays(today(), g.expires)} Tagen ab`}` : 'Key gespeichert') + (g.activitiesOk === false ? ' · Läufe kommen von Strava' : '') : 'Nicht verbunden'}</p></div><button class="linkbtn" data-action="garmin-edit">${g?.key ? 'Neuer Key' : 'Verbinden'}</button></div>
    <div class="list-row"><div><p style="font-weight:500;font-size:15px">Strava</p><p class="small quiet">${s?.refresh ? `Eigene API-App${S.lastSync ? ` · Sync vor ${Math.max(1, Math.round((Date.now() - S.lastSync) / 60000))} min` : ''}` : 'Nicht verbunden'}</p></div><button class="linkbtn" data-action="strava-edit">${s?.refresh ? 'Neu verbinden' : 'Einrichten'}</button></div>
  </section>

  <section style="display:flex;flex-direction:column;gap:8px">
    ${plan?.status === 'paused' ? '<button class="btn primary block" data-action="resume">Weiter trainieren</button><p class="small quiet" style="text-align:center">Pausiert. Beim Fortsetzen startet ein Wiedereinstieg mit 70 % Volumen.</p>' : plan ? '<button class="btn block" data-action="pause">Plan pausieren</button><p class="small quiet" style="text-align:center">Für Krankheit, Verletzung oder Urlaub.</p>' : ''}
    <button class="btn block" data-action="backup">Backup exportieren</button>
    <p class="small quiet" style="text-align:center">${lastBackup ? `Letztes Backup vor ${diffDays(lastBackup, today())} Tagen` : 'Noch kein Backup'} · <label style="color:var(--accent);font-weight:600;cursor:pointer">Backup einspielen<input type="file" accept="application/json,.json" class="sr" data-change="restore"></label></p>
    <button class="btn block" style="justify-content:space-between" data-action="log">Engine-Log · 30 Tage <span class="quiet">›</span></button>
    <button class="btn ghost block" style="justify-content:space-between" data-action="advanced">Erweitert <span class="quiet">›</span></button>
  </section>`;
}

function garminSheet(app) {
  const g = S.conns.garmin || {};
  openSheet(`<h2>Garmin-Key</h2><ol class="steps"><li><span>Garmin Connect im Browser öffnen: <a href="https://connect.garmin.com/modern/settings" target="_blank" rel="noopener">Einstellungen</a> → <b>Personal API Key</b>.</span></li><li><span><b>Create Key</b>, Laufzeit wählen, Schlüssel kopieren.</span></li></ol>
    <div class="field"><label for="gk">Personal API Key</label><input class="input" id="gk" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="field"><label for="ge">Laufzeit</label><select class="input" id="ge">${[[30, '30 Tage'], [90, '90 Tage'], [180, '180 Tage'], [365, '1 Jahr']].map(([v, l]) => `<option value="${v}" ${v === 90 ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div data-gmsg></div><button class="btn primary block" data-action="garmin-save">Speichern und testen</button>${g.key ? '<button class="btn ghost block" data-action="garmin-remove">Garmin trennen</button>' : ''}`);
}

function stravaSheet() {
  const s = S.conns.strava || {};
  const copy = (v, key) => `<div class="copy${key ? ' key' : ''}"><code>${esc(v)}</code><button type="button" data-action="copytext" data-text="${esc(v)}">Kopieren</button></div>`;
  openSheet(`<h2>Strava einrichten</h2><p class="small quiet">Jede Person braucht ihre eigene Strava-App. Kurzfassung der Anleitung:</p>
    <ol class="steps"><li><span>Im Browser <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api</a> öffnen.</span></li>
    <li><span>Formular: Name <b>FÄHRTE ${esc(S.profile?.name || '')}</b>, Category <b>Training</b>, Website und Callback Domain:</span></li></ol>
    ${copy(appUrl())}${copy(appDomain(), true)}
    <ol class="steps" start="3" style="counter-reset:s 2"><li><span><b>Create</b>, dann Client ID und Client Secret hier einfügen.</span></li></ol>
    <div class="field"><label for="sci">Client ID</label><input class="input num" id="sci" inputmode="numeric" value="${esc(s.clientId || '')}"></div>
    <div class="field"><label for="scs">Client Secret</label><input class="input num" id="scs" value="${esc(s.clientSecret || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <button class="btn primary block" data-action="strava-connect">Mit Strava verbinden</button>`);
}

export const actions = {
  'change-goal': (el, app) => startChange(app),
  pause: async (el, app) => {
    openSheet(`<h2>Plan pausieren?</h2><p class="quiet">Alle kommenden Einheiten werden entfernt. Beim Fortsetzen startet ein Wiedereinstieg mit 70 % Volumen und die Phasen werden bis zum Renndatum neu berechnet.</p><button class="btn primary block" data-action="pause-confirm">Pausieren</button><button class="btn ghost block" data-action="close-sheet">Abbrechen</button>`);
  },
  'pause-confirm': async (el, app) => { await pausePlan(); closeSheet(); toast('Plan pausiert'); app.refresh(); },
  resume: async (el, app) => { await resumePlan(); toast('Wiedereinstieg gestartet'); app.refresh(); },
  'vdot-edit': () => openSheet(`<h2>VDOT ändern</h2><p class="small quiet">Normalerweise passt FÄHRTE den Wert über Testläufe und Trainingsdaten selbst an. Hier kannst du ihn überschreiben, z. B. nach einem Rennen.</p><div class="field"><label for="vd">VDOT</label><input class="input num" id="vd" type="number" step="0.1" min="25" max="85" value="${currentVdot().toFixed(1)}"></div><button class="btn primary block" data-action="vdot-save">Übernehmen</button>`),
  'vdot-save': async (el, app) => {
    const v = Number(document.getElementById('vd').value);
    if (!(v >= 25 && v <= 85)) return toast('Bitte einen Wert zwischen 25 und 85');
    await addFitness(v, 'manuell', 'Von Hand gesetzt');
    if (S.plan) await regenerateFrom(addDays(today(), 1), 'VDOT von Hand geändert');
    closeSheet(); toast('Paces aktualisiert'); app.refresh();
  },
  'hr-edit': () => { const p = S.profile; openSheet(`<h2>Herzfrequenz und Schlaf</h2><div class="grid2"><div class="field"><label for="mhr">Max. HF</label><input class="input num" id="mhr" type="number" inputmode="numeric" value="${p.maxHr || ''}"></div><div class="field"><label for="lthr">Schwellen-HF</label><input class="input num" id="lthr" type="number" inputmode="numeric" value="${p.lthr || ''}"></div></div><div class="field"><label for="sn">Schlafbedarf (Stunden)</label><input class="input num" id="sn" type="number" step="0.5" min="5" max="10" value="${p.sleepNeedH || 7.5}"></div><div class="field"><span class="lbl">Hauptvorgabe</span><select class="input" id="st"><option value="pace" ${p.steer !== 'hr' ? 'selected' : ''}>Pace</option><option value="hr" ${p.steer === 'hr' ? 'selected' : ''}>Herzfrequenz</option></select></div><button class="btn primary block" data-action="hr-save">Speichern</button>`); },
  'hr-save': async (el, app) => {
    const p = S.profile;
    Object.assign(p, { maxHr: Number(document.getElementById('mhr').value) || null, lthr: Number(document.getElementById('lthr').value) || null, sleepNeedH: Number(document.getElementById('sn').value) || 7.5, steer: document.getElementById('st').value });
    await db.put('profile', p); closeSheet(); app.refresh();
  },
  'garmin-edit': (el, app) => garminSheet(app),
  'garmin-save': async (el, app) => {
    const key = document.getElementById('gk').value.trim();
    if (!key) return;
    const conn = { ...(S.conns.garmin || {}), id: 'garmin', key, token: null, tokenExp: 0, expires: addDays(isoDate(), Number(document.getElementById('ge').value)) };
    const msg = document.querySelector('[data-gmsg]');
    msg.innerHTML = '<div class="syncbar"><span class="spin"></span>Prüfe …</div>';
    try {
      await testGarmin(conn);
      S.conns.garmin = conn; await db.put('connections', conn);
      closeSheet(); toast('Garmin verbunden'); app.sync(true);
    } catch (e) { msg.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  },
  'garmin-remove': async (el, app) => { await db.del('connections', 'garmin'); delete S.conns.garmin; closeSheet(); app.refresh(); },
  'strava-edit': () => stravaSheet(),
  copytext: (el) => copyText(el.dataset.text),
  'strava-connect': async () => {
    const clientId = document.getElementById('sci').value.trim(), clientSecret = document.getElementById('scs').value.trim();
    if (!/^\d+$/.test(clientId) || clientSecret.length < 20) return toast('Client ID und Secret prüfen');
    const conn = { ...(S.conns.strava || {}), id: 'strava', clientId, clientSecret };
    await db.put('connections', conn);
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    await db.setSetting('stravaState', state);
    location.href = authorizeUrl(clientId, state);
  },
  backup: () => openSheet(`<h2>Backup exportieren</h2><p class="small quiet">Speichert alle Daten als Datei. Mit Passwort wird sie verschlüsselt (empfohlen, weil auch deine Zugangsdaten enthalten sind).</p><div class="field"><label for="bpw">Passwort (optional)</label><input class="input" id="bpw" type="password" autocomplete="new-password"></div><button class="btn primary block" data-action="backup-go">Exportieren</button>`),
  'backup-go': async (el, app) => {
    const pw = document.getElementById('bpw').value;
    let data = await exportAll();
    if (pw) data = await encryptJson(data, pw);
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `faehrte-backup-${isoDate()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    await db.setSetting('lastBackup', isoDate()); S.lastBackup = isoDate();
    closeSheet(); toast('Backup gespeichert'); app.refresh();
  },
  restore: async (el, app) => {
    const file = el.files?.[0];
    if (!file) return;
    let dump = JSON.parse(await file.text());
    if (dump.encrypted) {
      openSheet(`<h2>Backup entschlüsseln</h2><div class="field"><label for="rpw">Passwort</label><input class="input" id="rpw" type="password"></div><button class="btn primary block" data-action="restore-pw">Einspielen</button>`);
      actions._pending = dump; return;
    }
    await doRestore(dump);
  },
  'restore-pw': async () => {
    try { const dump = await decryptJson(actions._pending, document.getElementById('rpw').value); await doRestore(dump); } catch { toast('Passwort falsch'); }
  },
  log: async () => {
    const entries = await engineLog(30);
    openSheet(`<h2>Engine-Log</h2><p class="small quiet">Jede Entscheidung der letzten 30 Tage mit Grund.</p>${entries.length ? entries.map((e) => `<div class="log"><time>${e.at.slice(0, 16).replace('T', ' ')}</time>${esc(e.text)}</div>`).join('') : '<p class="quiet">Noch keine Einträge.</p>'}<button class="btn ghost block" data-action="close-sheet">Schließen</button>`);
  },
  advanced: async () => {
    const relay = (await db.setting('relayUrl')) || CONFIG.RELAY_URL;
    const usage = await db.setting('stravaUsage');
    openSheet(`<h2>Erweitert</h2><div class="field"><label for="rl">Relay-Adresse</label><input class="input" id="rl" value="${esc(relay)}" autocapitalize="off" spellcheck="false"></div><button class="btn block" data-action="relay-save">Speichern und prüfen</button><div data-rmsg></div>
      ${usage ? `<p class="small quiet">Strava-Abrufe heute (15 min, Tag): ${esc(usage.usage)} von 100/1.000 bzw. 200/2.000</p>` : ''}
      <p class="small quiet">Engine-Version 1.0.0 · Daten liegen nur auf diesem Gerät.</p>
      <button class="btn ghost block" style="color:var(--low)" data-action="reset">App zurücksetzen</button>`);
  },
  'relay-save': async () => {
    const url = document.getElementById('rl').value.trim().replace(/\/$/, '');
    const msg = document.querySelector('[data-rmsg]');
    try { const r = await fetch(url + '/health'); const j = await r.json(); if (!j.ok) throw new Error(); await db.setSetting('relayUrl', url); msg.innerHTML = '<div class="alert ok">Relay erreichbar und gespeichert.</div>'; } catch { msg.innerHTML = '<div class="alert err">Relay nicht erreichbar. Adresse prüfen.</div>'; }
  },
  reset: () => openSheet(`<h2>Alles löschen?</h2><p class="quiet">Plan, Läufe, Gesundheitsdaten und Verbindungen werden von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen. Exportiere vorher ein Backup.</p><button class="btn block" style="background:var(--low);border-color:var(--low);color:#0E0F11" data-action="reset-confirm">Endgültig löschen</button><button class="btn ghost block" data-action="close-sheet">Abbrechen</button>`),
  'reset-confirm': async () => { indexedDB.deleteDatabase('faehrte'); location.reload(); },
};

async function doRestore(dump) {
  await importAll(dump);
  toast('Backup eingespielt');
  setTimeout(() => location.reload(), 600);
}
