# Ende-zu-Ende-Test im Browser: Onboarding mit simuliertem Relay (Garmin + Strava), dann alle Tabs.
# Start: python3 tests/e2e.py  (serviert das Projekt auf Port 8765)
import json, math, random, base64, time, threading, http.server, functools, os, sys, datetime as dt
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/faehrte-shots'
os.makedirs(OUT, exist_ok=True)
PORT = 8765
RELAY = 'https://faehrte-relay.DEIN-NAME.workers.dev'
random.seed(7)
TODAY = dt.date.today()

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()

# ---------- Fixtures ----------
runs = []
for back in range(364, 0, -1):
    d = TODAY - dt.timedelta(days=back)
    wd = d.weekday()
    if wd not in (0, 2, 5, 6): continue
    km = {0: 7, 2: 9, 5: 6, 6: 14}[wd] * random.uniform(0.85, 1.15)
    pace = random.uniform(318, 345) if wd != 2 else random.uniform(290, 310)
    runs.append({'date': d, 'km': round(km, 2), 'sec': int(km * pace), 'hr': random.randint(138, 152)})
race_day = TODAY - dt.timedelta(days=40)
runs.append({'date': race_day, 'km': 5.0, 'sec': 21 * 60 + 48, 'hr': 176, 'race': True})
runs.sort(key=lambda r: r['date'])

def jwt():
    payload = base64.urlsafe_b64encode(json.dumps({'exp': int(time.time()) + 3600}).encode()).decode().rstrip('=')
    return 'eyJhbGciOiJIUzI1NiJ9.' + payload + '.sig'

def wellness_days(start, end):
    s = dt.date.fromisoformat(start); e = dt.date.fromisoformat(end)
    out = []
    d = s
    while d <= e:
        last = d == TODAY
        hrv = 44 if last else round(55 + 4 * math.sin(d.toordinal() / 3) + random.uniform(-3, 3))
        sleep = 6 * 3600 + 300 if last else int(7.2 * 3600 + random.uniform(-1800, 1800))
        out.append({'d': d.isoformat(), 'hrv': hrv, 'sleep': sleep, 'rhr': 53 if last else random.randint(48, 51)})
        d += dt.timedelta(days=1)
    return out

