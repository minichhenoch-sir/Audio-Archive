/**
 * Service Worker der App.
 *
 * Aufgaben:
 *   1. Audio aus dem Offline-Speicher ausliefern (inkl. Byte-Bereichen)
 *   2. Oberflaeche (Seite, Stylesheet, Skripte, Bilder) offline bereithalten
 *
 * Zwei Erfahrungen aus frueheren Fassungen stecken hier drin:
 *
 * a) Ein Service Worker erbt die Sicherheitsrichtlinie der ANTWORT, mit der
 *    er selbst ausgeliefert wurde. Er kommt hier aus einem Controller, der
 *    ihm ausdruecklich "connect-src 'self'" mitgibt - sonst duerfte er gar
 *    nichts abrufen und wuerde die ganze Seite lahmlegen.
 *
 * b) Wer respondWith() aufruft, uebernimmt die volle Verantwortung fuer die
 *    Antwort. Deshalb wird hier so wenig wie moeglich abgefangen, und jeder
 *    Zweig liefert in jedem Fall eine gueltige Antwort.
 */

const SHELL_CACHE = 'audioarchive-shell-v13';

// Beide Audio-Speicher sind bewusst NICHT versioniert: Sie sollen
// App-Updates ueberleben, damit heruntergeladene Aufnahmen nicht verloren
// gehen.
const OFFLINE_AUDIO_CACHE = 'audioarchive-offline-audio';
const PREFETCH_CACHE = 'audioarchive-prefetch-audio';

/** Adresse der zuletzt erfolgreich geladenen Seite, fuer den Offline-Start. */
const PAGE_CACHE_KEY = 'audioarchive-last-page';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL_CACHE));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('audioarchive-shell-') && key !== SHELL_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/**
 * Beantwortet eine Audio-Anfrage aus einem der beiden Speicher.
 *
 * Besonderheit: Das <audio>-Element fordert Audio praktisch immer per
 * HTTP-Range-Request an. Im Speicher liegt aber die vollstaendige Datei als
 * gewoehnliche 200-Antwort, weil sich Teilantworten (206) nicht ablegen
 * lassen. Deshalb wird das angeforderte Stueck hier selbst herausgeschnitten -
 * ohne das koennte man offline nicht spulen, und auf manchen Geraeten wuerde
 * die Wiedergabe gar nicht erst starten.
 */
/**
 * Adresse ohne den Wiederholungszaehler 'retry' (siehe player.js,
 * Wiederaufnahme nach Fehlern): Gespeichert ist die Aufnahme unter der
 * Adresse ohne diesen Zusatz.
 */
function cacheKeyFor(rawUrl) {
  /*
   * Bewusst per Textersetzung, NICHT ueber url.searchParams.delete() (ab
   * 0.18.3): searchParams schreibt beim Loeschen die ganze Abfrage neu und
   * macht dabei aus %20 ein "+" (ebenso bei ( ) ! ' *). Die Adresse passte
   * dann nicht mehr zum gespeicherten Eintrag - jede Aufnahme mit
   * Leerzeichen im Namen ("Vortrag 1.mp3") kam nie aus dem Offline-Speicher,
   * weder offline noch aus dem Vorausladen.
   */
  if (!/[?&]retry=/.test(rawUrl)) return rawUrl;
  return rawUrl
    .replace(/([?&])retry=[^&#]*(&)?/, (match, sep, amp) => (amp ? sep : ''))
    .replace(/[?&]$/, '');
}

async function serveAudioFromCache(request) {
  let cached = null;
  const key = cacheKeyFor(request.url);

  for (const name of [OFFLINE_AUDIO_CACHE, PREFETCH_CACHE]) {
    const cache = await caches.open(name);
    // Ohne ignoreSearch: Der Pfad steckt im Abfrageteil und muss genau passen.
    cached = await cache.match(key);
    if (cached) break;
  }

  if (!cached) return null;

  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) return cached;

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return cached;

  /*
   * Als Blob statt als ArrayBuffer (ab 0.15.1): Ein Blob aus dem Speicher
   * liegt beim Browser auf der Platte, slice() kopiert nichts. Mit
   * arrayBuffer() wurde bei JEDEM Spulen die ganze Datei in den
   * Arbeitsspeicher geladen - bei einer zweistuendigen Aufnahme ueber 100 MB.
   * Auf Telefonen fuehrte das zu Abbruechen ("data source error"), vor allem
   * beim Spulen ans Ende; im Test mit Chromium reproduzierbar.
   */
  const blob = await cached.blob();
  const total = blob.size;

  let start = match[1] === '' ? null : parseInt(match[1], 10);
  let end = match[2] === '' ? null : parseInt(match[2], 10);

  if (start === null && end !== null) {
    // Form "bytes=-500": die letzten N Bytes
    start = Math.max(0, total - end);
    end = total - 1;
  } else {
    if (start === null) start = 0;
    if (end === null || end >= total) end = total - 1;
  }

  if (start > end || start >= total) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const type = cached.headers.get('Content-Type') || 'audio/mpeg';
  const slice = blob.slice(start, end + 1, type);

  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Length': String(slice.size),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
    },
  });
}

