// HTML-Helfer und wiederkehrende Bausteine
import { fmtPace, fmtDuration, fmtKm } from '../engine/util.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ZONE_COLOR = { E: 'var(--z-e)', M: 'var(--z-m)', Pm: 'var(--z-m)', T: 'var(--z-t)', Phm: 'var(--z-t)', P10k: 'var(--z-t)', I: 'var(--z-i)', P5k: 'var(--z-i)', X: 'var(--z-i)', R: 'var(--z-r)', S: 'var(--z-r)', H: 'var(--z-i)', P: 'var(--z-p)', K: 'var(--z-k)' };
export const ZONE_SHORT = { E: 'E', M: 'M', Pm: 'M', T: 'T', Phm: 'HM', P10k: '10k', I: 'I', P5k: '5k', X: 'Test', R: 'R', S: 'S', H: 'Berg', P: 'Pause', K: 'Kraft' };
export const SYSTEM_LABEL = { easy: 'E · Locker', recovery: 'E · Erholung', long: 'Langer Lauf', threshold: 'T · Schwelle', vo2: 'I · VO2max', speed: 'R · Speed', hills: 'Hügel', fartlek: 'Fartlek', race: 'Renntempo', taper: 'Taper', test: 'Test', raceday: 'Rennen', strength: 'Kraft' };
export const SYSTEM_COLOR = { easy: 'var(--z-e)', recovery: 'var(--z-e)', long: 'var(--z-m)', threshold: 'var(--z-t)', vo2: 'var(--z-i)', speed: 'var(--z-r)', hills: 'var(--z-i)', fartlek: 'var(--z-t)', race: 'var(--z-t)', taper: 'var(--z-m)', test: 'var(--z-i)', raceday: 'var(--accent)', strength: 'var(--z-k)' };

export function segBar(segs, thin = false) {
  if (!segs?.length) return '';
  return `<div class="seg${thin ? ' thin' : ''}" aria-hidden="true">${segs.map((s) => `<div style="flex:${Math.max(1, Math.round(s.dur / 30))};background:${ZONE_COLOR[s.zone] || 'var(--z-e)'}"></div>`).join('')}</div>`;
}

export function legend(segs, P) {
  const zones = [...new Set(segs.map((s) => s.zone))];
  return `<div class="legend">${zones.map((z) => {
    const s = segs.find((x) => x.zone === z);
    const pace = s.range ? ` <span class="num">${fmtPace(s.range[0])}–${fmtPace(s.range[1])}</span>/km` : '';
    const name = { E: 'Locker', P: 'Trabpause', S: 'Steigerung', H: 'Bergauf, hart', X: 'Test, alles', K: 'Kraft' }[z] || ZONE_SHORT[z];
    return `<span><span class="dot" style="background:${ZONE_COLOR[z]}"></span>${esc(name)}${z !== 'P' && z !== 'E' ? pace : ''}${z === 'E' && s.range ? pace : ''}</span>`;
  }).join('')}</div>`;
}

export function ring(score, color) {
  const c = { green: 'var(--good)', yellow: 'var(--mid)', red: 'var(--low)', flag: 'var(--low)', none: 'var(--line)' }[color] || 'var(--line)';
  const len = 213.6 * ((score ?? 0) / 100);
  return `<div class="ring"><svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="42" cy="42" r="34" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${len} 213.6" transform="rotate(-90 42 42)"/></svg><div class="score">${score ?? '–'}</div></div>`;
}

export function workoutMeta(w) {
  if (w.kind === 'strength') return fmtDuration(w.dur);
  return `${fmtDuration(w.dur)} · ${fmtKm(w.km)} km`;
}

export const ICONS = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  progress: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  sync: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
};

export function nav(active) {
  const items = [['today', 'Heute'], ['plan', 'Plan'], ['progress', 'Fortschritt'], ['profile', 'Profil']];
  return `<nav class="nav" aria-label="Hauptnavigation">${items.map(([k, l]) => `<button type="button" data-action="go" data-to="${k}" class="${active === k ? 'on' : ''}" ${active === k ? 'aria-current="page"' : ''}>${ICONS[k]}${l}</button>`).join('')}</nav>`;
}

export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), 2600);
}

export function openSheet(html, onClose) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-back" data-sheet-back><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`;
  openSheet._onClose = onClose;
  const back = root.querySelector('[data-sheet-back]');
  back.addEventListener('click', (e) => { if (e.target === back) closeSheet(); });
  root.querySelector('.sheet button, .sheet input')?.focus({ preventScroll: true });
}

export function closeSheet() {
  document.getElementById('sheet-root').innerHTML = '';
  const cb = openSheet._onClose; openSheet._onClose = null;
  if (cb) cb();
}

export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Kopiert'); } catch { toast('Kopieren nicht möglich, bitte markieren'); }
}
