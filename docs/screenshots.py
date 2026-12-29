#!/usr/bin/env python3
"""Bildschirmfotos fuer den Nextcloud App Store neu erzeugen (ab 1.5.1).

Laeuft gegen die Test-Nextcloud im Sandbox (siehe Vault: "Testumgebung mit
echter Nextcloud"), in der die aktuelle Fassung der App aktiv ist. Legt
Demo-Aufnahmen, eine Testnutzerin und eine Freigabe an alle an (mehrfach
aufrufbar) und schreibt die vier Bilder aus appinfo/info.xml nach
screenshots/. So zeigen sie immer die Oberflaeche und Versionsnummer der
Version, die gerade ausgeliefert wird. Setzt ausserdem die Bild-Adressen in
appinfo/info.xml auf den Tag v<version> (der Store speichert Bilder unbegrenzt
zwischen, eine gleichbleibende Adresse zeigte dort fuer immer das alte Bild).

    python3 docs/screenshots.py --nc ~/nc/server
    python3 docs/screenshots.py --nc ~/nc/server --url http://127.0.0.1:8080/index.php

Braucht: php (occ), ffmpeg, Python-Playwright mit Chromium.

Ab 1.16.1 (Wunsch von Henoch: "mehr klassisch schoen"): alle vier Bilder in
der Gestaltung "Klassisch" (Nextcloud-Optik, Standard-Blau), gerahmt auf
blauem Grund mit kurzer Ueberschrift, 1600 x 1000. 1 Bibliothek, 2 Telefon
(Liste, grosser Player, dunkel), 3 Teilen, 4 Statistik (Beispielzahlen). Die
Cover sind schlicht wie klassische Schallplattenhuellen. Die Verwaltung steht
nur noch in der Anleitung.

Ab 1.6.0 entstehen dabei auch die Bilder der Anleitung neu (1000 px breit):
Bibliothek, Telefon, Teilen-Formular und Verwaltung, je einmal in "Modern"
(img/manual/) und "Klassisch" (img/manual/klassisch/). Danach
docs/manual-pdf.py laufen lassen, damit die PDFs sie zeigen.
"""
import argparse
import json
import re
import os
import subprocess
from datetime import datetime
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
APP = '/apps/audioarchive'
ADMIN = ('admin', os.environ.get('AA_ADMIN_PASS', 'admin'))  # wie docs/manual-pdf.py
LISTENER = ('anna', 'Anna-Demo-Pass-42!', 'Anna')
SHARE_FOLDER = 'Aufnahmen'
SHARE_TITLE = 'Audio-Archiv'
OWNER_NAME = 'Julia Berger'  # Anzeigename des Administrators auf den Bildern

CONCERT = 'Konzerte/Sommerkonzert 2026'
TRACK = CONCERT + '/03 Der Frühling.mp3'

# Ordner, Datei, Titel, Kuenstler, Sekunden, Tonhoehe (nur hoerbarer Platzhalter), Datum
DEMO = [
    (CONCERT, '01 Air', 'Air', 'Johann Sebastian Bach', 318, 220, '2026-06-21'),
    (CONCERT, '02 Eine kleine Nachtmusik', 'Eine kleine Nachtmusik', 'Wolfgang Amadeus Mozart', 347, 247, '2026-06-21'),
    (CONCERT, '03 Der Frühling', 'Der Frühling', 'Antonio Vivaldi', 208, 262, '2026-06-21'),
    (CONCERT, '04 Mondscheinsonate', 'Mondscheinsonate', 'Ludwig van Beethoven', 362, 294, '2026-06-21'),
    (CONCERT, '05 Träumerei', 'Träumerei', 'Robert Schumann', 169, 330, '2026-06-21'),
    (CONCERT, '06 Morgenstimmung', 'Morgenstimmung', 'Edvard Grieg', 236, 349, '2026-06-21'),
    ('Konzerte/Kammermusik 2025', '01 Forellenquintett', 'Forellenquintett', 'Franz Schubert', 274, 392, '2025-11-08'),
    ('Hörbücher/Grimms Märchen', '01 Der Froschkönig', 'Der Froschkönig', 'Brüder Grimm', 541, 440, '2026-02-10'),
    ('Hörbücher/Grimms Märchen', '02 Frau Holle', 'Frau Holle', 'Brüder Grimm', 498, 494, '2026-02-17'),
    ('Podcast', 'Folge 01 – Wie alles begann', 'Wie alles begann', 'Audio Archive Podcast', 188, 523, '2026-03-02'),
    ('Podcast', 'Folge 02 – Fragen und Antworten', 'Fragen und Antworten', 'Audio Archive Podcast', 215, 587, '2026-03-16'),
    ('Vorträge/Sternenhimmel', '01 Der Mond', 'Der Mond', 'Dr. Anna Weber', 405, 262, '2026-04-12'),
    ('Vorträge/Sternenhimmel', '02 Die Planeten', 'Die Planeten', 'Dr. Anna Weber', 452, 294, '2026-04-19'),
]