// ---------- Anleitung (ab 1.0.2) ----------
/*
 * Die Anleitung (/anleitung, /anleitung/admin) soll auch offline lesbar
 * sein. Gespeichert wird sie OHNE Abfrageteil (?back=...), dazu ihr
 * Stylesheet und ihre Bilder. Offline wird das Ziel von "Zurueck zur App"
 * aus der aktuellen Adresse neu eingesetzt - sonst fuehrte der Knopf zu
 * der Seite, von der aus die Anleitung zuerst gespeichert wurde.
 */
function isManualPage(url) {
  return /\/audioarchive\/anleitung(\/admin)?\/?$/.test(url.pathname);
}

function manualKey(url) {
  return url.origin + url.pathname.replace(/\/+$/, '');
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Seite speichern, dazu Stylesheet und Bilder der App, die sie verwendet. */
async function storeManual(url, response) {
  const cache = await caches.open(SHELL_CACHE);
  const html = await response.clone().text();
  await cache.put(manualKey(url), new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  }));
  const assets = [];
  html.replace(/(?:href|src)="([^"]+)"/g, (match, raw) => {
    const href = raw.replace(/&amp;/g, '&');
    if (/\/audioarchive\/(css|img)\//.test(href)) assets.push(new URL(href, url).href);
    return match;
  });
  await Promise.all(assets.map((asset) => cache.match(asset).then((hit) => hit || fetch(asset)
    .then((res) => (res.ok ? cache.put(asset, res) : null))
    .catch(() => null))));
}