def handle(route):
    req = route.request
    u = urlparse(req.url)
    p, q = u.path, parse_qs(u.query)
    j = lambda o, s=200: route.fulfill(status=s, content_type='application/json', body=json.dumps(o), headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST'})
    if p == '/health': return j({'ok': True})
    if p == '/garmin/token': return route.fulfill(status=200, body=jwt(), headers={'Access-Control-Allow-Origin': '*'})
    if p.startswith('/garmin/api/sleep-service'):
        days = wellness_days(q['startDate'][0], q['endDate'][0])
        return j([{'calendarDate': x['d'], 'sleepTimeSeconds': x['sleep'], 'deepSleepSeconds': int(x['sleep'] * 0.18), 'remSleepSeconds': int(x['sleep'] * 0.22), 'lightSleepSeconds': int(x['sleep'] * 0.55), 'awakeSleepSeconds': 900, 'sleepScores': {'overall': {'value': 58 if x['d'] == TODAY.isoformat() else 80}}, 'sleepWindowConfirmationType': 'enhanced_confirmed_final', 'sleepStartTimestampLocal': int(dt.datetime.fromisoformat(x['d'] + 'T00:00').timestamp() * 1000) - 3600000, 'sleepEndTimestampLocal': int(dt.datetime.fromisoformat(x['d'] + 'T06:45').timestamp() * 1000), 'sleepEndTimestampGMT': int(time.time() * 1000) - 4 * 3600000} for x in days])
    if p.startswith('/garmin/api/hrv-service'):
        parts = p.split('/')
        days = wellness_days(parts[-2], parts[-1])
        return j({'hrvSummaries': [{'calendarDate': x['d'], 'lastNightAvg': x['hrv'], 'status': 'BALANCED'} for x in days]})
    if p.startswith('/garmin/api/usersummary-service'):
        days = wellness_days(q['startDate'][0], q['endDate'][0])
        return j({'data': [{'calendarDate': x['d'], 'heartRate': {'restingValue': x['rhr']}, 'bodyBattery': {'maxValue': 78}} for x in days]})
    if p.startswith('/garmin/api/wellness-service'): return j([])
    if p.startswith('/garmin/api/activitylist-service'):
        start = q.get('startDate', ['2000-01-01'])[0]
        return j([{'activityId': 1000 + i, 'activityName': 'Lauf', 'startTimeLocal': f"{r['date'].isoformat()} 07:30:00", 'distance': r['km'] * 1000, 'duration': r['sec'] + 30, 'movingDuration': r['sec'], 'averageHR': r['hr'], 'activityType': {'typeKey': 'running'}, 'elevationGain': 40} for i, r in enumerate(runs) if r['date'].isoformat() >= start][::-1])
    if p.startswith('/garmin/api/activity-service'): return j({'lapDTOs': [{'distance': 1000, 'movingDuration': 300, 'averageHR': 150}]})
    if p == '/strava/token': return j({'access_token': 'acc', 'refresh_token': 'ref', 'expires_at': int(time.time()) + 21600, 'athlete': {'id': 42, 'firstname': 'Flo'}})
    if p.startswith('/strava/api/athlete/activities'):
        page = int(q.get('page', ['1'])[0])
        if page > 1: return j([])
        after = int(q.get('after', ['0'])[0])
        lst = [{'id': 5000 + i, 'name': '5K Rennen' if r.get('race') else 'Morning Run', 'sport_type': 'Run', 'start_date_local': f"{r['date'].isoformat()}T07:30:40Z", 'distance': r['km'] * 1000, 'moving_time': r['sec'], 'elapsed_time': r['sec'] + 30, 'average_heartrate': r['hr']} for i, r in enumerate(runs) if dt.datetime.fromisoformat(r['date'].isoformat()).timestamp() > after]
        return j(lst[::-1])
    if p.startswith('/strava/api/activities/'):
        aid = int(p.split('/')[-1]) - 5000
        r = runs[aid]
        eff = []
        if r['km'] >= 5: eff.append({'name': '5K', 'moving_time': int(r['sec'] / r['km'] * 5 * (0.97 if not r.get('race') else 1)), 'elapsed_time': 0})
        if r['km'] >= 10: eff.append({'name': '10K', 'moving_time': int(r['sec'] / r['km'] * 10 * 0.99)})
        return j({'start_date_local': f"{r['date'].isoformat()}T07:30:40Z", 'best_efforts': eff, 'laps': [], 'splits_metric': []})
    return j({'error': 'unmocked ' + p}, 404)

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, color_scheme='dark', locale='de-DE')
    ctx.route(RELAY + '/**', handle)
    ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort())
    ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())
    def strava_auth(route):
        q = parse_qs(urlparse(route.request.url).query)
        route.fulfill(status=302, headers={'Location': f"http://127.0.0.1:{PORT}/?state={q['state'][0]}&code=abc&scope=read,activity:read_all"})
    ctx.route('https://www.strava.com/oauth/authorize*', strava_auth)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
    shot = lambda n: page.screenshot(path=f'{OUT}/{n}.png', full_page=True)
    page.goto(f'http://127.0.0.1:{PORT}/')
    page.wait_for_selector('text=Los geht')
    shot('01-welcome')
    page.click('text=Los geht')
    page.fill('#ob-name', 'Flo'); page.fill('#ob-birthYear', '1990'); page.fill('#ob-height', '182'); page.fill('#ob-weight', '78')
    shot('02-about')
    page.click('button:has-text("Weiter")')
    page.fill('#ob-gkey', 'test-key-123')
    page.click('text=Verbinden und testen')
    page.wait_for_selector('text=Verbunden.')
    shot('03-garmin')
    page.click('button:has-text("Weiter")')
    page.click('text=Los geht')  # Strava 1
    page.click('text=Seite ist offen')
    shot('04-strava-form')
    page.click('button:has-text("Erledigt")')
    page.click('button:has-text("Weiter")')
    page.fill('#ob-cid', '123456'); page.fill('#ob-csec', 'abcdef0123456789abcdef0123456789abcdef01')
    page.click('button:has-text("Weiter")')
    page.click('text=Mit Strava verbinden')
    page.wait_for_selector('text=Dein letzter Lauf', timeout=15000)
    shot('05-strava-ok')
    page.click('button:has-text("Weiter")')
    page.wait_for_selector('text=Passt so', timeout=60000)
    shot('06-analysis')
    page.click('text=Passt so')
    shot('07-goal')
    page.click('button:has-text("Zielzeit")')
    page.fill('#ob-target', '1:45:00'); page.press('#ob-target', 'Tab')
    page.wait_for_timeout(300)
    shot('07b-goal-target')
    page.click('button:has-text("Weiter")')
    page.locator('.daypick').nth(0).locator('button').nth(0).click()
    page.locator('.daypick').nth(0).locator('button').nth(5).click()
    page.locator('.daypick').nth(1).locator('button').nth(3).click()
    shot('08-week')
    page.click('button:has-text("Weiter")')
    page.click('text=Plan erstellen')
    page.wait_for_selector('text=Plan starten')
    shot('09-preview')
    page.click('text=Plan starten')
    page.wait_for_selector('.nav')
    page.wait_for_timeout(1500)
    shot('10-today-checkin')
    if not page.query_selector('.sheet'): page.click('text=Morgen-Check-in')
    if page.query_selector('.sheet'):
        for k in range(3): page.locator('.sheet .scale').nth(k).locator('button').nth(2).click()
        page.click('.sheet >> text=Speichern')
    page.wait_for_timeout(500)
    shot('11-today')
    if page.query_selector('button:has-text("Dosiert")'):
        page.click('button:has-text("Dosiert")'); page.wait_for_timeout(300); shot('12-today-dosed')
    page.click('.nav >> text=Plan'); page.wait_for_timeout(300); shot('13-plan-week')
    page.click('.tabs2 >> text=Gesamt'); page.wait_for_timeout(300); shot('14-plan-all')
    page.click('.tabs2 >> text=Woche'); page.click('[aria-label="Nächste Woche"]'); page.wait_for_timeout(300); shot('15-plan-next')
    page.click('.day[data-id] >> nth=1'); page.wait_for_timeout(300); shot('16-detail')
    page.click('.sheet >> text=Verschieben'); page.wait_for_timeout(200); shot('17-move')
    page.click('.sheet >> text=Abbrechen')
    page.click('.nav >> text=Fortschritt'); page.wait_for_timeout(300); shot('18-progress')
    page.click('.nav >> text=Profil'); page.wait_for_timeout(300); shot('19-profile')
    page.click('text=Engine-Log'); page.wait_for_timeout(300); shot('20-log')
    page.click('.sheet >> text=Schließen')
    page.click('text=Plan pausieren'); page.click('.sheet >> button:has-text("Pausieren")'); page.wait_for_timeout(300)
    page.click('.nav >> text=Heute'); page.wait_for_timeout(300); shot('21-paused')
    page.click('text=Weiter trainieren'); page.wait_for_timeout(800); shot('22-resumed')
    state = page.evaluate("""async () => { const m = await import('./js/coach.js'); return { acts: m.S.activities.length, dups: m.S.activities.filter(a=>a.dupOf).length, well: m.S.wellness.length, workouts: m.S.workouts.length, vdot: m.currentVdot(), readiness: m.S.readiness[m.today()] && [m.S.readiness[m.today()].score, m.S.readiness[m.today()].color, m.S.readiness[m.today()].reasons] }; }""")
    print('STATE', json.dumps(state, ensure_ascii=False))
    b.close()
srv.shutdown()
print('ERRORS', len(errors))
for e in errors[:20]: print(' ', e)