# Cover je Hauptordner: Grund, Schrift, Zeile oben (Titel = Ordnername ohne Jahr)
COVERS = {
    'Konzerte': ('#16324f', '#e9d9b0', 'Konzert'),
    'Hörbücher': ('#5b2430', '#f0dfc4', 'Hörbuch'),
    'Podcast': ('#f2ead9', '#16324f', 'Gespräche'),
    'Vorträge': ('#25433a', '#eadfbd', 'Vortrag'),
}
SERIF = "'GFS Baskerville','Lora','Libre Baskerville','Baskerville','DejaVu Serif',serif"


def cover_html(folder):
    """Cover wie eine klassische Schallplattenhuelle: Rahmen, Titel, Notenlinien."""
    ground, ink, kind = COVERS[folder.split('/')[0]]
    name = Path(folder).name
    m = re.match(r'(.+?) (\d{4})$', name)
    title, year = (m.group(1), m.group(2)) if m else (name, '')
    lines = ''.join(f'<path d="M120 {y}C300 {y - 46} 500 {y + 46} 680 {y}"/>' for y in range(520, 601, 20))
    notes = ''.join(
        f'<g transform="translate({x} {y})"><ellipse rx="13" ry="9.5" transform="rotate(-20)" fill="{ink}"/>'
        f'<path d="M12 -3V-66" stroke-width="3"/></g>'
        for x, y in ((200, 562), (285, 536), (370, 548), (455, 574), (540, 588), (620, 570)))
    size = 84 if len(title) < 13 else 68
    return (f'<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">'
            f'<rect width="800" height="800" fill="{ground}"/><g fill="none" stroke="{ink}">'
            f'<rect x="38" y="38" width="724" height="724" stroke-width="4"/><rect x="52" y="52" width="696" height="696" stroke-width="1.5"/>'
            f'<g stroke-width="2" opacity=".85">{lines}</g>{notes}</g>'
            f'<g fill="{ink}" text-anchor="middle" font-family="{SERIF}">'
            f'<text x="404" y="190" font-size="30" letter-spacing="9">{kind.upper()}</text>'
            f'<text x="400" y="340" font-size="{size}">{title}</text>'
            f'<text x="403" y="410" font-size="40" letter-spacing="7">{year}</text></g></svg></body>')


def make_covers(browser, nc):
    page = browser.new_page(viewport={'width': 800, 'height': 800})
    base = Path(nc) / 'data' / ADMIN[0] / 'files' / SHARE_FOLDER
    for folder in sorted({d[0] for d in DEMO}):
        page.set_content(cover_html(folder))
        page.screenshot(path=str(base / folder / 'cover.jpg'), type='jpeg', quality=92)
    page.close()
    occ(nc, 'files:scan', ADMIN[0], '-q')


def occ(nc, *args, env=None):
    return subprocess.run(['php', 'occ', *args], cwd=nc, check=True, capture_output=True,
                          text=True, env={**os.environ, **(env or {})}).stdout