async function manualFromCache(url) {
  const cached = await caches.match(manualKey(url));
  if (!cached) return null;
  let html = await cached.text();
  const back = url.searchParams.get('back') || '';
  if (back.startsWith('/') && !back.startsWith('//') && back.includes('/audioarchive/')) {
    html = html.replace(/<a id="m-back"[^>]*>/, '<a id="m-back" class="m-btn" href="' + escapeHtml(back) + '">');
  }
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/**
 * Ist das eine Seite ohne Nextcloud-Leiste? Das sind die installierbare
 * Fassung (/app) und die oeffentliche Seite (/s/<token>).
 */
function isStandalonePage(url) {
  const path = url.pathname.replace(/\/+$/, '');
  return path.endsWith('/audioarchive/app') || /\/audioarchive\/s\/[^/]+$/.test(path);
}

/** Schluessel der gespeicherten Seite, ohne Abfrageteil (ab 1.16.1). */
function pageKey(url) {
  return url.origin + url.pathname.replace(/\/+$/, '') + '?aa-page=1';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // ---------- Anleitung (ab 1.0.2): Seitenaufruf oder Vorausladen ----------
  if (sameOrigin && isManualPage(url)) {
    event.respondWith(
      fetch(request, request.mode === 'navigate' ? { redirect: 'manual' } : {})
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            event.waitUntil(storeManual(url, copy).catch(() => null));
          }
          return response;
        })
        .catch(async () => (await manualFromCache(url)) || new Response(
          '<!DOCTYPE html><meta charset="utf-8"><p>Keine Verbindung – die Anleitung ist noch nicht gespeichert.</p>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        ))
    );
    return;
  }

  // ---------- Seitenaufrufe ----------
  if (request.mode === 'navigate') {
    /*
     * redirect: 'manual' ist hier entscheidend. Nextcloud beantwortet die
     * App-Adresse mit einer Weiterleitung; folgt der Worker ihr selbst,
     * erhaelt er eine als "weitergeleitet" markierte Antwort - und die darf
     * bei einem Seitenaufruf nicht an respondWith() uebergeben werden. Mit
     * 'manual' bekommt er stattdessen eine Antwort, die der Browser selbst
     * aufloest.
     */
    event.respondWith(
      fetch(request, { redirect: 'manual' })
        .then((response) => {
          // Letzte funktionierende Seite fuer den Offline-Start aufheben -
          // aber nur die Fassungen OHNE Nextcloud-Leiste. Die eingebettete
          // Seite braucht Nextclouds Skripte und Stylesheets, die hier
          // nicht gespeichert werden; offline bliebe sie leer.
          if (response && response.ok && response.type === 'basic' && isStandalonePage(url)) {
            const copy = response.clone();
            const own = response.clone();
            event.waitUntil(caches.open(SHELL_CACHE).then((cache) => Promise.all([
              cache.put(PAGE_CACHE_KEY, copy),
              cache.put(pageKey(url), own),
            ])).catch(() => null));
          }
          return response;
        })
        .catch(async () => {
          // Zuerst genau diese Seite (ab 1.16.1): Wer die App und einen Link
          // nutzt, bekam offline sonst die zuletzt geoeffnete der beiden
          const cached = (isStandalonePage(url) && await caches.match(pageKey(url)))
            || await caches.match(PAGE_CACHE_KEY);
          return cached || new Response(
            '<!DOCTYPE html><meta charset="utf-8"><p>Keine Verbindung.</p>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        })
    );
    return;
  }

  if (!sameOrigin) {
    return;
  }

  // ---------- Audio ----------
  if (url.pathname.endsWith('/api/stream')) {
    event.respondWith(
      serveAudioFromCache(request)
        .then((cached) => cached || fetch(request))
        .catch(() => fetch(request))
    );
    return;
  }

  // ---------- Ordnerliste ----------
  /*
   * Erst Netz, bei Ausfall aus dem Speicher.
   *
   * Beim Offline-Speichern eines Ordners wird dessen Liste mit abgelegt.
   * Dadurch stehen ohne Verbindung auch Kuenstler, Album und Spieldauer zur
   * Verfuegung - die stecken naemlich NUR in dieser Antwort, nicht in den
   * Audiodateien selbst. Jeder Aufruf mit Verbindung frischt den Speicher
   * nebenbei auf.
   */
  if (url.pathname.endsWith('/api/list')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(OFFLINE_AUDIO_CACHE).then((cache) => {
              // Nur auffrischen, was bereits gespeichert ist - sonst wuerde
              // sich der Speicher mit Ordnern fuellen, die gar nicht offline
              // verfuegbar sind.
              cache.match(request.url).then((existing) => {
                if (existing) cache.put(request.url, copy);
              });
            });
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE);
          const cached = await cache.match(request.url);
          return cached || new Response(
            JSON.stringify({ error: 'offline' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          );
        })
    );
    return;
  }

  // ---------- Uebrige Schnittstellen: immer aus dem Netz ----------
  // Anmeldung und Einstellungen sind zu veraenderlich zum Speichern.
  /*
   * Cover (ab 0.14): zuerst aus dem Offline-Speicher (beim Speichern eines
   * Ordners mit abgelegt), sonst aus dem Netz. Ohne Verbindung und ohne
   * gespeichertes Bild ein 404 - der Player zeigt dann das App-Symbol.
   */
  if (url.pathname.endsWith('/api/cover')) {
    event.respondWith(
      caches.open(OFFLINE_AUDIO_CACHE)
        .then((cache) => cache.match(request.url))
        .then((cached) => cached || fetch(request))
        .catch(() => new Response('', { status: 404 }))
    );
    return;
  }

  if (url.pathname.includes('/api/')) {
    return;
  }

  // ---------- Oberflaeche ----------
  // Stylesheet, Skripte und Bilder: erst Netz, dann Speicher. So kommen
  // Aenderungen sofort an, und offline sieht die App trotzdem nicht kaputt
  // aus. Die Adressen tragen eine Versionskennung, alte Fassungen werden
  // also nie faelschlich weiterverwendet.
  //
  // Nur Dateien dieser App: Innerhalb von Nextcloud laufen auch Nextclouds
  // eigene Skripte und Stylesheets hier durch. Die gehoeren nicht in
  // diesen Speicher. Ausnahme: die Theming-App. Bei Nextcloud-Gestaltung
  // kommen Farben und Hintergrund von dort, und ohne sie saehe die
  // installierte App offline ungestaltet aus.
  if (!url.pathname.includes('/audioarchive/') && !url.pathname.includes('/apps/theming/')) {
    return;
  }

  if (/\.(css|js|png|jpe?g|webp|svg|webmanifest)$/.test(url.pathname) || url.search.includes('v=')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || new Response('', { status: 504 });
        })
    );
  }
});
