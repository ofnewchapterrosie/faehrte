// App-Shell: Router, Ereignis-Delegation, Strava-Rückkehr, Service Worker
import { db, requestPersistence } from './db.js';
import { S, loadAll, sync } from './coach.js';
import { nav, toast, closeSheet } from './ui/h.js';
import * as onboarding from './ui/onboarding.js';
import * as todayView from './ui/today.js';
import * as planView from './ui/plan.js';
import * as progressView from './ui/progress.js';
import * as profileView from './ui/profile.js';
import { sheetActions } from './ui/sheets.js';
import { exchangeCode } from './sync/strava.js';

const views = { onboarding, today: todayView, plan: planView, progress: progressView, profile: profileView };
const root = document.getElementById('app');

export const app = {
  view: 'today', params: {},
  go(view, params = {}) { app.view = view; app.params = params; render(); window.scrollTo(0, 0); },
  refresh: () => render(),
  async sync(force = false) {
    if (S.syncing) return;
    const p = sync({ force, onProgress: (m) => { S.syncMsg = m; updateSyncBar(); } });
    render();
    try { await p; } catch (e) { toast('Sync fehlgeschlagen: ' + e.message); }
    render();
  },
};

function updateSyncBar() {
  const el = document.querySelector('[data-syncbar]');
  if (el) el.innerHTML = S.syncing ? `<span class="spin"></span>${S.syncMsg || 'Synchronisiere'}` : '';
}

function render() {
  const v = views[app.view] || todayView;
  try {
    root.innerHTML = `<main class="main${v.noNav ? ' ob' : ''}">${v.render(app)}</main>${v.noNav ? '' : nav(app.view)}`;
    v.mount?.(root, app);
  } catch (e) {
    console.error(e);
    root.innerHTML = `<main class="main"><div class="alert err">Fehler beim Anzeigen: ${e.message}</div><button class="btn" data-action="go" data-to="today">Zur Startseite</button></main>`;
  }
}

function handler(name) {
  const v = views[app.view];
  return v?.actions?.[name] || sheetActions[name] || null;
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'go') { closeSheet(); return app.go(el.dataset.to, { ...el.dataset }); }
  if (a === 'close-sheet') return closeSheet();
  const h = handler(a);
  if (!h) return;
  e.preventDefault();
  try { await h(el, app, e); } catch (err) { console.error(err); toast(err.message || 'Fehler'); }
});

document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-bind]');
  if (!el) return;
  const v = views[app.view];
  if (el.closest('.sheet')) return sheetActions.__input(el, app, e);
  v?.onInput?.(el, app, e);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const h = handler(el.dataset.change);
  h?.(el, app, e);
});

async function handleStravaReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state')) return;
  const state = q.get('state'), code = q.get('code'), err = q.get('error');
  history.replaceState(null, '', location.pathname);
  const expected = await db.setting('stravaState');
  const conn = (await db.get('connections', 'strava')) || {};
  if (!expected || state !== expected) { toast('Strava-Rückmeldung passte nicht, bitte erneut verbinden.'); return; }
  await db.setSetting('stravaState', null);
  if (err) { await db.setSetting('stravaError', err === 'access_denied' ? 'denied' : err); return; }
  try {
    await exchangeCode(conn, code);
    await db.setSetting('stravaError', null);
    await db.setSetting('stravaJustConnected', true);
  } catch (e) {
    await db.setSetting('stravaError', e.code || 'other');
  }
}

async function init() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  requestPersistence();
  await handleStravaReturn();
  await loadAll();
  const ob = await db.setting('ob');
  if (!S.profile?.onboarded) { app.view = 'onboarding'; await onboarding.init(app, ob); }
  else if (ob?.returnTo) { app.view = 'onboarding'; await onboarding.init(app, ob); }
  render();
  if (S.profile?.onboarded && app.view !== 'onboarding') {
    await app.sync(false);
    todayView.maybeCheckin(app);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.profile?.onboarded && app.view !== 'onboarding') app.sync(false);
  });
}

init();