def prepare_files(nc):
    base = Path(nc) / 'data' / ADMIN[0] / 'files' / SHARE_FOLDER
    for folder, name, title, artist, secs, freq, day in DEMO:
        target = base / folder / (name + '.mp3')
        if target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi',
                        '-i', f'sine=frequency={freq}:duration={secs}', '-ac', '1', '-b:a', '48k',
                        '-metadata', f'title={title}', '-metadata', f'artist={artist}',
                        '-metadata', 'date=' + day[:4], str(target)], check=True)
        stamp = datetime.fromisoformat(day + 'T10:00:00').timestamp()
        os.utime(target, (stamp, stamp))
    occ(nc, 'files:scan', ADMIN[0], '-q')
    # Ohne Nextclouds englische Beispielordner bei neuen Nutzern
    occ(nc, 'config:system:set', 'skeletondirectory', '--value=')
    users = occ(nc, 'user:list', '--output=json')
    if LISTENER[0] not in json.loads(users):
        occ(nc, 'user:add', '--password-from-env', f'--display-name={LISTENER[2]}', LISTENER[0],
            env={'OC_PASS': LISTENER[1]})
    else:
        occ(nc, 'user:resetpassword', '--password-from-env', LISTENER[0], env={'OC_PASS': LISTENER[1]})


class Session:
    """Angemeldete Browser-Sitzung mit Zugriff auf die App-Schnittstelle."""

    def __init__(self, browser, url, user, password, **context):
        self.url = url
        self.ctx = browser.new_context(locale='de-DE', **context)
        # Ordnerbaum etwas breiter, damit die Ordnernamen ganz zu sehen sind
        self.ctx.add_init_script("try { localStorage.setItem('audioarchive_side_width', '320'); } catch (e) {}")
        self.page = self.ctx.new_page()
        self.page.goto(url + '/login')
        self.page.fill('#user', user)
        self.page.fill('#password', password)
        self.page.keyboard.press('Enter')
        self.page.wait_for_url(lambda u: '/login' not in u)
        self.page.wait_for_load_state('networkidle')
        self.token = self.page.evaluate('document.head.dataset.requesttoken')

    def api(self, method, path, data=None):
        headers = {'requesttoken': self.token, 'Content-Type': 'application/json'}
        r = self.page.request.fetch(self.url + APP + path, method=method, headers=headers,
                                    data=json.dumps(data) if data is not None else None)
        if not r.ok:
            raise RuntimeError(f'{method} {path}: {r.status} {r.text()[:300]}')
        return r.json()

    def close(self):
        self.ctx.close()


def ensure_share(admin):
    """Freigabe des Demo-Ordners an alle angemeldeten Nutzer, Kennung zurueck.

    Weitere Freigaben in den Demo-Ordnern (z. B. von Tests) werden entfernt,
    damit die Tabelle der Verwaltung auf Bild 4 immer gleich aussieht.
    """
    for s in admin.api('GET', '/api/shares').get('shares', []):
        if str(s.get('path', '')).startswith(SHARE_FOLDER + '/'):
            admin.api('POST', f"/api/shares/{s['id']}/delete", {})
    for s in admin.api('GET', '/api/shares?source=home&path=' + SHARE_FOLDER).get('shares', []):
        if s.get('kind') == 'internal' and s.get('path') == SHARE_FOLDER:
            return s['id']
    s = admin.api('POST', '/api/shares', {
        'source': 'home', 'path': SHARE_FOLDER, 'kind': 'internal',
        'members': [{'type': 'all', 'id': '*'}],
        'settings': {'title': SHARE_TITLE, 'featureOffline': True},
    })
    return s['share']['id']


def set_share_design(admin, share_id, design):
    share = next(s for s in admin.api('GET', '/api/shares')['shares'] if s['id'] == share_id)
    # Ohne Namensregeln, damit die Bilder die Dateinamen der Demo zeigen
    settings = dict(share['settings'], design=design, nameRules=[], title=SHARE_TITLE)
    admin.api('POST', f'/api/shares/{share_id}', {'settings': settings})


