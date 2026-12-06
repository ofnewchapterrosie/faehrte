// Zentrale Einstellungen. RELAY_URL nach dem Einrichten des Workers eintragen
// (oder in der App unter Profil → Erweitert überschreiben).
export const CONFIG = {
  RELAY_URL: 'https://faehrte-relay.ofnewchapterrosie.workers.dev',
  APP_URL: 'https://ofnewchapterrosie.github.io/faehrte/',
  APP_DOMAIN: 'ofnewchapterrosie.github.io',
  STRAVA_SCOPE: 'read,activity:read_all',
  SYNC_MIN_INTERVAL_MIN: 30,
};

export function appUrl() {
  // Lokal (Entwicklung) die aktuelle Adresse nehmen, sonst die feste
  if (typeof location !== 'undefined' && !location.hostname.endsWith('github.io')) return location.origin + location.pathname;
  return CONFIG.APP_URL;
}

export function appDomain() {
  if (typeof location !== 'undefined' && !location.hostname.endsWith('github.io')) return location.host;
  return CONFIG.APP_DOMAIN;
}