def open_recording(page, url, source, path, play=True, at=74):
    """App mit einer Aufnahme oeffnen; sie laeuft ab `at` Sekunden (Pause-Symbol, "Laeuft gerade")."""
    page.goto(url + '#open=' + source + '|' + path)
    page.wait_for_load_state('networkidle')
    name = Path(path).stem
    row = page.locator('.explorer-row', has_text=name).first
    row.wait_for()
    if play:
        row.click()
        page.wait_for_function('() => { const a = document.querySelector("audio"); return a && a.duration > 0; }')
        page.evaluate(f'() => {{ document.querySelector("audio").currentTime = {at}; }}')
    # Sprungmarke der Adresse (Ring um die Zeile) gehoert nicht auf das Bild
    page.evaluate("""() => {
        document.querySelectorAll('.aa-jump-target').forEach((x) => x.classList.remove('aa-jump-target'));
        document.activeElement && document.activeElement.blur();
    }""")
    page.mouse.move(0, 0)
    page.wait_for_timeout(1200)


# ---------------------------------------------------------------------------
# Store-Bilder: Aufnahme der App, gerahmt auf blauem Grund
# ---------------------------------------------------------------------------
DESK = dict(viewport={'width': 1280, 'height': 760}, device_scale_factor=2)
PHONE = dict(viewport={'width': 390, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)


def frame(browser, target, title, sub, shots, phone=False):
    """Setzt Aufnahmen (PNG-Bytes) mit Ueberschrift auf ein Bild von 1600 x 1000."""
    import base64
    pics = ''.join(f'<img src="data:image/png;base64,{base64.b64encode(s).decode()}">' for s in shots)
    css = ('img{height:796px;border-radius:38px;border:7px solid #10202c}' if phone
           else 'img{width:1280px;border-radius:14px}')
    page = browser.new_page(viewport={'width': 1600, 'height': 1000})
    page.set_content(f"""<style>
      *{{box-sizing:border-box}} body{{margin:0;height:1000px;overflow:hidden;text-align:center;color:#fff;
        background:radial-gradient(1200px 700px at 50% 0,#1a86bf 0,transparent 70%),linear-gradient(180deg,#00679e,#003a5a)}}
      h1{{font:400 46px/1.1 {SERIF};margin:36px 0 8px}} p{{font:400 21px/1.3 Inter,'Noto Sans',sans-serif;margin:0 0 30px;color:#d5e8f4}}
      .r{{display:flex;justify-content:center;gap:56px}} {css} img{{box-shadow:0 0 0 1px rgba(255,255,255,.3),0 26px 60px rgba(0,20,35,.45)}}
      </style><h1>{title}</h1><p>{sub}</p><div class="r">{pics}</div>""")
    page.wait_for_timeout(400)
    page.screenshot(path=str(target))
    page.close()


def shot_library(browser, url, share_id, out):
    """Bild 1: Bibliothek am Rechner, eingebettet in Nextcloud."""
    s = Session(browser, url, LISTENER[0], LISTENER[1], **DESK)
    s.api('POST', '/api/user/settings', {'design': 'nextcloud'})
    open_recording(s.page, url + APP + '/', f'in:{share_id}', TRACK)
    shot = s.page.screenshot()
    s.close()
    frame(browser, out / '1-library.png', 'Deine Aufnahmen, schön geordnet',
          'Ordner durchsuchen, anhören, im Hintergrund weiterhören – direkt in Nextcloud', [shot])
    Image.open(out / '1-library.png').convert('RGB').resize((640, 400), Image.LANCZOS).save(
        out / '1-library-small.png', optimize=True)


def shot_phone(browser, url, share_id, out):
    """Bild 2: installierte App am Telefon - Liste, grosser Player, dunkle Ansicht."""
    left, right = phone_pair(browser, url, share_id, 'nextcloud')
    s = Session(browser, url, LISTENER[0], LISTENER[1], color_scheme='dark', **PHONE)
    open_recording(s.page, url + APP + '/app', f'in:{share_id}', TRACK)
    dark = s.page.screenshot()
    s.close()
    frame(browser, out / '2-player-phone.png', 'Wie eine App auf dem Telefon',
          'Installierbar, auch offline und auf dem Sperrbildschirm – hell oder dunkel', [left, right, dark], phone=True)


def shot_share(browser, url, out):
    """Bild 3: Ordner teilen - ausgefuelltes Formular fuer einen neuen Link."""
    s = Session(browser, url, *ADMIN, **DESK)
    s.api('POST', '/api/user/settings', {'design': 'nextcloud'})
    open_recording(s.page, url + APP + '/', 'home', SHARE_FOLDER + '/' + CONCERT + '/01 Air.mp3', play=False)
    s.page.click('#folder-teilen-btn')
    s.page.locator('#teilen-panel button', has_text='Neuer Link').first.click()
    s.page.wait_for_timeout(800)
    s.page.locator('#teilen-panel input[type=text]').first.fill('sommerkonzert')
    s.page.locator('#teilen-panel input[type=date]').first.fill(f'{datetime.now().year + 1}-12-31')
    s.page.wait_for_timeout(300)
    # Beispieladresse statt der Adresse des Testrechners
    s.page.evaluate("""(url) => {
        const w = document.createTreeWalker(document.getElementById('teilen-panel'), NodeFilter.SHOW_TEXT);
        while (w.nextNode()) w.currentNode.data = w.currentNode.data.replace(url, 'https://cloud.example.com');
    }""", url)
    s.page.evaluate('() => document.activeElement && document.activeElement.blur()')
    s.page.mouse.move(0, 0)
    s.page.wait_for_timeout(600)
    shot = s.page.screenshot()
    s.close()
    frame(browser, out / '3-share.png', 'Teilen – auch ohne Nextcloud-Konto',
          'Eigener Link je Ordner, auf Wunsch mit Passwort, Ablaufdatum und eigenem Aussehen', [shot])


def demo_stats(url, admin, page):
    """Link-Freigabe mit Beispielzahlen der letzten zehn Wochen (immer gleiche Verteilung)."""
    import random
    from datetime import timedelta
    rnd = random.Random(7)
    share = admin.api('POST', '/api/shares', {'source': 'home', 'path': SHARE_FOLDER + '/' + CONCERT, 'kind': 'link',
                                              'settings': {'title': 'Sommerkonzert 2026', 'design': 'nextcloud'}})['share']
    tracks = [(d[1] + '.mp3', d[4]) for d in DEMO if d[0] == CONCERT]
    hours = {6: 1, 7: 4, 8: 7, 9: 6, 10: 4, 11: 4, 12: 6, 13: 5, 14: 4, 15: 5, 16: 7, 17: 9, 18: 12, 19: 16, 20: 19, 21: 14, 22: 7, 23: 2}
    items, times = {}, {}
    for back in range(70):
        day = datetime.now() - timedelta(days=back)
        for _ in range(int((10 if day.weekday() >= 5 else 5) * (1.5 - back / 100) * rnd.uniform(.6, 1.3))):
            i = rnd.choices(range(len(tracks)), weights=[5, 7, 10, 8, 4, 3])[0]
            heard = int(tracks[i][1] * rnd.uniform(.55, 1))
            h = rnd.choices(list(hours), weights=list(hours.values()))[0]
            for store, key in ((items, (tracks[i][0], day.year * 100 + day.month)), (times, (int(day.strftime('%Y%m%d')), h))):
                v = store.setdefault(key, [0, 0])
                v[0] += heard
                v[1] += 1
    items = [{'p': k[0], 'm': k[1], 't': v[0], 'n': v[1]} for k, v in items.items()]
    times = [{'d': k[0], 'h': k[1], 't': v[0], 'n': v[1]} for k, v in times.items()]
    for i in range(0, max(len(items), len(times)), 100):
        r = page.request.post(url + APP + '/api/stats', data={
            's': share['token'], 'items': items[i:i + 100], 'times': times[i:i + 100]})
        if not r.ok:
            raise RuntimeError(f'stats: {r.status}')
    return share


def shot_stats(browser, url, admin, out):
    """Bild 4: Statistik einer Freigabe (Beispielzahlen)."""
    share = demo_stats(url, admin, admin.page)
    s = Session(browser, url, *ADMIN, **DESK)
    open_recording(s.page, url + APP + '/', 'home', SHARE_FOLDER + '/' + CONCERT + '/01 Air.mp3', play=False)
    s.page.click('#folder-teilen-btn')
    s.page.locator('.share-item-tabs button', has_text='Statistik').first.click()
    s.page.wait_for_timeout(1500)
    s.page.locator('.share-item-tabs').first.evaluate("e => e.closest('.share-item, li, div').scrollIntoView({block: 'start'})")
    s.page.mouse.move(0, 0)
    s.page.wait_for_timeout(600)
    shot = s.page.screenshot()
    s.close()
    admin.api('POST', f"/api/shares/{share['id']}/delete", {})
    frame(browser, out / '4-statistics.png', 'Sehen, was gern gehört wird',
          'Statistik je Freigabe – nur Summen, ohne Bezug zu Personen', [shot])


def compose_side_by_side(left_png, right_png, target, margin=40, gap=40, bg=(241, 236, 230)):
    import io
    a = Image.open(io.BytesIO(left_png)).convert('RGB')
    b = Image.open(io.BytesIO(right_png)).convert('RGB')
    canvas = Image.new('RGB', (margin * 2 + a.width + gap + b.width, margin * 2 + max(a.height, b.height)), bg)
    canvas.paste(a, (margin, margin))
    canvas.paste(b, (margin + a.width + gap, margin))
    canvas.save(target, optimize=True)


MANUAL = ROOT / 'img' / 'manual'


def save_jpg(png, target, width=1000):
    """PNG (Bytes oder Pfad) als JPEG in Anleitungsgroesse speichern."""
    import io
    img = Image.open(io.BytesIO(png) if isinstance(png, bytes) else png).convert('RGB')
    if img.width != width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(target, 'JPEG', quality=85, optimize=True, progressive=True)


def phone_pair(browser, url, share_id, design):
    """Telefon: Liste und Vollbild-Player nebeneinander (PNG-Bytes je Seite)."""
    s = Session(browser, url, LISTENER[0], LISTENER[1], **PHONE)
    s.api('POST', '/api/user/settings', {'design': design})
    open_recording(s.page, url + APP + '/app', f'in:{share_id}',
                   TRACK)
    left = s.page.screenshot()
    s.page.click('#btn-expand')
    s.page.wait_for_timeout(1500)
    right = s.page.screenshot()
    s.close()
    return left, right


def shot_manual(browser, url, admin, share_id, out):
    """Bilder der Anleitung (ab 1.6.0) - vorher noch von 1.0.0.

    Zwei Saetze: Modern (img/manual/, auch fuer die PDFs) und Klassisch
    (img/manual/klassisch/). Die Anleitung zeigt den, der zur Gestaltung
    des Lesers passt (ManualController::imageSet).
    """
    import tempfile
    view = {'viewport': {'width': 1000, 'height': 750}}
    for design, target in (('custom', MANUAL), ('nextcloud', MANUAL / 'klassisch')):
        target.mkdir(parents=True, exist_ok=True)
        # Die Freigabe bringt ihre eigene Gestaltung mit - passend setzen
        set_share_design(admin, share_id, design)
        # Bibliothek in der App
        s = Session(browser, url, LISTENER[0], LISTENER[1], **view)
        s.api('POST', '/api/user/settings', {'design': design})
        open_recording(s.page, url + APP + '/app', f'in:{share_id}',
                       TRACK)
        save_jpg(s.page.screenshot(), target / 'library.jpg')
        s.close()
        # Ordner teilen: neuer Link mit den Tabs
        s = Session(browser, url, *ADMIN, **view)
        s.api('POST', '/api/user/settings', {'design': design})
        open_recording(s.page, url + APP + '/app', 'home',
                       SHARE_FOLDER + '/' + CONCERT + '/01 Air.mp3', play=False)
        s.page.click('#folder-teilen-btn')
        s.page.locator('#teilen-panel button', has_text='Neuer Link').first.click()
        s.page.wait_for_timeout(1200)
        s.page.mouse.move(0, 0)
        save_jpg(s.page.screenshot(), target / 'share.jpg')
        s.close()
        # Telefon
        left, right = phone_pair(browser, url, share_id, design)
        with tempfile.TemporaryDirectory() as tmp:
            compose_side_by_side(left, right, Path(tmp) / 'phone.png')
            save_jpg(Path(tmp) / 'phone.png', target / 'player-phone.jpg')
        # Verwaltung (sieht in beiden gleich aus: Nextcloud selbst)
        s = Session(browser, url, *ADMIN, **view)
        s.page.goto(url + '/settings/admin/audioarchive')
        s.page.wait_for_load_state('networkidle')
        s.page.wait_for_timeout(1000)
        save_jpg(s.page.screenshot(), target / 'admin.jpg')
        s.close()
    set_share_design(admin, share_id, 'custom')
    # Danach wieder Modern fuer beide Testkonten
    for user, password in ((LISTENER[0], LISTENER[1]), ADMIN):
        s = Session(browser, url, user, password)
        s.api('POST', '/api/user/settings', {'design': 'custom'})
        s.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--nc', required=True, help='Verzeichnis der Test-Nextcloud (mit occ)')
    ap.add_argument('--url', default='http://127.0.0.1:8080/index.php')
    ap.add_argument('--out', default=str(ROOT / 'screenshots'))
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    prepare_files(args.nc)
    with sync_playwright() as p:
        # Deutsches Datumsformat in Datumsfeldern: Chromium richtet sich
        # nach der Sprache des Prozesses, nicht nach locale des Kontexts
        browser = p.chromium.launch(args=['--lang=de-DE'], env={
            **os.environ, 'LANG': 'de_DE.UTF-8', 'LANGUAGE': 'de', 'LC_ALL': 'de_DE.UTF-8'})
        make_covers(browser, args.nc)
        admin = Session(browser, args.url, *ADMIN)
        admin.page.request.put(args.url.replace('/index.php', '') + '/ocs/v2.php/cloud/users/' + ADMIN[0], data={
            'key': 'displayname', 'value': OWNER_NAME}, headers={'OCS-APIRequest': 'true', 'requesttoken': admin.token})
        share_id = ensure_share(admin)
        set_share_design(admin, share_id, 'nextcloud')
        shot_library(browser, args.url, share_id, out)
        shot_phone(browser, args.url, share_id, out)
        shot_share(browser, args.url, out)
        shot_stats(browser, args.url, admin, out)
        shot_manual(browser, args.url, admin, share_id, out)
        admin.close()
        browser.close()
    version = (ROOT / 'appinfo' / 'info.xml').read_text().split('<version>')[1].split('<')[0]
    # release.sh prueft diese Datei: Bilder muessen zur Version passen
    (out / 'version.txt').write_text(version + '\n')
    # Bild-Adressen in info.xml auf den Tag dieser Version (ab 1.5.1): Der
    # Store speichert Bilder unbegrenzt zwischen - unter gleicher Adresse
    # bliebe dort das alte Bild stehen
    info = ROOT / 'appinfo' / 'info.xml'
    text = info.read_text()
    new = re.sub(r'(raw\.githubusercontent\.com/[^/]+/[^/]+/)[^/]+(/screenshots/)',
                 lambda m: m.group(1) + 'v' + version + m.group(2), text)
    if new != text:
        info.write_text(new)
        print(f'info.xml: Bild-Adressen auf v{version} gesetzt')
    print(f'Bildschirmfotos fuer {version} in {out}:')
    for f in sorted(out.glob('*.png')):
        print(f'  {f.name}  {Image.open(f).size}')
    print(f'Bilder der Anleitung in {MANUAL}:')
    for f in sorted(MANUAL.glob('**/*.jpg')):
        print(f'  {f.relative_to(MANUAL)}  {Image.open(f).size}')


if __name__ == '__main__':
    main()
