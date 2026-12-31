/**
 * app.js
 * Steuert Login-Flow (inkl. Admin-Trigger), Anzeige-Einstellungen
 * (Titel/Untertitel/Hintergrund) und die Explorer-artige Ordnernavigation.
 */

(() => {
  const loginScreen = document.getElementById('login-screen');
  const mainScreen = document.getElementById('main-screen');
  const loginForm = document.getElementById('login-form');
  const loginPassword = document.getElementById('login-password');
  const loginError = document.getElementById('login-error');
  const loginSubmit = document.getElementById('login-submit');
  const loginTitle = document.getElementById('login-title');
  // Links mit persoenlichen Konten (ab 1.7.0): Name/E-Mail und "Passwort vergessen"
  const loginUser = document.getElementById('login-user');
  const loginForgot = document.getElementById('login-forgot');
  const loginInfo = document.getElementById('login-info');
  const accountLogin = AudioArchive.accountLogin === true && !!loginUser;
  if (accountLogin) {
    loginUser.hidden = false;
    loginUser.required = true;
    if (loginForgot) loginForgot.hidden = false;
    const hint = document.querySelector('.login-hint');
    if (hint) hint.textContent = 'Bitte mit deinem Namen oder deiner E-Mail-Adresse und deinem Passwort anmelden.';
  }
  /** Was offline geprueft wird: bei Konten Name und Passwort zusammen. */
  function offlineSecret(password) {
    return accountLogin ? loginUser.value.trim().toLowerCase() + '\n' + password : password;
  }
  const logoutBtn = document.getElementById('logout-btn');
  const topbarTitle = document.getElementById('topbar-title');
  const topbarSubtitle = document.getElementById('topbar-subtitle');
  const topbarLine = document.getElementById('topbar-line');
  const libraryStatus = document.getElementById('library-status');
  const breadcrumbEl = document.getElementById('breadcrumb');
  const listContainer = document.getElementById('list-container');
  const offlineBar = document.getElementById('offline-bar');
  const offlineBtn = document.getElementById('offline-btn');
  const offlineInfo = document.getElementById('offline-info');

  // Navigationszustand des Explorers: bildet die ECHTE Ordnerstruktur ab.
  // view.source ist die Quelle ('shared' = gemeinsamer Ordner, 'home' =
  // eigene Dateien), view.path der relative Pfad des geöffneten Ordners
  // ('' = Audio-Hauptverzeichnis), beliebig tief verschachtelt.
  let currentEntries = [];
  // Suche (ab 0.22.0) - wird weiter unten angelegt, siehe "Suche"
  let searchApi = null;

  /**
   * Auswahl der Wiederholen-Vorgabe (ab 0.28.0, Vikunja #2). '' = Vorgabe
   * der naechsthoeheren Ebene; deren Wert steht in Klammern dahinter.
   */
  function repeatDefaultSelect(value, inheritLabel) {
    const select = document.createElement('select');
    select.className = 'panel-input';
    const inherited = AudioArchive.repeatLabels[AudioArchive.adminRepeatDefault] || '';
    const options = [['', inheritLabel + (inherited ? ' (' + inherited + ')' : '')]]
      .concat(['next', 'off', 'folder', 'one'].map((m) => [m, AudioArchive.repeatLabels[m]]));
    options.forEach(([v, label]) => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = label;
      select.appendChild(opt);
    });
    select.value = value || '';
    return select;
  }
  // Weiterhoeren-Karte (ab 0.23.0), siehe "Weiterhoeren"
  let resumeApi = null;
  // Favoriten (ab 0.24.0), siehe "Favoriten"
  let favApi = null;
  // Sortierung der Liste (ab 0.22.0), siehe "Datum und Sortierung"
  const SORT_KEY = 'audioarchive_sort';
  // ab 0.38.0 (Vikunja #30): Name / Neueste / Zufaellig, dazu die Richtung
  const SORT_MODES = ['name', 'newest', 'random'];
  const SORT_DIR_KEY = 'audioarchive_sort_dir';
  const SORT_SEED_KEY = 'audioarchive_sort_seed';
  let sortMode = SORT_MODES.includes(AudioArchive.sortDefault) ? AudioArchive.sortDefault : 'name';
  let sortDesc = false; // false = gewohnte Richtung (A-Z, neueste zuerst)
  let sortSeed = Math.floor(Math.random() * 1e9);
  try {
    const stored = localStorage.getItem(SORT_KEY);
    if (SORT_MODES.includes(stored)) sortMode = stored;
    sortDesc = localStorage.getItem(SORT_DIR_KEY) === 'desc';
    const seed = parseInt(localStorage.getItem(SORT_SEED_KEY) || '', 10);
    if (seed > 0) sortSeed = seed;
  } catch (e) { /* ohne Speicher: Vorgabe */ }
  let view = { source: 'shared', path: '' };

  // ------------------------------------------------------------------
  // Installierte App, aber mit Nextcloud-Rahmen gestartet?
  // ------------------------------------------------------------------
  /*
   * Bis 0.7 war die Startadresse der installierten App /apps/audioarchive/.
   * Dort liegt jetzt die Fassung MIT Nextcloud-Leiste. Bereits installierte
   * Apps starten dort, bis der Browser das neue Manifest uebernommen hat -
   * sie werden deshalb auf die Fassung ohne Leiste umgeleitet.
   */
  const runsAsInstalledApp = window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;

  if (AudioArchive.isEmbedded() && runsAsInstalledApp && AudioArchive.standaloneUrl) {
    location.replace(AudioArchive.standaloneUrl);
    return;
  }

  // ------------------------------------------------------------------
  // Knopf "App installieren"
  // ------------------------------------------------------------------
  /*
   * Innerhalb von Nextcloud kann die Seite nicht installiert werden (dort
   * gilt Nextclouds Manifest). Der Knopf fuehrt deshalb zur Fassung ohne
   * Leiste; dort bietet der Browser die Installation an.
   *
   * In der Fassung ohne Leiste erscheint der Knopf nur, wenn der Browser
   * die Installation direkt anbietet (Chrome, Edge, Android). Safari kennt
   * das nicht - dort geht es ueber "Teilen > Zum Home-Bildschirm".
   */
  const installBtn = document.getElementById('install-btn');
  let installPrompt = null;

  /*
   * Geteilte Links (ab 0.21.1, Vikunja #27): Der Knopf steht IMMER da.
   * Bietet der Browser die Installation selbst an, startet er sie; sonst
   * (iPhone/Safari, Firefox, bereits abgelehnt ...) erscheint eine kurze
   * Anleitung passend zum Geraet. Innerhalb von Nextcloud bleibt es wie
   * bisher.
   */
  const installHelp = document.getElementById('install-help');

  function installSteps() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isFirefox = /Firefox|FxiOS/i.test(ua);
    const isSafariMac = !isIOS && /Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua);
    if (isIOS && /CriOS|EdgiOS|FxiOS|OPiOS/.test(ua)) {
      // Andere Browser auf dem iPhone (ab iOS 16.4), Vikunja #27
      return [
        'Oben rechts in der Adressleiste auf <strong>Teilen</strong> tippen (Quadrat mit Pfeil nach oben; evtl. erst im Menü ⋯).',
        '<strong>„Zum Home-Bildschirm“</strong> wählen.',
        'Mit <strong>„Hinzufügen“</strong> bestätigen.',
      ];
    }
    if (isIOS) {
      return [
        'Unten (iPad: oben) auf <strong>Teilen</strong> tippen – das Quadrat mit dem Pfeil nach oben.',
        '<strong>„Zum Home-Bildschirm“</strong> wählen (evtl. etwas nach unten wischen).',
        'Oben rechts auf <strong>„Hinzufügen“</strong> tippen.',
      ];
    }
    if (isAndroid) {
      return [
        'Oben rechts das <strong>Menü</strong> öffnen (drei Punkte ⋮).',
        isFirefox ? '<strong>„Installieren“</strong> wählen.'
          : '<strong>„App installieren“</strong> bzw. <strong>„Zum Startbildschirm hinzufügen“</strong> wählen.',
        'Mit <strong>„Installieren“</strong> bestätigen.',
      ];
    }
    if (isSafariMac) {
      return [
        'Oben im Menü <strong>Ablage</strong> öffnen.',
        '<strong>„Zum Dock hinzufügen …“</strong> wählen und bestätigen.',
      ];
    }
    if (isFirefox && /Windows/.test(ua)) {
      return [
        'Rechts in der Adressleiste auf das Symbol <strong>„Zur Taskleiste hinzufügen“</strong> klicken (neuere Firefox-Versionen).',
        'Fehlt das Symbol: Firefox aktualisieren – oder die Seite in <strong>Chrome</strong> oder <strong>Edge</strong> öffnen.',
      ];
    }
    if (isFirefox) {
      return [
        'Firefox kann am Mac und unter Linux keine Apps installieren.',
        'Am einfachsten in <strong>Chrome</strong> oder <strong>Edge</strong> öffnen – oder die Seite als Lesezeichen speichern.',
      ];
    }
    return [
      'In der Adressleiste rechts auf das <strong>Installieren-Symbol</strong> klicken (Bildschirm mit Pfeil).',
      'Fehlt das Symbol: im Browser-Menü <strong>„App installieren“</strong> bzw. <strong>„Installieren“</strong> wählen.',
    ];
  }

  if (installHelp) {
    document.getElementById('install-help-close').addEventListener('click', () => {
      installHelp.hidden = true;
    });
  }

  /*
   * Ab 0.39.0 (Vikunja #27, Wunsch: "automatisch erkennen, ob man
   * installieren kann, und dann direkt installieren statt Hinweis"):
   * - Browser mit eigenem Installieren-Dialog (Chrome, Edge, Samsung
   *   Internet, Opera): Der Knopf erscheint erst, wenn der Browser meldet,
   *   dass die App installierbar und noch NICHT installiert ist - ein Tipp
   *   oeffnet sofort den Installieren-Dialog. Ist sie schon installiert,
   *   meldet der Browser nichts, und der Knopf bleibt weg.
   * - Andere Browser (Safari, Firefox) koennen das nicht melden: Dort bleibt
   *   es bei der kurzen Anleitung.
   * - Innerhalb von Nextcloud fuehrt der Knopf zur Fassung ohne Leiste
   *   (#install). Dort erscheint gleich das Fenster mit "Jetzt installieren"
   *   - einen Tipp braucht es, ohne erlaubt kein Browser die Installation.
   */
  const canPromptInstall = 'onbeforeinstallprompt' in window;
  const installNow = document.getElementById('install-now');
  const installNowRow = document.getElementById('install-now-row');
  const installStepsBox = document.getElementById('install-help-manual');
  const wantsInstall = location.hash === '#install';
  if (wantsInstall) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ }
  }

  async function runInstallPrompt() {
    if (!installPrompt) return false;
    const prompt = installPrompt;
    installPrompt = null;
    if (installHelp) installHelp.hidden = true;
    prompt.prompt();
    try {
      const choice = await prompt.userChoice;
      if (choice && choice.outcome === 'accepted') installBtn.hidden = true;
    } catch (e) {
      // Abgebrochen - nichts weiter zu tun
    }
    return true;
  }

  /** Fenster "Als App installieren": mit Direkt-Knopf oder mit Anleitung. */
  function openInstallPanel() {
    if (!installHelp) return;
    const direct = !!installPrompt;
    if (installNowRow) installNowRow.hidden = !direct;
    if (installStepsBox) installStepsBox.hidden = direct;
    if (!direct) {
      const list = document.getElementById('install-help-steps');
      list.innerHTML = installSteps().map((step) => '<li>' + step + '</li>').join('');
    }
    installHelp.hidden = false;
    installHelp.scrollIntoView({ block: 'nearest' });
  }

  /*
   * Eigene Android-App (ab 1.18.0 gefuehrt): Die Seite laedt die APK selbst
   * vom eigenen Server und zeigt den Fortschritt. Der Server legt den Link
   * und - bei Zugang - einen Einmal-Code hinein, die App ist nach dem ersten
   * Oeffnen angemeldet. Die Installation selbst darf keine Webseite
   * starten: "Jetzt installieren" gibt die fertige Datei an den Browser,
   * "Oeffnen" tippt man dort.
   */
  const androidBox = document.getElementById('android-app');
  const offersAndroidApp = !!androidBox && !!AudioArchive.androidAppUrl
    && /Android/i.test(navigator.userAgent || '') && !AudioArchive.isEmbedded() && !runsAsInstalledApp;
  let startAndroidApp = null;
  let androidAppAfterLogin = false;
  if (offersAndroidApp) {
    const el = (name) => document.getElementById('android-app-' + name);
    const page = location.origin + location.pathname;
    const missing = el('missing');
    const showMissing = () => {
      if (location.hash !== '#app-fehlt') return;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ }
      missing.hidden = false;
      document.getElementById('login-android-text').textContent
        = 'Die Android-App ist hier noch nicht installiert. Gib oben das Passwort ein und tippe auf „Anmelden und App installieren“.';
      openInstallPanel();
    };
    const openUrl = 'intent://open?url=' + encodeURIComponent(page)
      + '#Intent;scheme=audioarchive;package=de.audioarchive;S.browser_fallback_url='
      + encodeURIComponent(page + location.search + '#app-fehlt') + ';end';
    [el('open'), el('open-failed'), document.getElementById('login-android-open')].forEach((a) => {
      a.href = openUrl;
      a.addEventListener('click', () => { missing.hidden = true; });
    });
    el('direct').href = AudioArchive.androidAppUrl;
    if (!AudioArchive.publicToken) {
      el('done').textContent = 'Bestätige dort einmal den Zugriff auf dein Nextcloud-Konto.';
    }

    const show = (name) => {
      ['start', 'loading', 'ready', 'failed'].forEach((n) => { el(n).hidden = n !== name; });
      if (name !== 'ready') el('guide').hidden = true;
      installHelp.classList.add('is-app-install');
    };
    let file = null; // blob:-Adresse der geladenen APK
    let fileName = 'Audio-Archive.apk';
    let running = null;

    startAndroidApp = async () => {
      if (running) return;
      missing.hidden = true;
      show('loading');
      const status = el('status');
      const bar = el('progress');
      status.textContent = 'Wird vorbereitet …';
      bar.removeAttribute('value');
      const control = new AbortController();
      running = control;
      try {
        const res = await fetch(AudioArchive.api('app/apk')
          + (AudioArchive.publicToken ? '?s=' + encodeURIComponent(AudioArchive.publicToken) : ''),
        { credentials: 'same-origin', cache: 'no-store', signal: control.signal });
        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => null);
          throw new Error((data && data.error) || '');
        }
        const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        if (name) fileName = name[1];
        const total = Number(res.headers.get('Content-Length')) || 0;
        const mb = (n) => Math.round(n / 1048576);
        const parts = [];
        let got = 0;
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          got += value.length;
          if (total) {
            const percent = Math.min(100, Math.floor(got / total * 100));
            bar.value = percent;
            status.textContent = percent + ' % geladen (' + mb(got) + ' von ' + mb(total) + ' MB)';
          } else {
            status.textContent = mb(got) + ' MB geladen';
          }
        }
        if (total && got !== total) throw new Error('');
        if (file) URL.revokeObjectURL(file);
        file = URL.createObjectURL(new Blob(parts, { type: 'application/vnd.android.package-archive' }));
        show('ready');
      } catch (err) {
        if (control.signal.aborted) {
          show('start');
        } else {
          // Meldungen des Netzwerks sind englisch - nur eigene zeigen
          el('error').textContent = (!(err instanceof TypeError) && err.message)
            || 'Das Laden wurde unterbrochen. Bitte die Verbindung prüfen.';
          show('failed');
        }
      } finally {
        running = null;
      }
    };
    // Der Weg ueber den Browser bleibt, aber eingeklappt: ein Weg reicht den meisten
    installHelp.classList.add('is-app-install');
    el('other').addEventListener('click', () => { installHelp.classList.remove('is-app-install'); });
    el('load').addEventListener('click', () => { startAndroidApp(); });
    el('retry').addEventListener('click', () => { startAndroidApp(); });
    el('cancel').addEventListener('click', () => { if (running) running.abort(); });
    el('install').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = file;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      el('guide').hidden = false;
      el('install').textContent = 'Noch einmal versuchen';
      el('guide').scrollIntoView({ block: 'nearest' });
    });

    // Anmelde-Bildschirm: anmelden, danach laedt die App von selbst
    document.getElementById('login-android-load').addEventListener('click', () => {
      androidAppAfterLogin = true;
      loginForm.requestSubmit();
      if (!loginForm.checkValidity()) androidAppAfterLogin = false;
    });
    document.getElementById('login-android').hidden = false;
    androidBox.hidden = false;
    window.addEventListener('hashchange', showMissing);
    window.setTimeout(showMissing, 0);
  }

  if (installNow) {
    installNow.addEventListener('click', () => { runInstallPrompt(); });
  }

  if (installBtn) {
    if (AudioArchive.isEmbedded()) {
      installBtn.href = AudioArchive.standaloneUrl + '#install';
      installBtn.hidden = false;
    } else if (!runsAsInstalledApp) {
      // Ohne eigenen Installieren-Dialog: Knopf mit Anleitung (wie bisher auf
      // geteilten Links, ab 0.39.0 auch angemeldet ohne Nextcloud-Leiste)
      if ((!canPromptInstall || offersAndroidApp) && installHelp) installBtn.hidden = false;

      window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        installPrompt = event;
        installBtn.hidden = false;
        if (offersAndroidApp && !installHelp.hidden) openInstallPanel(); // jetzt mit Direkt-Knopf
        // Vom Knopf in Nextcloud hierher gekommen: gleich anbieten
        if (wantsInstall) openInstallPanel();
      });

      installBtn.addEventListener('click', async (event) => {
        event.preventDefault();
        // Android: erst waehlen lassen, App oder Browser-Installation
        if (!offersAndroidApp && await runInstallPrompt()) return;
        if (installHelp) {
          if (installHelp.hidden) openInstallPanel(); else installHelp.hidden = true;
        }
      });

      window.addEventListener('appinstalled', () => {
        installPrompt = null;
        installBtn.hidden = true;
        if (installHelp) installHelp.hidden = true;
      });

      // Aus Nextcloud hierher geschickt, aber kein Direkt-Dialog moeglich
      // (Safari/Firefox, oder der Browser meldet sich nicht): Anleitung zeigen
      if (wantsInstall) {
        window.setTimeout(() => {
          if (!installPrompt && installHelp && installHelp.hidden) openInstallPanel();
        }, canPromptInstall && !offersAndroidApp ? 4000 : 300);
      }
    }
  }

  // ------------------------------------------------------------------
  // Anleitung (ab 1.0.2)
  // ------------------------------------------------------------------
  /*
   * Adresse der Anleitung mit Ruecksprung hierher (?back=...): In der
   * installierten App gibt es keine Browserleiste und damit keinen
   * Zurueck-Knopf - die Anleitung zeigt deshalb selbst "Zurueck zur App".
   * Der Server laesst als Ruecksprung nur Adressen dieser App zu.
   */
  function manualLink(anchor) {
    if (!AudioArchive.manualUrl) return '';
    const here = location.pathname + location.search + location.hash;
    return AudioArchive.manualUrl + '?back=' + encodeURIComponent(here) + (anchor ? '#' + anchor : '');
  }

  (function setupManualLinks() {
    if (!AudioArchive.manualUrl) return;
    const links = [
      ['install-help-manual-link', 'install-help-manual-row', 'installieren'],
      ['us-manual', 'us-manual-row', ''],
    ];
    links.forEach(([linkId, rowId, anchor]) => {
      const link = document.getElementById(linkId);
      const row = document.getElementById(rowId);
      if (!link || !row) return;
      row.hidden = false;
      // Erst beim Klick bauen: Ordner und Ansicht aendern sich laufend
      link.addEventListener('click', (ev) => {
        ev.preventDefault();
        location.href = manualLink(anchor);
      });
    });
  })();

  // ------------------------------------------------------------------
  // Hilfe und Kontakt (ab 0.37.0, Vikunja #27; Anleitung ab 1.0.2)
  // ------------------------------------------------------------------
  /*
   * Kleiner Knopf (i) oben neben "App installieren". Immer: die Anleitung
   * (Seite und PDF). Je nach Verwaltung dazu: "Per E-Mail schreiben"
   * (oeffnet das Mailprogramm mit der eingetragenen Adresse) und/oder ein
   * Textfenster, dessen Nachricht die Hilfe-Gruppe als
   * Nextcloud-Benachrichtigung bekommt. Mitgeschickt wird, wo man gerade
   * ist (Seite, Ordner, Aufnahme, Geraet) - das hilft beim Helfen.
   */
  (function setupHelp() {
    const helpBtn = document.getElementById('help-btn');
    const panel = document.getElementById('help-panel');
    if (!helpBtn || !panel) return;
    const hasMail = /^[^\s@]+@[^\s@]+$/.test(AudioArchive.helpEmail || '');
    const hasMessage = AudioArchive.helpMessage === true;
    const hasContact = hasMail || hasMessage;
    const hasManual = AudioArchive.manualUrl !== '';
    if (!hasContact && !hasManual) return;

    const label = hasContact ? 'Hilfe und Kontakt' : 'Hilfe';
    helpBtn.title = label;
    helpBtn.setAttribute('aria-label', label);
    document.getElementById('help-title').textContent = label;
    document.getElementById('help-contact-hint').hidden = !hasContact;
    if (hasManual) {
      document.getElementById('help-manual-row').hidden = false;
      document.getElementById('help-manual-hint').hidden = false;
      document.getElementById('help-manual').addEventListener('click', (ev) => {
        ev.preventDefault();
        location.href = manualLink('');
      });
      // Fertige PDF-Datei, oder die Druckfassung, wenn sie nicht mehr zum Stand passt (ab 1.0.3)
      const pdfLink = document.getElementById('help-manual-pdf');
      pdfLink.href = AudioArchive.manualPdfUrl || (AudioArchive.manualUrl + '/pdf');
      if (!AudioArchive.manualPdfFile) pdfLink.removeAttribute('download');
    }

    const NAME_KEY = 'audioarchive_comment_name'; // derselbe Name wie bei Kommentaren
    const form = document.getElementById('help-form');
    const nameField = document.getElementById('help-name-field');
    const nameInput = document.getElementById('help-name');
    const emailInput = document.getElementById('help-email');
    const textInput = document.getElementById('help-text');
    const errorBox = document.getElementById('help-error');
    const statusBox = document.getElementById('help-status');
    const sendBtn = document.getElementById('help-send');
    const mail = document.getElementById('help-mail');
    const loggedIn = !AudioArchive.isPublic() && !AudioArchive.apiToken;

    function where() {
      const parts = [];
      const title = (document.getElementById('topbar-title') || {}).textContent || '';
      if (title.trim()) parts.push('Seite „' + title.trim() + '“' + (AudioArchive.isPublic() ? ' (Link)' : ''));
      const crumb = (document.getElementById('breadcrumb') || {}).textContent || '';
      if (crumb.trim()) parts.push('Ordner: ' + crumb.replace(/\s+/g, ' ').trim());
      const track = (document.getElementById('player-track-title') || {}).textContent || '';
      if (track.trim() && track.trim() !== '–') parts.push('Aufnahme: ' + track.trim());
      const ua = navigator.userAgent || '';
      const device = /iPhone|iPad|iPod/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android'
        : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
      const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
        : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /OPR\//.test(ua) ? 'Opera'
        : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
      const app = window.matchMedia('(display-mode: standalone)').matches ? ', als App' : '';
      parts.push(device + ', ' + browser + app + (AudioArchive.appVersion ? ', Audio Archive ' + AudioArchive.appVersion : ''));
      return parts.join(' · ');
    }

    function open() {
      document.getElementById('help-mail-row').hidden = !hasMail;
      form.hidden = !hasMessage;
      document.getElementById('help-form-title').textContent = hasMail
        ? 'Oder direkt hier eine Nachricht schreiben:' : 'Nachricht an uns:';
      if (hasMail) {
        const body = '\n\n\n---\n' + where();
        mail.href = 'mailto:' + AudioArchive.helpEmail
          + '?subject=' + encodeURIComponent('Audio Archive – Hilfe')
          + '&body=' + encodeURIComponent(body);
      }
      nameField.hidden = loggedIn;
      if (!loggedIn && !nameInput.value) {
        try { nameInput.value = localStorage.getItem(NAME_KEY) || ''; } catch (e) { /* privat */ }
      }
      errorBox.hidden = true;
      statusBox.hidden = true;
      panel.hidden = false;
      panel.scrollIntoView({ block: 'nearest' });
    }

    helpBtn.hidden = false;
    helpBtn.addEventListener('click', () => {
      if (panel.hidden) open(); else panel.hidden = true;
    });
    document.getElementById('help-close').addEventListener('click', () => { panel.hidden = true; });
    const fromInstall = document.getElementById('install-help-contact');
    if (fromInstall && hasContact) {
      fromInstall.closest('.install-help-contact').hidden = false;
      fromInstall.addEventListener('click', () => {
        const ih = document.getElementById('install-help');
        if (ih) ih.hidden = true;
        open();
      });
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorBox.hidden = true;
      const text = textInput.value.trim();
      if (text === '') {
        errorBox.textContent = 'Bitte eine Nachricht schreiben.';
        errorBox.hidden = false;
        textInput.focus();
        return;
      }
      if (!loggedIn) {
        try { localStorage.setItem(NAME_KEY, nameInput.value.trim()); } catch (e) { /* privat */ }
      }
      sendBtn.disabled = true;
      statusBox.className = 'help-status is-busy';
      statusBox.textContent = 'Bitte warten! – Die Nachricht wird gesendet …';
      statusBox.hidden = false;
      const headers = { 'X-AudioArchive': '1', 'Content-Type': 'application/json' };
      if (AudioArchive.requestToken) headers.requesttoken = AudioArchive.requestToken;
      try {
        const res = await fetch(AudioArchive.api('help') + '?' + AudioArchive.sourceQuery(''), {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            name: nameInput.value.trim(),
            email: emailInput.value.trim(),
            message: text,
            where: where(),
          }),
        });
        let data = {};
        try { data = await res.json(); } catch (e) { /* leer */ }
        if (!res.ok) throw new Error(data.error || ('Fehler ' + res.status));
        statusBox.className = 'help-status is-done';
        statusBox.textContent = '✓ Nachricht erfolgreich übermittelt! Wir melden uns.';
        textInput.value = '';
      } catch (err) {
        statusBox.hidden = true;
        errorBox.textContent = (err && err.message) || 'Senden fehlgeschlagen.';
        errorBox.hidden = false;
      } finally {
        sendBtn.disabled = false;
      }
    });
  })();

  // ------------------------------------------------------------------
  // Service Worker registrieren (PWA-Installierbarkeit + App-Shell-Cache)
  // ------------------------------------------------------------------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      // Adresse und Geltungsbereich kommen vom Server: Der Worker wird ueber
      // eine Route ausgeliefert, damit er den ganzen App-Pfad abdecken darf.
      navigator.serviceWorker.register(AudioArchive.serviceWorker, { scope: AudioArchive.scope }).catch((err) => {
        console.warn('Service Worker Registrierung fehlgeschlagen:', err);
      });
      warmManual();
    });
  }

  /*
   * Anleitung fuer offline vorausladen (ab 1.0.2): einmal je App-Version,
   * und nur, wenn der Service Worker die Seite schon steuert - nur dann
   * laeuft der Abruf durch ihn und landet im Speicher (siehe
   * service-worker.js, "Anleitung").
   */
  function warmManual() {
    if (!AudioArchive.manualUrl || !navigator.serviceWorker.controller || !navigator.onLine) return;
    const KEY = 'audioarchive_manual_cached';
    const want = AudioArchive.appVersion || '1';
    try {
      if (localStorage.getItem(KEY) === want) return;
    } catch (e) { /* ohne Speicher: jedes Mal, schadet nicht */ }
    setTimeout(() => {
      fetch(AudioArchive.manualUrl, { credentials: 'same-origin' })
        .then((res) => {
          if (res.ok) {
            try { localStorage.setItem(KEY, want); } catch (e) { /* egal */ }
          }
        })
        .catch(() => { /* naechstes Mal */ });
    }, 4000);
  }

  // ------------------------------------------------------------------
  // Öffentliche Anzeige-Einstellungen (Titel/Untertitel/Hintergrund) -
  // werden schon VOR dem Login geladen, da sie auch auf dem Login-Screen
  // sichtbar sein sollen.
  // ------------------------------------------------------------------
  /**
   * Titel, Untertitel und Farben stehen bereits im Dokument - der Server hat
   * sie beim Ausliefern der Seite hineingeschrieben. Anders als in der
   * eigenstaendigen Fassung ist dafuer kein eigener Abruf noetig, und die
   * Seite steht sofort richtig da, ohne kurzes Umspringen.
   */
  /**
   * Text ueber den Aufnahmen (ab 0.31.0, Vikunja #39). Den Text setzt der
   * Administrator, der Nutzer fuer seine eigene Ansicht oder die Freigabe
   * fuer ihren Link (siehe PlayerPage). Keine Ueberschrift - der Text steht
   * fuer sich. Das fruehere "BETA"-Schild ist seit 0.37.0 ganz entfernt.
   *
   * Seit 0.37.0 (Vikunja #49) ist der Text formatiert (Schrift, Groesse,
   * Farbe ...). Er kommt bereits bereinigt vom Server (RichText.php: feste
   * Auswahl an Elementen, keine Skripte/Ereignisse/fremden Bilder) und wird
   * deshalb per innerHTML eingesetzt.
   *
   * Der Link der Verwaltung wird bewusst NUR mit seiner Beschriftung
   * angezeigt, nicht mit der vollen Adresse - lange Adressen sprengen auf
   * dem Telefon die Zeile.
   */
  /*
   * Ab 1.0.5: Der Text gehoert zum Bereich - ueber "Meine Dateien" steht der
   * eigene Text des Nutzers (oder keiner), sonst der der Verwaltung bzw. des
   * Links. Er laesst sich einklappen, sofern die Verwaltung das
   * erlaubt; gemerkt wird das je Text auf dem Geraet, ein geaenderter Text
   * erscheint wieder offen. Bis 1.18.0 verschwand er mit ✕ ganz und liess
   * sich nicht zurueckholen; seit 1.19.0 bleibt ein kleiner Knopf "Text
   * anzeigen" - auch bei Texten, die frueher mit ✕ geschlossen wurden.
   */
  const NOTICE_CLOSED_KEY = 'audioarchive_notice_closed';
  let noticeArea = 'main';

  function noticeKey(html, url) {
    let h = 0;
    const s = html + '|' + url;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return String(h >>> 0);
  }

  function closedNotices() {
    try {
      const list = JSON.parse(localStorage.getItem(NOTICE_CLOSED_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function setNoticeArea(area) {
    if (area === noticeArea) return;
    noticeArea = area;
    applyNotice();
  }

  function applyNotice() {
    const notice = document.getElementById('beta-notice');
    if (!notice) return;

    const home = noticeArea === 'home';
    // Mit mir geteilter Ordner mit eigenem Text (ab 1.3.0)
    const share = noticeArea.startsWith('in:') ? Incoming.get(noticeArea) : null;
    const shareText = share && share.notice ? String(share.notice).trim() : '';
    const html = shareText || (home ? AudioArchive.homeNotice : AudioArchive.noticeText).trim();
    const url = (home || shareText) ? '' : AudioArchive.noticeLinkUrl.trim();
    const label = AudioArchive.noticeLinkLabel.trim() || 'Mehr erfahren';
    const closable = share && typeof share.noticeClosable === 'boolean'
      ? share.noticeClosable : AudioArchive.noticeClosable;

    notice.textContent = '';
    notice.hidden = true;
    notice.classList.remove('is-closable', 'is-folded');
    if (html === '' && url === '') return;

    const key = noticeKey(html, url);
    // Zwei Ebenen, damit die Hoehe weich auf 0 laufen kann (style.css)
    const fold = document.createElement('div');
    fold.className = 'notice-fold';
    fold.id = 'notice-fold';
    const inner = document.createElement('div');
    inner.className = 'notice-fold-inner';
    fold.appendChild(inner);
    notice.appendChild(fold);

    if (html !== '') {
      const body = document.createElement('div');
      body.className = 'notice-body';
      body.innerHTML = html;
      inner.appendChild(body);
    }

    if (url !== '' && /^https?:/i.test(url)) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = url;
      link.target = '_blank';
      link.rel = 'noreferrer noopener';
      link.className = 'notice-link';
      inner.appendChild(link);
    }

    if (closable) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'notice-toggle';
      toggle.setAttribute('aria-controls', 'notice-fold');
      toggle.innerHTML = '<span class="notice-toggle-label" aria-hidden="true">Text anzeigen</span>'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"'
        + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 15 12 9 18 15"/></svg>';
      const show = (folded) => {
        notice.classList.toggle('is-folded', folded);
        toggle.setAttribute('aria-expanded', folded ? 'false' : 'true');
        toggle.setAttribute('aria-label', folded ? 'Text anzeigen' : 'Text einklappen');
        toggle.title = folded ? 'Text anzeigen' : 'Text einklappen';
      };
      show(closedNotices().includes(key));
      toggle.addEventListener('click', () => {
        const folded = !notice.classList.contains('is-folded');
        const list = closedNotices().filter((k) => k !== key);
        if (folded) list.push(key);
        try {
          localStorage.setItem(NOTICE_CLOSED_KEY, JSON.stringify(list.slice(-50)));
        } catch (e) { /* nur fuer diesen Aufruf */ }
        show(folded);
      });
      notice.classList.add('is-closable');
      notice.appendChild(toggle);
    }

    notice.hidden = false;
  }

  /** Titel und Zusatzzeile in der Kopfzeile setzen. */
  function renderTitles(title, subtitle, fixed) {
    document.title = title;
    topbarTitle.textContent = title;
    topbarSubtitle.textContent = subtitle;
    topbarSubtitle.hidden = subtitle === '';
    renderSubtitleLine(subtitle, fixed === true);
  }

  /*
   * Schmale Bildschirme (ab 1.13.0): Neben den Knoepfen bliebe der Zusatzzeile
   * nur eine schmale Spalte. Sie steht dort deshalb als eigene Zeile ueber die
   * volle Breite - am Anfang der Liste (scrollt weg) oder, wenn die Freigabe
   * es so einstellt, in der Kopfzeile (bleibt stehen). Welche der beiden
   * Fassungen sichtbar ist, entscheidet style.css.
   */
  function renderSubtitleLine(subtitle, fixed) {
    // Stellenangabe am Ende, z. B. "(Jakobus 1,22)", nicht umbrechen
    const ref = /^(.*\S)\s+(\([^()]{1,30}\))$/s.exec(subtitle.trim());
    // Eigenes Element: Beim Scrollen blendet nur der Text aus (style.css)
    const text = document.createElement('span');
    text.className = 'topbar-line-text';
    text.textContent = ref ? ref[1] + ' ' : subtitle;
    topbarLine.replaceChildren(text);
    if (ref) {
      const keep = document.createElement('span');
      keep.className = 'topbar-line-ref';
      keep.textContent = ref[2];
      text.appendChild(keep);
    }
    topbarLine.hidden = subtitle === '';
    const parent = mainScreen.querySelector(fixed ? '.topbar' : '.library-scroll');
    if (fixed && topbarLine.parentElement !== parent) parent.appendChild(topbarLine);
    if (!fixed && topbarLine.parentElement !== parent) parent.prepend(topbarLine);
    mainScreen.classList.toggle('aa-line-scrolls', subtitle !== '' && !fixed);
  }

  // Zusatzzeile beim Scrollen weich ausblenden (ab 1.19.0): --aa-line-y ist der
  // Weg in px, --aa-line-rest der noch sichtbare Rest, --aa-line-p der Anteil 0..1. Trennlinie der Kopfzeile erst
  // zeigen, wenn die Zeile weg ist. Je nach Ordnerbaum scrollt #main-screen oder .library-scroll.
  function updateSubtitleLine(scrollTop) {
    const height = topbarLine.offsetHeight;
    const y = Math.min(Math.max(scrollTop, 0), height);
    mainScreen.style.setProperty('--aa-line-y', y + 'px');
    mainScreen.style.setProperty('--aa-line-rest', (height - y) + 'px');
    mainScreen.style.setProperty('--aa-line-p', height ? (y / height).toFixed(3) : '0');
    mainScreen.classList.toggle('aa-line-away', y >= height);
  }

  mainScreen.addEventListener('scroll', (e) => {
    if (e.target !== mainScreen && !e.target.classList.contains('library-scroll')) return;
    updateSubtitleLine(e.target.scrollTop);
  }, { capture: true, passive: true });

  // Hoehe aendert sich mit Text, Schriftgroesse und Drehen des Geraets
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      const list = mainScreen.querySelector('.library-scroll');
      updateSubtitleLine(Math.max(mainScreen.scrollTop, list ? list.scrollTop : 0));
    }).observe(topbarLine);
  }

  function applySettingsFromDocument() {
    if (AudioArchive.style) {
      applyStyle(AudioArchive.style);
    } else {
      applyTheme(AudioArchive.themeAccent, AudioArchive.themeBar, AudioArchive.themeBase);
    }

    const title = AudioArchive.headerTitle || 'Audio Archive';
    const subtitle = AudioArchive.headerSubtitle || '';

    renderTitles(title, subtitle, AudioArchive.subtitleFixed);
    loginTitle.textContent = title;

    const loginSubtitle = document.getElementById('login-subtitle');
    if (loginSubtitle) {
      loginSubtitle.textContent = subtitle;
      loginSubtitle.hidden = subtitle === '';
    }

    /*
     * Der Abmelde-Knopf beendet nur die Sitzung der oeffentlichen Seite.
     * Fuer angemeldete Nextcloud-Nutzer ergibt er keinen Sinn - die melden
     * sich ueber Nextcloud selbst ab.
     */
    // Ebenso bei einem Link ohne Passwort: Dort gibt es nichts abzumelden.
    if (!AudioArchive.isPublic() || AudioArchive.openAccess) {
      logoutBtn.hidden = true;
    }

    applyNotice();
  }

  // ------------------------------------------------------------------
  // Design/Farben aus den Einstellungen anwenden.
  // Gesetzt werden nur CSS-Variablen - das gesamte Stylesheet arbeitet
  // ausschliesslich mit diesen Variablen, deshalb faerbt sich die komplette
  // Oberflaeche (Leisten, Knoepfe, Akzente) automatisch mit um.
  // ------------------------------------------------------------------
  function hexToRgb(hex) {
    if (typeof hex !== 'string') return null;
    let h = hex.trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }

  /** Mischt eine Farbe Richtung Schwarz (amount 0..1) - fuer Hover-/Tiefton. */
  function darken({ r, g, b }, amount) {
    const f = (v) => Math.max(0, Math.round(v * (1 - amount)));
    return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
  }

  /** Mischt eine Farbe Richtung Weiss (amount 0..1) - fuer helle Verlaufsstufen. */
  function lighten({ r, g, b }, amount) {
    const f = (v) => Math.round(v + (255 - v) * amount);
    return { r: f(r), g: f(g), b: f(b) };
  }

  /**
   * Baut den Verlaufs-Hintergrund aus einem einzigen Grundton auf, damit
   * sich die gesamte Oberflaeche (z.B. auf Blau oder Gruen) umstellen laesst,
   * ohne dass fuer jede Farbe ein eigener Verlauf hinterlegt werden muss.
   */
  function buildBackgroundGradient(base) {
    const rgb = (c, a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
    const light = lighten(base, 0.45);
    const mid = base;
    const dark = { r: base.r * 0.45, g: base.g * 0.45, b: base.b * 0.45 };
    const deep = { r: base.r * 0.16, g: base.g * 0.16, b: base.b * 0.16 };
    const rnd = (c) => ({ r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) });

    return [
      `radial-gradient(circle at 12% 18%, ${rgb(light, 0.65)}, transparent 42%)`,
      `radial-gradient(circle at 88% 12%, ${rgb(mid, 0.55)}, transparent 46%)`,
      `radial-gradient(circle at 82% 82%, ${rgb(rnd(dark), 0.55)}, transparent 48%)`,
      `radial-gradient(circle at 15% 85%, ${rgb(rnd(deep), 0.6)}, transparent 46%)`,
      `linear-gradient(160deg, rgb(${light.r}, ${light.g}, ${light.b}) 0%, `
        + `rgb(${mid.r}, ${mid.g}, ${mid.b}) 40%, `
        + `rgb(${Math.round(dark.r)}, ${Math.round(dark.g)}, ${Math.round(dark.b)}) 75%, `
        + `rgb(${Math.round(deep.r)}, ${Math.round(deep.g)}, ${Math.round(deep.b)}) 100%)`,
    ].join(', ');
  }

  function applyTheme(accentHex, barHex, baseHex) {
    // Bei Nextcloud-Gestaltung bleiben Farben und Hintergrund ganz bei
    // Nextclouds Variablen - eigene Werte wuerden sie hier ueberschreiben.
    if (AudioArchive.isNextcloudDesign()) return;

    const root = document.documentElement.style;

    const accent = hexToRgb(accentHex);
    if (accent) {
      const { r, g, b } = accent;
      root.setProperty('--color-accent', `rgb(${r}, ${g}, ${b})`);
      root.setProperty('--color-accent-deep', darken(accent, 0.3));
      root.setProperty('--color-accent-rgb', `${r}, ${g}, ${b}`);
      // Akzent als Schrift auf den hellen Listen: auf Kontrast gerechnet
      // (0.17.1), sonst sind helle Akzente wie Rosé oder Sonne kaum lesbar
      root.setProperty('--aa-accent-on-surface', AAStyle.readableOn(accentHex, '#fffaf2'));
    }

    const bar = hexToRgb(barHex);
    if (bar) {
      const { r, g, b } = bar;
      root.setProperty('--glass-dark-bg', `rgba(${r}, ${g}, ${b}, 0.55)`);
      root.setProperty('--glass-dark-bg-strong', `rgba(${r}, ${g}, ${b}, 0.72)`);

      // Auch die Statusleisten-Farbe der installierten App mitfaerben
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', barHex);
    }

    // Grundton der Flaeche: Nur anwenden, wenn KEIN eigenes Hintergrundbild
    // gesetzt ist - sonst wuerde der Verlauf das Foto ueberdecken.
    const base = hexToRgb(baseHex);
    themeGradient = base ? buildBackgroundGradient(base) : '';
    applyBackgroundLayer();
  }

  // ------------------------------------------------------------------
  // Frei eingestellte Gestaltung anwenden (ab 0.17): "Vom Administrator
  // bereitgestellt" und "Benutzerdefiniert". Die Werte rechnet
  // style-tokens.js in CSS-Variablen um:
  //   - auf <html> die Variablen aus :root (Farben, Glas, Rundung, Schrift)
  //   - beim flachen Grundstil zusaetzlich auf #audioarchive Nextclouds
  //     Variablen, auf denen der flache Aufbau steht. Eingebettet NUR dort,
  //     sonst wuerde sich Nextclouds eigene Kopfleiste mit umfaerben.
  // ------------------------------------------------------------------
  const appRoot = document.getElementById('audioarchive');

  function clearStyleVars() {
    const doc = document.documentElement.style;
    AAStyle.ALL_DOC_KEYS.forEach((k) => doc.removeProperty(k));
    AAStyle.ALL_ROOT_KEYS.forEach((k) => {
      appRoot.style.removeProperty(k);
      if (!AudioArchive.isEmbedded()) doc.removeProperty(k);
    });
    imageOverlay = DEFAULT_IMAGE_OVERLAY;
  }

  function applyStyle(style) {
    clearStyleVars();
    const vars = AAStyle.appVars(style);
    const doc = document.documentElement.style;
    Object.entries(vars.doc).forEach(([k, v]) => doc.setProperty(k, v));
    Object.entries(vars.root).forEach(([k, v]) => {
      appRoot.style.setProperty(k, v);
      if (!AudioArchive.isEmbedded()) doc.setProperty(k, v);
    });

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', vars.computed.themeColor);

    // Flach: Hintergrund macht der Nextcloud-Aufbau (siehe Look)
    if (vars.computed.flat) return;
    const c = vars.computed;
    themeGradient = c.bgImage === 'none'
      ? `linear-gradient(${c.bgColor}, ${c.bgColor})`
      : c.bgImage;
    imageOverlay = c.imageOverlay;
    applyBackgroundLayer();
  }

  // Merkt sich den aktuellen Stand, damit Verlauf und Hintergrundbild
  // unabhaengig voneinander gesetzt werden koennen.
  const DEFAULT_IMAGE_OVERLAY = 'rgba(20,14,9,0.55)';
  let imageOverlay = DEFAULT_IMAGE_OVERLAY;
  let themeGradient = '';
  // Vom Administrator gesetztes Hintergrundbild; leer bedeutet: Verlauf
  // aus dem Grundton.
  let backgroundImageUrl = AudioArchive.backgroundUrl || '';

  function applyBackgroundLayer() {
    const layer = document.getElementById('bg-layer');
    if (!layer) return;

    if (backgroundImageUrl) {
      layer.style.backgroundImage =
        `linear-gradient(${imageOverlay}, ${imageOverlay}), url("${backgroundImageUrl}")`;
      document.body.classList.add('has-bg-image');
    } else {
      layer.style.backgroundImage = themeGradient;
      document.body.classList.remove('has-bg-image');
    }
  }

  // ------------------------------------------------------------------
  // Aussehen wechseln (ab 0.13)
  //
  // Ein mit dem Nutzer geteilter Ordner kann sein eigenes Aussehen
  // mitbringen: Gestaltung, Farben, Hintergrundbild, Titel. Der Empfaenger
  // entscheidet je Freigabe, ob er es sehen will. Gewechselt wird ohne
  // Neuladen der Seite - der Ordnerbaum und die laufende Wiedergabe bleiben
  // so erhalten. Beim Verlassen des Ordners gilt wieder die eigene Ansicht.
  // ------------------------------------------------------------------
  const Look = (() => {
    const rootEl = document.getElementById('audioarchive');
    const base = {
      design: AudioArchive.design,
      style: AudioArchive.style,
      title: AudioArchive.headerTitle || 'Audio Archive',
      subtitle: AudioArchive.headerSubtitle || '',
      subtitleFixed: AudioArchive.subtitleFixed,
      themeAccent: AudioArchive.themeAccent,
      themeBar: AudioArchive.themeBar,
      themeBase: AudioArchive.themeBase,
      backgroundUrl: AudioArchive.backgroundUrl || '',
      // Bild fuer Aufnahmen ohne Cover (ab 0.20; waehlen koennen es nur
      // Freigaben - die eigene Ansicht bekommt hier immer die Vorgabe)
      coverIcon: AudioArchive.coverIcon,
      coverUrl: AudioArchive.coverUrl,
    };
    let activeKey = 'base';
    let stylesheetsLoaded = AudioArchive.design === 'nextcloud' || AudioArchive.isEmbedded();

    /*
     * Nextclouds Variablen: Innerhalb von Nextcloud sind sie immer da. Auf
     * der Seite ohne Leiste werden sie nur bei Nextcloud-Gestaltung
     * eingebunden und muessen fuer einen geteilten Ordner mit dieser
     * Gestaltung nachgeladen werden.
     */
    function ensureNextcloudStylesheets() {
      if (stylesheetsLoaded) return;
      stylesheetsLoaded = true;
      const first = document.head.querySelector('link[rel="stylesheet"]');
      AudioArchive.themeStylesheets.forEach((sheet) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.media = sheet.media || 'all';
        link.href = sheet.href;
        document.head.insertBefore(link, first);
      });
    }

    let activeLook = base;

    function apply(look, key) {
      if (key === activeKey) return;
      activeKey = key;
      activeLook = look;

      // Frei eingestellte Werte ('admin'/'defined', ab 0.17)
      const style = look.style && look.design !== 'nextcloud' && look.design !== 'custom'
        ? AAStyle.normalize(look.style) : null;
      // Flacher Aufbau: "Klassisch" oder Grundstil flach
      const nc = look.design === 'nextcloud' || (style !== null && style.base === 'classic');
      AudioArchive.setDesign(nc ? 'nextcloud' : 'custom');
      // Nextclouds Variablen braucht nur "Klassisch" - beim flachen
      // Grundstil belegt applyStyle() sie selbst
      if (look.design === 'nextcloud') ensureNextcloudStylesheets();
      rootEl.classList.toggle('aa-design-nextcloud', nc);

      // Bild fuer die Nextcloud-Gestaltung (CSS-Variable, siehe style.css)
      const url = look.backgroundUrl || '';
      rootEl.classList.toggle('aa-has-image', url !== '');
      if (url) {
        rootEl.style.setProperty('--aa-image', `url("${url.replace(/["\\\n]/g, '')}")`);
      } else {
        rootEl.style.removeProperty('--aa-image');
      }

      if (nc) {
        // Die eigene Gestaltung malt auf #bg-layer - das muss weg, sonst
        // verdeckt es Nextclouds ruhige Flaeche
        const layer = document.getElementById('bg-layer');
        if (layer) layer.style.backgroundImage = '';
        document.body.classList.remove('has-bg-image');
      } else {
        backgroundImageUrl = url;
      }
      if (style) {
        applyStyle(style);
      } else {
        clearStyleVars();
        if (!nc) applyTheme(look.themeAccent, look.themeBar, look.themeBase);
      }

      renderTitles(look.title || base.title, look.subtitle || '', look.subtitleFixed);
      let iconColor = look.themeBar || base.themeBar;
      if (look.design === 'nextcloud') iconColor = AudioArchive.ncPrimary();
      else if (style) iconColor = AAStyle.compute(style).themeColor;
      // Ersatzbild vor der Farbe setzen - refreshIcon() zeigt dann beides
      const coverChanged = AudioArchive.setCover(look.coverIcon, look.coverUrl);
      if (!updateAppIcon(iconColor) && coverChanged) Player.refreshIcon();
    }

    // Vorschau beim Einstellen (Zahnrad): danach zurueck zum vorigen Stand
    let beforePreview = null;
    let previewCount = 0;

    /** App-Symbol (Browser-Tab, Player, Benachrichtigung) umfaerben, ab 0.16 */
    function updateAppIcon(color) {
      if (!AudioArchive.setIconColor(color)) return false;
      const favicon = document.querySelector('link[rel="icon"]');
      if (favicon && !AudioArchive.isEmbedded()) favicon.href = AudioArchive.iconUrl('any-192');
      Player.refreshIcon();
      return true;
    }

    return {
      /** Eigene Ansicht wiederherstellen. */
      reset() {
        apply(base, 'base');
      },
      /** Aussehen eines geteilten Ordners anwenden. */
      show(look, key) {
        apply({ ...base, ...look }, key);
      },
      /** Die eigene Ansicht, wie sie gerade gilt (Ausgang fuer Vorschauen). */
      base() {
        return { ...base };
      },
      /** Voruebergehend ein Aussehen zeigen (ab 0.17, beim Einstellen). */
      preview(look) {
        if (beforePreview === null) beforePreview = { look: activeLook, key: activeKey };
        apply({ ...base, ...look }, 'preview-' + (++previewCount));
      },
      /** Vorschau beenden und den Stand davor wiederherstellen. */
      endPreview() {
        if (beforePreview === null) return;
        const { look, key } = beforePreview;
        beforePreview = null;
        activeKey = null;
        apply(look, key);
      },
    };
  })();

  // ------------------------------------------------------------------
  // Bildschirm-Wechsel
  // ------------------------------------------------------------------
  function showLogin() {
    loginScreen.hidden = false;
    mainScreen.hidden = true;
  }

  function showMain() {
    loginScreen.hidden = true;
    mainScreen.hidden = false;
    // Explorer immer sauber im Hauptordner öffnen: angemeldet zuerst der
    // gemeinsame Ordner, sofern eingerichtet, sonst die eigenen Dateien
    view = { source: startSource(), path: '' };
    // Nach dem Neuladen (Browser oder Wischen nach unten) im selben Ordner
    // bleiben (ab 1.6.0): der Verlaufseintrag ueberlebt das Neuladen, ein
    // Neustart der installierten App beginnt dagegen oben.
    const saved = history.state && history.state.view;
    const hasJump = /^#(source|open|share)=/.test(location.hash);
    let restored = false;
    if (!hasJump && saved && typeof saved.source === 'string' && saved.source !== ''
      && typeof saved.path === 'string') {
      view = { source: saved.source, path: saved.path };
      restored = true;
    }
    // Sprung aus der Verwaltung: #source=src:<id> (ab 0.32.0)
    const sourceJump = /^#source=(src:\d{1,9})$/.exec(location.hash);
    if (sourceJump && AudioArchive.extraSources.some((s) => s.id === sourceJump[1])) {
      view.source = sourceJump[1];
      history.replaceState(null, '', location.pathname + location.search);
    }
    // Sprung zu einer Aufnahme aus der Kommentar-Uebersicht (ab 0.36.0,
    // Vikunja #5): #open=<quelle>|<pfad> - oeffnet ihren Ordner und hebt sie hervor
    let openTarget = null;
    const openJump = /^#open=([^|]+)\|(.+)$/.exec(location.hash);
    if (openJump && AudioArchive.loggedIn && !AudioArchive.isPublic()) {
      let src = '';
      let target = '';
      try {
        src = decodeURIComponent(openJump[1]);
        target = decodeURIComponent(openJump[2]).replace(/^\/+/, '');
      } catch (e) { /* kaputte Adresse: ignorieren */ }
      // Fruehere Quellen der Verwaltung sind ab 1.3.0 Freigaben
      const moved = (AudioArchive.sourceMoveTargets || {})[src];
      if (moved) {
        src = moved.to;
        target = AudioArchive.joinPath(moved.base, target);
      }
      if (target !== '' && (src === 'shared' || src === 'home' || AudioArchive.isIncoming(src)
        || AudioArchive.extraSources.some((s) => s.id === src))) {
        view.source = src;
        openTarget = target;
      }
      history.replaceState(null, '', location.pathname + location.search);
    }
    // Ohne Verbindung mit einer Quelle beginnen, fuer die etwas gespeichert ist
    if (offlineMode) {
      const available = offlineSources();
      if (!available.has(view.source) && available.size > 0) {
        restored = false;
        view.source = available.has('shared') ? 'shared'
          : (available.has('home') ? 'home' : Array.from(available)[0]);
      }
    }
    // Basis-Historie-Eintrag setzen (ersetzt den aktuellen Eintrag, statt
    // einen neuen zu erzeugen) - Ausgangspunkt für die Zurück-Geste/-Taste.
    const startFolder = openTarget && !offlineMode
      ? openTarget.slice(0, Math.max(0, openTarget.lastIndexOf('/')))
      : (restored ? view.path : '');
    view.path = startFolder;
    history.replaceState({ view }, '');
    const startSourceId = view.source;
    loadLibrary(startFolder, view.source).then((ok) => {
      if (openTarget && !offlineMode) highlightRow(view.source + '|' + openTarget);
      // Gemerkter Ordner nicht mehr da (geloescht, Freigabe beendet): oben beginnen
      if (restored && ok === false && view.source === startSourceId) {
        view = { source: startSource(), path: '' };
        history.replaceState({ view }, '');
        loadLibrary('', view.source);
      }
    });
    Tree.init();
    Shares.init();
    if (resumeApi) resumeApi.show();
    // Sprung aus den persoenlichen Einstellungen: #share=<id> (ab 0.26.0)
    const jump = /^#share=(\d{1,18})$/.exec(location.hash);
    if (jump && AudioArchive.loggedIn && !AudioArchive.isPublic() && !offlineMode) {
      history.replaceState({ view }, '', location.pathname + location.search);
      Shares.openById(Number(jump[1]));
    }
  }

  /** Zeile einer Aufnahme hervorheben und in die Mitte holen (ab 0.36.0). */
  function highlightRow(key) {
    const row = Array.from(listContainer.querySelectorAll('.explorer-row[data-key]'))
      .find((r) => r.dataset.key === key);
    if (!row) return;
    row.classList.add('aa-jump-target');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => row.classList.remove('aa-jump-target'), 6000);
  }

  // ------------------------------------------------------------------
  // Explorer-Navigation über die History-API führen, damit die
  // Zurück-Geste (z. B. Android-Swipe) in der Ordnerstruktur eine Ebene
  // zurückgeht, statt direkt die App zu schließen. Jede Navigation
  // "tiefer" oder "zur Seite" (Breadcrumb) erzeugt einen History-Eintrag;
  // der Zurück-Button/die Geste löst dann popstate aus (siehe unten),
  // statt die App zu verlassen. Nur ganz oben auf der Monatsebene
  // schließt Zurück die App wie gewohnt.
  // ------------------------------------------------------------------
  function navigate(newPath, source = view.source) {
    // Offenes Teilen-Formular mit Aenderungen: erst nachfragen (ab 1.5.0)
    const guard = shareGuard ? shareGuard(source, newPath) : null;
    if (guard) return guard.then((ok) => (ok ? goTo(newPath, source) : undefined));
    return goTo(newPath, source);
  }

  function goTo(newPath, source) {
    if (searchApi && searchApi.active()) searchApi.clear();
    if (favApi && favApi.active()) favApi.close(false);
    Shares.closeOverview();
    view = { source, path: newPath };
    history.pushState({ view }, '');
    return loadLibrary(newPath, source);
  }

  /*
   * Teilen-Formular (ab 1.5.0): shareGuard(source, path) liefert null, wenn
   * der Wechsel ohne Rueckfrage geht, sonst ein Promise<boolean>.
   * namePreview: noch nicht gespeicherte Namensregeln fuer die Ansicht.
   */
  let shareGuard = null;
  let namePreview = null;

  function startSource() {
    if (AudioArchive.isPublic() || !AudioArchive.loggedIn) return 'shared';
    if (AudioArchive.hasShared) return 'shared';
    // Frueherer gemeinsamer Ordner, ab 1.3.0 eine Freigabe an alle
    return AudioArchive.sourceMoves.shared || 'home';
  }

  /*
   * Lesbare Ordnernamen (ab 0.19.0) - NUR fuer die Anzeige, die Ordner und
   * Pfade bleiben unveraendert. Vom Nutzer gewuenscht, damit auch aeltere
   * Hoerer die Ordner leicht verstehen:
   *   - Unterstriche werden Leerzeichen:  "09_September"   -> "09 September"
   *   - Jahr und Monat allein:            "2026_08"        -> "August 2026"
   *   - Datum am Anfang ausgeschrieben:   "2026-09-21 Konzert Abend"     
   *                                       -> "Konzert Abend, 21. September 2026"
   *   - Datum mitten im Namen ebenso ausgeschrieben
   * Sortiert wird weiter nach dem echten Namen.
   */
  const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli',
    'August', 'September', 'Oktober', 'November', 'Dezember'];

  function longDate(year, month, day) {
    const y = parseInt(year, 10);
    const m = parseInt(month, 10);
    const d = parseInt(day, 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return d + '. ' + MONTH_NAMES[m - 1] + ' ' + y;
  }

  /*
   * Namensmuster (ab 1.2.0, Vikunja #67): Auf der Seite eines Links gelten
   * dessen Regeln, in einem mit mir geteilten Ordner die der Freigabe.
   * Sonst keine. Ausgewertet in js/name-rules.js; die Dateien und Pfade
   * bleiben unveraendert, sortiert wird weiter nach dem echten Namen.
   */
  function nameRulesFor(source) {
    if (!window.AANameRules) return [];
    // Teilen-Formular offen: so, wie es nach dem Speichern aussieht (ab 1.5.0)
    if (namePreview && namePreview.source === source) return namePreview.rules;
    if (AudioArchive.apiToken) return AudioArchive.nameRules;
    const share = Incoming.get(source);
    return share && Array.isArray(share.nameRules) ? share.nameRules : [];
  }

  /*
   * Namen eines ganzen Ordners auf einmal berechnen (ab 1.2.3): Erst mit
   * den Nachbarn ist klar, ob ein {x:mehrere}-Teil gebraucht wird. Die
   * Ergebnisse merkt sich AANameRules; fileLabel() und prettyFolderName()
   * finden sie dann auch fuer Pfad, Seitenleiste und Player.
   */
  function seedNames(entries, source) {
    const rules = nameRulesFor(source);
    if (!rules.length || !Array.isArray(entries)) return;
    // Je uebergeordnetem Ordner (Suchtreffer liegen in vielen), ab 1.4.0 mit
    // Pfad - Regeln koennen nur fuer bestimmte Ordner gelten
    const groups = new Map();
    entries.forEach((e) => {
      if (!e || !e.name) return;
      const p = String(e.path || e.name);
      const parent = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      if (!groups.has(parent)) groups.set(parent, { dirs: [], files: [] });
      groups.get(parent)[e.type === 'dir' ? 'dirs' : 'files'].push(e);
    });
    groups.forEach((g, parent) => {
      if (g.dirs.length) window.AANameRules.applyAll(rules, g.dirs.map((e) => e.name), 'dir', parent);
      if (g.files.length) {
        window.AANameRules.applyAll(rules, g.files.map((e) => e.name), 'file', parent,
          g.files.map((e) => (e.path ? String(e.path).split('/').pop() : e.file || e.name)));
      }
    });
  }

  /** Suchtreffer: Namen, die der Server schon mit Nachbarn berechnet hat. */
  function rememberShown(list, source) {
    const rules = nameRulesFor(source);
    if (!rules.length) return;
    list.forEach((e) => {
      if (e && Object.prototype.hasOwnProperty.call(e, 'shown')) {
        window.AANameRules.remember(rules, e.name, e.type === 'dir' ? 'dir' : 'file', e.shown, e.path);
      }
    });
  }

  /** Angezeigter Name einer Aufnahme (ohne Endung) nach den Mustern. */
  function fileLabel(entry, source = entry.source || view.source) {
    const rules = nameRulesFor(source);
    const shown = rules.length ? window.AANameRules.apply(rules, entry.name, 'file', entry.path) : null;
    return shown || entry.name;
  }

  /**
   * Pfad so, wie er angezeigt wird (fuer die Suche ohne Verbindung, ab
   * 1.2.1): ohne Namensmuster unveraendert, sonst jeder Ordner und die
   * Aufnahme nach den Mustern.
   */
  function shownPath(path, entry, source) {
    if (!nameRulesFor(source).length) return path;
    // path ist der Teil unterhalb des Suchordners, entry.path der ganze Pfad
    const fullParts = String(entry.path || path || '').split('/');
    const parts = String(path || '').split('/');
    const offset = fullParts.length - parts.length;
    const last = parts.length - 1;
    return parts.map((part, i) => (i === last && entry.type === 'file'
      ? fileLabel(entry, source)
      : prettyFolderName(part, source, fullParts.slice(0, offset + i + 1).join('/')))).join('/');
  }

  /** path: ganzer Pfad des Ordners (ab 1.4.0; fehlt er, gilt der Name). */
  function prettyFolderName(raw, source = view.source, path) {
    const rules = nameRulesFor(source);
    if (rules.length) {
      const shown = window.AANameRules.apply(rules, String(raw || ''), 'dir', path);
      if (shown) return shown;
    }
    // Ab 0.33.0 (Vikunja #44) nur noch, wenn die Verwaltung es einschaltet -
    // Vorgabe sind die Namen genau so, wie sie im Ordner stehen.
    if (!AudioArchive.listDisplay.prettyFolderNames) return String(raw || '');
    const name = String(raw || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    if (name === '') return String(raw || '');

    // Jahr und Monat allein ("2026 08", "2026-08")
    let m = name.match(/^(\d{4})[-. ](\d{1,2})$/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return MONTH_NAMES[+m[2] - 1] + ' ' + m[1];

    // Datum am Anfang, danach wahlweise ein Text
    m = name.match(/^(\d{4})[-. ](\d{1,2})[-. ](\d{1,2})(?:\s*[-–·,]?\s*(.+))?$/);
    if (m) {
      const date = longDate(m[1], m[2], m[3]);
      if (date) return m[4] ? m[4] + ', ' + date : date;
    }

    // Datum irgendwo im Namen
    return name.replace(/(^|\D)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (all, pre, y, mo, d) => {
      const date = longDate(y, mo, d);
      return date ? pre + date : all;
    });
  }

  /** Weg zu einem Ordner zum Vorlesen im Player: "August 2026 · Teil 1" */
  function prettyPath(path, source = view.source) {
    const parts = String(path).split('/');
    return parts.map((part, i) => prettyFolderName(part, source, parts.slice(0, i + 1).join('/'))).join(' \u00b7 ');
  }

  /** Anzeigename einer Quelle - Wurzel im Pfad und im Ordnerbaum. */
  function sourceLabel(source) {
    if (AudioArchive.isIncoming(source)) return Incoming.label(source);
    if (AudioArchive.isExtra(source)) return AudioArchive.extraName(source);
    if (source === 'home') return 'Meine Dateien';
    // Vom Administrator gewaehlter Name (ab 0.23.0) - nicht bei Freigaben,
    // die zeigen den Namen ihres Ordners
    // (auch beim uebernommenen Administrator-Link, ab 1.2.0)
    if (AudioArchive.sharedLabel && (!AudioArchive.apiToken || AudioArchive.fromAdmin)) return AudioArchive.sharedLabel;
    return AudioArchive.loggedIn && !AudioArchive.isPublic() ? 'Gemeinsame Aufnahmen' : 'Aufnahmen';
  }

  // ------------------------------------------------------------------
  // Mit mir geteilte Ordner (ab 0.13)
  //
  // Andere Nutzer koennen Ordner gezielt mit einem teilen. Sie erscheinen im
  // Ordnerbaum unter "Mit mir geteilt" und haben die Quelle 'in:<id>'. Die
  // Liste wird lokal mitgespeichert, damit Namen und Aussehen auch ohne
  // Verbindung bekannt sind.
  // ------------------------------------------------------------------
  const Incoming = (() => {
    const LS_KEY = 'audioarchive_incoming';
    const enabled = AudioArchive.loggedIn && !AudioArchive.isPublic();
    let byId = lsGet(LS_KEY) || {};
    let loading = null;

    function idOf(source) {
      return String(source).slice(3);
    }

    function remember(list) {
      byId = {};
      list.forEach((share) => { byId[share.id] = share; });
      lsSet(LS_KEY, byId);
    }

    return {
      enabled,

      /** Liste vom Server holen (nur mit Verbindung). */
      load() {
        if (!enabled) return Promise.resolve([]);
        if (offlineMode) return Promise.resolve(Object.values(byId));
        if (!loading) {
          loading = fetch(AudioArchive.api('incoming'), { credentials: 'same-origin' })
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error('incoming'))))
            .then((data) => {
              const list = Array.isArray(data.shares) ? data.shares : [];
              // Seit 1.3.0 startet die App oft direkt in einer Freigabe -
              // kommen deren Namensmuster erst jetzt (oder geaendert), die
              // Liste mit den angezeigten Namen neu zeichnen (ab 1.4.0)
              const src = typeof view === 'object' && view ? view.source : '';
              const before = AudioArchive.isIncoming(src) ? JSON.stringify((byId[idOf(src)] || {}).nameRules || []) : null;
              remember(list);
              if (before !== null && before !== JSON.stringify((byId[idOf(src)] || {}).nameRules || [])
                && Array.isArray(currentEntries) && currentEntries.length) {
                setTimeout(() => {
                  renderEntries();
                  renderBreadcrumb();
                }, 0);
              }
              return list;
            })
            .catch(() => Object.values(byId))
            .finally(() => { loading = null; });
        }
        return loading;
      },

      /** Bekannte Freigaben (zuletzt geladen bzw. gespeichert). */
      all() {
        return Object.values(byId);
      },

      get(source) {
        return AudioArchive.isIncoming(source) ? (byId[idOf(source)] || null) : null;
      },

      label(source) {
        const share = this.get(source);
        return share ? share.label : 'Geteilter Ordner';
      },

      /** Aussehen fuer die geoeffnete Quelle anwenden. */
      applyLookFor(source) {
        const share = this.get(source);
        // Ab 1.0.5: "Meine Dateien" mit eigenen Texten statt denen der
        // gemeinsamen Aufnahmen
        const home = source === 'home' && AudioArchive.loggedIn && !AudioArchive.isPublic();
        setNoticeArea(home ? 'home' : (share ? source : 'main'));
        if (share && share.useShareDesign && share.hasLook && share.look) {
          Look.show(share.look, source);
        } else if (home) {
          Look.show({
            title: AudioArchive.homeTitle || 'Meine Dateien',
            subtitle: AudioArchive.homeSubtitle,
            subtitleFixed: false,
          }, 'home');
        } else {
          Look.reset();
        }
      },

      /** Empfaenger waehlt: Design der Freigabe verwenden oder das eigene. */
      async setUseShareDesign(source, value) {
        const share = this.get(source);
        if (!share) return;
        const res = await fetch(AudioArchive.api('incoming/' + share.id + '/design'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', requesttoken: AudioArchive.requestToken },
          body: JSON.stringify({ useShareDesign: value }),
        });
        if (!res.ok) throw new Error('design');
        share.useShareDesign = value;
        lsSet(LS_KEY, byId);
        this.applyLookFor(source);
      },
    };
  })();

  window.addEventListener('popstate', (e) => {
    if (mainScreen.hidden) return; // nicht relevant, solange nicht eingeloggt
    const target = (e.state && e.state.view) ? e.state.view : { source: startSource(), path: '' };
    if (!target.source) target.source = 'shared';
    const guard = shareGuard ? shareGuard(target.source, target.path) : null;
    if (guard) {
      // Erst bleiben, nach der Antwort ggf. wechseln
      history.pushState({ view }, '');
      guard.then((ok) => { if (ok) goTo(target.path, target.source); });
      return;
    }
    Shares.closeOverview();
    view = target;
    loadLibrary(view.path, view.source);
  });

  // ------------------------------------------------------------------
  // Wischen nach unten zum Neuladen (ab 1.6.0). Der Browser macht das von
  // sich aus nicht (body scrollt nie, overscroll ist abgeschaltet) und die
  // installierte App kennt es gar nicht. Nur ganz oben in der Liste und nur,
  // wenn nichts anderes (Seitenleiste, Eingabefeld, Player) gerade dran ist.
  // Nach dem Neuladen bleibt der Ordner (siehe showMain).
  // ------------------------------------------------------------------
  (() => {
    if (!mainScreen || !('ontouchstart' in window)) return;
    const TRIGGER = 72; // px gezogen (nach Daempfung) bis zum Neuladen
    const MAX = 110;
    const indicator = document.createElement('div');
    indicator.className = 'aa-ptr glass-pill';
    indicator.setAttribute('aria-hidden', 'true');
    indicator.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" '
      + 'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/>'
      + '<path d="M20 4v5h-5"/></svg>';
    (document.getElementById('audioarchive') || document.body).appendChild(indicator);
    let startY = null;
    let startX = 0;
    let dist = 0;
    let busy = false;

    const blocked = (target) => {
      if (!(target instanceof Element)) return true;
      if (target.closest('input, textarea, select, [contenteditable="true"], #sidebar, .sidebar-backdrop')) return true;
      if (document.getElementById('audioarchive')?.classList.contains('aa-sidebar-open')) return true;
      // Offene Formulare (Teilen, eigene Darstellung): sonst gingen Eingaben verloren
      if (mainScreen.querySelector('#teilen-panel:not([hidden]), #freigaben-panel:not([hidden]), #user-settings:not([hidden])')) return true;
      // Ein Bereich darueber ist selbst nach unten gescrollt: der scrollt zuerst
      for (let n = target; n && n !== mainScreen; n = n.parentElement) {
        if (n.scrollTop > 0) return true;
      }
      return false;
    };

    const show = (d, armed) => {
      indicator.style.transform = 'translate(-50%, ' + (d - 52) + 'px) rotate(' + (d * 3) + 'deg)';
      indicator.style.opacity = String(Math.min(1, d / TRIGGER));
      indicator.classList.toggle('is-armed', armed);
    };
    const reset = () => {
      startY = null;
      dist = 0;
      indicator.classList.add('is-back');
      indicator.style.transform = '';
      indicator.style.opacity = '';
      indicator.classList.remove('is-armed');
      setTimeout(() => indicator.classList.remove('is-back'), 250);
    };

    mainScreen.addEventListener('touchstart', (e) => {
      if (busy || mainScreen.hidden || e.touches.length !== 1 || mainScreen.scrollTop > 0) return;
      if (blocked(e.target)) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      dist = 0;
    }, { passive: true });

    mainScreen.addEventListener('touchmove', (e) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);
      // Nach oben oder eher seitwaerts: kein Neuladen
      if (dy <= 0 || mainScreen.scrollTop > 0 || (dist === 0 && dx > dy)) {
        if (dist > 0) reset(); else startY = null;
        return;
      }
      dist = Math.min(MAX, dy * 0.5);
      show(dist, dist >= TRIGGER);
    }, { passive: true });

    const end = () => {
      if (startY === null) return;
      if (dist >= TRIGGER) {
        busy = true;
        indicator.classList.add('is-loading');
        show(TRIGGER, true);
        setTimeout(() => location.reload(), 120);
        return;
      }
      reset();
    };
    mainScreen.addEventListener('touchend', end, { passive: true });
    mainScreen.addEventListener('touchcancel', reset, { passive: true });
  })();

  // ------------------------------------------------------------------
  // Session-Status beim App-Start prüfen
  // ------------------------------------------------------------------
  // ==================================================================
  // OFFLINE-BETRIEB
  //
  // Ohne Verbindung ist keiner der PHP-Endpunkte erreichbar - weder die
  // Anmeldung noch die Ordnerliste. Damit heruntergeladene Aufnahmen
  // trotzdem nutzbar sind, merkt sich die App zwei Dinge lokal:
  //   1. einen Pruefwert des Passworts (SHA-256 mit zufaelligem Salz),
  //      damit die Anmeldung auch offline geprueft werden kann
  //   2. die Ordnerlisten der offline gespeicherten Ordner
  //
  // Wichtig zur Einordnung: Die eigentliche Passwortpruefung bleibt online
  // Sache des Servers. Der lokale Pruefwert schuetzt nur davor, dass jemand
  // die App am fremden Geraet einfach oeffnet - wer vollen Zugriff auf das
  // Geraet hat, koennte die Dateien im Browser-Cache ohnehin auslesen.
  // ==================================================================
  /*
   * Jede Freigabe hat ihr eigenes Passwort - der Pruefwert wird deshalb je
   * Freigabe getrennt abgelegt. Administrator-Link und angemeldete Nutzer
   * behalten den bisherigen Schluessel.
   */
  const LS_AUTH = 'audioarchive_offline_auth'
    + (AudioArchive.apiToken ? ':' + AudioArchive.apiToken : '');
  const LS_INDEX = 'audioarchive_offline_index';
  /*
   * Offline ohne Passwort (ab 0.39.0, Vikunja #53): Ist es in der Verwaltung
   * eingeschaltet (Vorgabe), oeffnen sich gespeicherte Aufnahmen ohne
   * Verbindung direkt, und angemeldete Nutzer vergeben keine PIN mehr. Nur
   * wer sich ausdruecklich abmeldet, sperrt den Offline-Zugang wieder, bis
   * er sich online erneut anmeldet.
   */
  const LS_OFFLINE_LOCK = 'audioarchive_offline_locked'
    + (AudioArchive.apiToken ? ':' + AudioArchive.apiToken : '');

  function offlineLocked() {
    try { return localStorage.getItem(LS_OFFLINE_LOCK) === '1'; } catch (e) { return false; }
  }

  function setOfflineLocked(locked) {
    try {
      if (locked) localStorage.setItem(LS_OFFLINE_LOCK, '1');
      else localStorage.removeItem(LS_OFFLINE_LOCK);
    } catch (e) { /* ohne Speicher: dann eben nicht */ }
  }

  /** Darf Gespeichertes ohne Verbindung ohne Abfrage geoeffnet werden? */
  function offlineOpenAllowed() {
    return AudioArchive.offlineOpen && !offlineLocked();
  }

  let offlineMode = false;

  // Welche Funktionen der Admin freigegeben hat. Bis die Einstellungen
  // geladen sind, gelten die Standardwerte.
  const features = { offline: true, download: false, folderDownload: false };

  function lsGet(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }

  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* Speicher voll */ }
  }

  async function hashPassword(password, salt) {
    const data = new TextEncoder().encode(salt + ':' + password);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  /*
   * Uebernommener Administrator-Link (ab 1.2.0, Vikunja #68). Frueher lief
   * der Link der Verwaltung ohne Token in den Adressen; als Freigabe haengt
   * jetzt s=<token> an allen Abrufen. Damit offline Gespeichertes auf den
   * Geraeten der Hoerer nicht verloren geht, uebernimmt die App einmalig:
   *   - die Eintraege im Verzeichnis der gespeicherten Ordner,
   *   - den Pruefwert fuer die Offline-Anmeldung und die Sperre,
   *   - die Aufnahmen und Cover im Offline-Speicher (Kopie unter der neuen
   *     Adresse; die alte bleibt fuer angemeldete Nutzer liegen).
   * Gelingt der Speicher-Teil nicht, versucht sie es beim naechsten Start.
   */
  async function adoptAdminOffline() {
    if (!AudioArchive.fromAdmin || !AudioArchive.apiToken) return;
    const done = 'audioarchive_admin_adopted:' + AudioArchive.apiToken;
    try {
      if (localStorage.getItem(done) === '1') return;
    } catch (e) {
      return;
    }

    const index = offlineIndex();
    let changed = false;
    Object.keys(index).forEach((key) => {
      // '@@...' sind eigene Dateien, andere Freigaben und Quellen
      if (key.startsWith('@@')) return;
      const target = SHARE_PREFIX + key;
      if (!index[target]) {
        index[target] = index[key];
        changed = true;
      }
    });
    if (changed) lsSet(LS_INDEX, index);

    const oldAuth = lsGet('audioarchive_offline_auth');
    if (oldAuth && !lsGet(LS_AUTH)) lsSet(LS_AUTH, oldAuth);
    try {
      if (localStorage.getItem('audioarchive_offline_locked') === '1') localStorage.setItem(LS_OFFLINE_LOCK, '1');
    } catch (e) { /* ohne Speicher: nichts zu uebernehmen */ }

    if ('caches' in window) {
      try {
        const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
        const apiBase = new URL(AudioArchive.api(''), location.href).href;
        const insert = 's=' + encodeURIComponent(AudioArchive.apiToken) + '&';
        const requests = await cache.keys();
        for (const request of requests) {
          const url = request.url;
          const q = url.indexOf('?');
          if (!url.startsWith(apiBase) || q < 0) continue;
          const query = url.slice(q + 1);
          // Schon mit Token oder Quelle (eigene Dateien, andere Freigaben)
          if (/(^|&)(s|source)=/.test(query)) continue;
          const target = url.slice(0, q + 1) + insert + query;
          if (await cache.match(target)) continue;
          const response = await cache.match(request);
          if (response) await cache.put(target, response);
        }
      } catch (e) {
        return;
      }
    }
    try {
      localStorage.setItem(done, '1');
    } catch (e) { /* dann beim naechsten Start noch einmal - schadet nicht */ }
  }

  /**
   * Offline gespeicherte Aufnahmen der frueheren Quellen der Verwaltung
   * (ab 1.3.0) unter der Adresse der neuen Freigabe ablegen: ohne
   * source-Angabe bzw. 'source=src:n' -> 'source=in:id', beim Besitzer
   * 'source=home' mit dem Ordner vor dem Pfad. Die alten Eintraege werden
   * danach entfernt. Verzeichnis und Hoerstellen hat config.js schon
   * umgezogen.
   */
  async function adoptSourceMoves() {
    const moves = AudioArchive.sourceMoveTargets || {};
    const froms = Object.keys(moves);
    if (!froms.length || !('caches' in window)) return;
    const DONE = 'audioarchive_sources_cached';
    const mark = (f) => f + '>' + moves[f].to + (moves[f].base ? ':' + moves[f].base : '');
    let done = [];
    try {
      done = JSON.parse(localStorage.getItem(DONE) || '[]');
    } catch (e) {
      return;
    }
    const todo = froms.filter((f) => !done.includes(mark(f)));
    if (!todo.length) return;
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
      const apiBase = new URL(AudioArchive.api(''), location.href).href;
      const requests = await cache.keys();
      for (const request of requests) {
        const href = request.url;
        const q = href.indexOf('?');
        if (!href.startsWith(apiBase) || q < 0) continue;
        const params = new URLSearchParams(href.slice(q + 1));
        if (params.has('s')) continue;
        const from = params.get('source') || 'shared';
        if (!todo.includes(from)) continue;
        const move = moves[from];
        // Genau wie AudioArchive.sourceQuery(): source zuerst, Rest unveraendert
        const rest = href.slice(q + 1).split('&')
          .filter((part) => !part.startsWith('source='))
          .map((part) => {
            if (!move.base || !part.startsWith('path=')) return part;
            let path = '';
            try {
              path = decodeURIComponent(part.slice(5).replace(/\+/g, ' '));
            } catch (e) {
              return part;
            }
            return 'path=' + encodeURIComponent(AudioArchive.joinPath(move.base, path));
          })
          .join('&');
        const target = href.slice(0, q + 1) + AudioArchive.sourceQuery(move.to) + rest;
        if (!(await cache.match(target))) {
          let response = await cache.match(request);
          if (!response) continue;
          if (href.slice(0, q).endsWith('/list')) response = await moveListResponse(response, move);
          await cache.put(target, response);
        }
        await cache.delete(request);
      }
      localStorage.setItem(DONE, JSON.stringify(done.concat(todo.map(mark))));
    } catch (e) { /* dann beim naechsten Start noch einmal */ }
  }

  /**
   * Gespeicherte Ordnerliste auf die neue Quelle umschreiben (ab 1.3.0):
   * Quelle und - beim Besitzer - alle Pfade mit dem Ordner davor.
   */
  async function moveListResponse(response, move) {
    try {
      const body = await response.clone().json();
      const join = (p) => AudioArchive.joinPath(move.base, p || '');
      const oldPath = String(body.path || '');
      body.source = move.to;
      if (move.base) {
        body.parent = oldPath === ''
          ? (move.base.includes('/') ? move.base.slice(0, move.base.lastIndexOf('/')) : '')
          : join(body.parent);
        body.path = join(oldPath);
        if (Array.isArray(body.entries)) {
          body.entries = body.entries.map((e) => (e && typeof e.path === 'string' ? { ...e, path: join(e.path) } : e));
        }
      }
      return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
    } catch (e) {
      return response;
    }
  }

  /** Nach erfolgreicher Anmeldung am Server den lokalen Pruefwert ablegen. */
  async function rememberPasswordForOffline(password) {
    if (!window.crypto || !crypto.subtle) return; // nur ueber HTTPS verfuegbar
    try {
      const saltBytes = crypto.getRandomValues(new Uint8Array(16));
      const salt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
      lsSet(LS_AUTH, { salt, hash: await hashPassword(password, salt) });
    } catch (err) {
      // Ohne gespeicherten Pruefwert ist nur die Online-Anmeldung moeglich.
    }
  }

  /** Liest den Pruefwert, notfalls aus dem Schluessel der aelteren Fassung. */
  function storedAuth() {
    const current = lsGet(LS_AUTH);
    if (current) return current;
    if (AudioArchive.apiToken) return null; // aeltere Fassungen kannten keine Freigaben

    const legacy = lsGet('gp_offline_auth');
    if (legacy) {
      lsSet(LS_AUTH, legacy);
      return legacy;
    }

    return null;
  }

  async function checkPasswordOffline(password) {
    const stored = storedAuth();
    if (!stored || !stored.salt || !stored.hash) return false;
    if (!window.crypto || !crypto.subtle) return false;
    try {
      return (await hashPassword(password, stored.salt)) === stored.hash;
    } catch (err) {
      return false;
    }
  }

  /** Verzeichnis der offline gespeicherten Ordner: { pfad: {entries, savedAt} } */
  function offlineIndex() {
    const current = lsGet(LS_INDEX);
    if (current) return current;

    /*
     * Uebernahme aus einer aelteren Fassung: Die Schluessel hiessen frueher
     * "gp_...". Ohne diesen Schritt waere ein bestehendes Verzeichnis
     * unsichtbar, und die App wuerde es aus dem Audio-Speicher
     * rekonstruieren - dabei gingen Kuenstler, Album und Spieldauer
     * verloren, weil im Speicher nur die Dateien selbst liegen.
     */
    const legacy = lsGet('gp_offline_index');
    if (legacy) {
      lsSet(LS_INDEX, legacy);
      return legacy;
    }

    return {};
  }

  /*
   * Schluessel im Verzeichnis. Der gemeinsame Ordner verwendet - wie bis
   * 0.10 - den blossen Pfad, damit bestehende Verzeichnisse gueltig bleiben.
   * Die eigenen Dateien bekommen eine Vorsilbe, damit sich gleich
   * benannte Ordner beider Quellen nicht in die Quere kommen.
   */
  const HOME_PREFIX = '@@home:';
  // Seite einer Freigabe: eigener Bereich im Verzeichnis, damit sich
  // gleich benannte Ordner verschiedener Links nicht vermischen
  const SHARE_PREFIX = AudioArchive.apiToken ? '@@s:' + AudioArchive.apiToken + ':' : '';
  // Mit dem Nutzer geteilte Ordner (ab 0.13): '@@in:<id>:<pfad>'
  const INCOMING_KEY = /^@@in:(\d+):/;

  function indexKey(source, path) {
    if (SHARE_PREFIX) return SHARE_PREFIX + path;
    // Weitere Quellen (ab 0.32.0) wie mit mir geteilte Ordner: '@@src:<id>:<pfad>'
    if (AudioArchive.isIncoming(source) || AudioArchive.isExtra(source)) return '@@' + source + ':' + path;
    return source === 'home' ? HOME_PREFIX + path : path;
  }

  /**
   * Umkehrung von indexKey(): { source, path } - oder null fuer Eintraege,
   * die zu einer anderen Seite gehoeren (andere Freigabe bzw. umgekehrt).
   */
  function parseIndexKey(key) {
    if (SHARE_PREFIX) {
      return key.startsWith(SHARE_PREFIX)
        ? { source: 'shared', path: key.slice(SHARE_PREFIX.length) }
        : null;
    }
    if (key.startsWith('@@s:')) return null;
    const incoming = key.match(INCOMING_KEY);
    if (incoming) {
      return { source: 'in:' + incoming[1], path: key.slice(incoming[0].length) };
    }
    const extra = key.match(/^@@src:(\d+):/);
    if (extra) {
      return { source: 'src:' + extra[1], path: key.slice(extra[0].length) };
    }
    return key.startsWith(HOME_PREFIX)
      ? { source: 'home', path: key.slice(HOME_PREFIX.length) }
      : { source: 'shared', path: key };
  }

  /** Nur die Eintraege einer Quelle: { pfad: {entries, savedAt} } */
  function offlineIndexFor(source) {
    const index = offlineIndex();
    const result = {};
    Object.keys(index).forEach((key) => {
      const parsed = parseIndexKey(key);
      if (parsed && parsed.source === source) result[parsed.path] = index[key];
    });
    return result;
  }

  function setOfflineFolder(source, path, entries) {
    const index = offlineIndex();
    index[indexKey(source, path)] = { entries, savedAt: Date.now() };
    lsSet(LS_INDEX, index);
  }

  function removeOfflineFolder(source, path) {
    const index = offlineIndex();
    delete index[indexKey(source, path)];
    lsSet(LS_INDEX, index);
  }

  /** Nur die Dateien, die wirklich im Offline-Speicher liegen (ab 0.18.3). */
  async function cachedFiles(files) {
    if (!('caches' in window) || files.length === 0) return [];
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
      const hits = await Promise.all(
        files.map((f) => cache.match(AudioArchive.streamUrl(f.path, f.source)).then((r) => !!r))
      );
      return files.filter((f, i) => hits[i]);
    } catch (err) {
      return [];
    }
  }

  /**
   * Verzeichnis eines gespeicherten Ordners mit frischen Angaben
   * auffrischen - aber nur mit den Dateien, die wirklich gespeichert sind.
   * Vorher landete hier die ganze Ordnerliste, und ein nur teilweise
   * gespeicherter Ordner zaehlte offline auch die fehlenden Titel mit.
   */
  async function refreshOfflineFolder(source, path, files) {
    const stored = await cachedFiles(files);
    if (stored.length > 0) setOfflineFolder(source, path, stored);
  }

  /**
   * Ohne Verbindung: nicht gespeicherte Titel in der Liste abgeblendet
   * zeigen (ab 0.18.3). Die Liste kann sie enthalten, wenn ein Ordner nur
   * teilweise gespeichert wurde - die gespeicherte Ordnerliste ist die
   * vollstaendige des Servers.
   */
  async function markUnavailableRows() {
    if (!offlineMode) return;
    const files = currentEntries.filter((e) => e.type === 'file');
    const stored = new Set((await cachedFiles(files)).map((f) => f.key));
    listContainer.querySelectorAll('.explorer-row[data-key]').forEach((row) => {
      const missing = !stored.has(row.dataset.key);
      row.classList.toggle('is-unavailable', missing);
      if (missing) {
        const meta = row.querySelector('.explorer-row-meta');
        if (meta) meta.textContent = 'Nicht offline gespeichert';
      }
    });
  }

  /** Quellen, fuer die offline etwas gespeichert ist */
  function offlineSources() {
    const sources = new Set();
    Object.keys(offlineIndex()).forEach((key) => {
      const parsed = parseIndexKey(key);
      if (parsed) sources.add(parsed.source);
    });
    return sources;
  }

  function hasOfflineContent() {
    return offlineSources().size > 0;
  }

  /**
   * Stellt das Ordner-Verzeichnis aus dem Audio-Cache wieder her.
   *
   * Noetig fuer Aufnahmen, die gespeichert wurden, BEVOR es dieses
   * Verzeichnis gab - und generell als Selbstheilung, falls der
   * localStorage-Eintrag verloren geht (z.B. Browserdaten teilweise
   * geloescht), die Audiodateien im Cache aber noch liegen.
   */
  async function rebuildOfflineIndexFromCache() {
    if (!offlineSupportedStorage()) return false;

    try {
      // Auch den Speichernamen der aelteren, eigenstaendigen Fassung mitlesen
      // (fester Name von damals - nur so bleiben dort gespeicherte Aufnahmen erhalten)
      const keys = [];
      for (const name of [OFFLINE_AUDIO_CACHE_NAME, 'gemeinde-offline-audio']) {
        try {
          const cache = await caches.open(name);
          keys.push(...await cache.keys());
        } catch (e) { /* Speicher existiert nicht */ }
      }
      if (keys.length === 0) return false;

      const folders = {};

      keys.forEach((request) => {
        let path;
        let source;
        try {
          const url = new URL(request.url);
          // Nur Aufnahmen - die mitgespeicherten Ordnerlisten liegen im
          // selben Speicher
          if (!url.pathname.endsWith('/api/stream')) return;
          // Nur Aufnahmen dieser Seite: einer Freigabe bzw. ohne Freigabe
          if ((url.searchParams.get('s') || '') !== AudioArchive.apiToken) return;
          path = url.searchParams.get('path');
          const param = url.searchParams.get('source') || '';
          source = param === 'home' ? 'home'
            : ((AudioArchive.isIncoming(param) || AudioArchive.isExtra(param)) ? param : 'shared');
        } catch (e) {
          return;
        }
        if (!path) return;

        const parts = path.split('/');
        const fileName = parts.pop();
        const folderKey = indexKey(source, parts.join('/'));

        if (!folders[folderKey]) folders[folderKey] = [];
        folders[folderKey].push({
          type: 'file',
          name: fileName.replace(/\.[^.]+$/, ''),
          file: fileName,
          path,
        });
      });

      const index = offlineIndex();
      let added = false;

      Object.keys(folders).forEach((folderKey) => {
        if (!index[folderKey]) {
          folders[folderKey].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
          index[folderKey] = { entries: folders[folderKey], savedAt: Date.now(), rebuilt: true };
          added = true;
        }
      });

      if (added) lsSet(LS_INDEX, index);
      return added || hasOfflineContent();
    } catch (err) {
      return false;
    }
  }

  function offlineSupportedStorage() {
    return 'caches' in window;
  }

  const OFFLINE_AUDIO_CACHE_NAME = 'audioarchive-offline-audio';

  /**
   * Baut im Offline-Betrieb die Ordneransicht aus dem lokalen Verzeichnis.
   * Auf der obersten Ebene werden die gespeicherten Ordner selbst als
   * Eintraege gezeigt, darunter deren Dateien.
   */
  /**
   * Baut die Offline-Ansicht als echten Ordnerbaum auf.
   *
   * Gespeichert wird je Ordner unter seinem VOLLEN Pfad. Damit die Ansicht
   * ohne Verbindung genauso aussieht wie online, werden die Zwischenebenen
   * aus diesen Pfaden abgeleitet: Liegt etwa "2026_08/Teil 1" vor, zeigt die
   * oberste Ebene "2026_08" und darin erst "Teil 1" - statt wie zuvor alle
   * gespeicherten Ordner flach nebeneinander.
   */
  function offlineEntriesFor(path, source) {
    const index = offlineIndexFor(source);
    const prefix = path === '' ? '' : path + '/';

    const dirs = new Map();
    const files = [];

    Object.keys(index).forEach((folderPath) => {
      if (folderPath === path) {
        // Dateien genau dieses Ordners
        (index[folderPath].entries || []).forEach((entry) => files.push(entry));
        return;
      }

      if (prefix !== '' && !folderPath.startsWith(prefix)) return;
      if (prefix === '' && folderPath === '') return;

      // Naechste Ebene unterhalb des aktuellen Pfades
      const rest = folderPath.slice(prefix.length);
      if (rest === '') return;

      const name = rest.split('/')[0];
      const childPath = prefix + name;

      if (!dirs.has(childPath)) {
        dirs.set(childPath, { type: 'dir', name, path: childPath, count: 0 });
      }
    });

    // Aufnahmen je Unterordner zaehlen - auch die in tieferen Ebenen
    dirs.forEach((dir) => {
      Object.keys(index).forEach((folderPath) => {
        if (folderPath === dir.path || folderPath.startsWith(dir.path + '/')) {
          dir.count += (index[folderPath].entries || []).filter((e) => e.type === 'file').length;
        }
      });
    });

    const dirList = Array.from(dirs.values())
      .sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));

    files.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));

    return dirList.concat(files);
  }

  /**
   * Liest die gespeicherte Ordnerliste. Gibt null zurueck, wenn fuer diesen
   * Ordner nichts hinterlegt ist.
   */
  async function offlineEntriesFromCache(path, source) {
    if (!offlineSupportedStorage()) return null;

    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
      const cached = await cache.match(listUrlFor(path, source));
      if (!cached) return null;

      const data = await cached.json();
      return Array.isArray(data.entries) ? data.entries : null;
    } catch (err) {
      return null;
    }
  }

  function enterOfflineMode() {
    offlineMode = true;
    document.body.classList.add('is-offline');

    // Angemeldete Nutzer geben hier ihre selbst vergebene PIN ein, nicht
    // das Nextcloud-Passwort - das muss auf dem Bildschirm stehen.
    const hint = document.querySelector('.login-hint');
    if (hint) {
      hint.textContent = AudioArchive.isPublic()
        ? (accountLogin
          ? 'Keine Internetverbindung – bitte mit Name oder E-Mail und Passwort anmelden (wie zuletzt auf diesem Gerät).'
          : 'Keine Internetverbindung – bitte das Zugangspasswort eingeben.')
        : 'Keine Internetverbindung – bitte die Offline-PIN eingeben.';
    }

    const banner = document.getElementById('offline-banner');
    if (banner) banner.hidden = false;

    // Der Baum zeigt ohne Verbindung nur, was gespeichert ist
    Tree.rebuild();

    // Im Offline-Betrieb gibt es kein Admin-Portal und keine Abmeldung am
    // Server - der Abmelde-Knopf wuerde nur in einen Fehler laufen.
    const logout = document.getElementById('logout-btn');
    if (logout) logout.hidden = true;

    // Persoenliche Einstellungen brauchen den Server
    const settingsBtn = document.getElementById('user-settings-btn');
    if (settingsBtn) settingsBtn.hidden = true;
  }

  /**
   * Klaert beim Start, ob bereits Zugang besteht.
   *
   * Angemeldete Nextcloud-Nutzer kommen immer durch. Auf der oeffentlichen
   * Seite entscheidet, ob dort schon das gemeinsame Passwort eingegeben
   * wurde.
   */
  async function checkSession() {
    await adoptAdminOffline();
    await adoptSourceMoves();
    try {
      const res = await fetch(AudioArchive.statusUrl(), { credentials: 'same-origin' });
      const data = await res.json();

      if (data.authenticated) {
        setOfflineLocked(false);
        showMain();
      } else {
        showLogin();
      }
    } catch (err) {
      // Server nicht erreichbar. Liegen Aufnahmen offline vor und ist ein
      // Pruefwert hinterlegt, ist die Anmeldung trotzdem moeglich.
      await rebuildOfflineIndexFromCache();

      if ((AudioArchive.openAccess || offlineOpenAllowed()) && hasOfflineContent()) {
        // Freigabe ohne Passwort bzw. "Offline ohne Passwort öffnen" (ab
        // 0.39.0): direkt zu den gespeicherten Aufnahmen
        enterOfflineMode();
        showMain();
        return;
      }

      if (storedAuth()) {
        enterOfflineMode();
        // Zugang ist noch gemerkt: ohne Abfrage zu den gespeicherten Aufnahmen
        if (rememberedOffline() && hasOfflineContent()) {
          showMain();
          return;
        }
      } else if (hasOfflineContent()) {
        offlineHint(
          'Es sind Aufnahmen gespeichert, aber die Offline-Anmeldung ist noch nicht '
          + 'eingerichtet. Dazu bitte einmal mit Internetverbindung das Passwort eingeben.'
        );
      }
      showLogin();
    }
  }

  // "Angemeldet bleiben" (ab 0.23.0, Vikunja #36): Der Server merkt sich
  // den Zugang per Cookie; die App merkt sich das Ablaufdatum, damit auch
  // ohne Verbindung keine Passwortabfrage kommt.
  const REMEMBER_KEY = 'audioarchive_remember_' + (AudioArchive.publicToken || 'user');

  function setRememberUntil(until) {
    try {
      if (until > 0) localStorage.setItem(REMEMBER_KEY, String(until));
      else localStorage.removeItem(REMEMBER_KEY);
    } catch (e) { /* ohne Speicher: dann eben mit Abfrage */ }
  }

  function rememberedOffline() {
    try {
      const until = parseInt(localStorage.getItem(REMEMBER_KEY) || '0', 10);
      return until * 1000 > Date.now();
    } catch (e) {
      return false;
    }
  }

  /** Blendet einen Hinweis auf dem Anmelde-Bildschirm ein. */
  function offlineHint(message) {
    loginError.textContent = message;
    loginError.hidden = false;
  }

  // ------------------------------------------------------------------
  // Login
  // ------------------------------------------------------------------
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.hidden = true;

    const entered = offlineSecret(loginPassword.value);
    if (loginInfo) loginInfo.hidden = true;

    loginSubmit.disabled = true;
    loginSubmit.textContent = 'Anmelden …';

    // Kein Netz: gegen den lokal hinterlegten Pruefwert anmelden
    if (offlineMode) {
      const ok = await checkPasswordOffline(entered);
      loginSubmit.disabled = false;
      loginSubmit.textContent = 'Anmelden';

      if (ok) {
        loginPassword.value = '';
        await rebuildOfflineIndexFromCache();
        showMain();
      } else {
        loginError.textContent = 'Passwort falsch (Anmeldung ohne Internetverbindung).';
        loginError.hidden = false;
      }
      return;
    }

    try {
      const res = await fetch(AudioArchive.api('public/login'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(accountLogin
          ? { token: AudioArchive.publicToken, user: loginUser.value.trim(), password: loginPassword.value }
          : { token: AudioArchive.publicToken, password: entered }),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        // Fuer die spaetere Anmeldung ohne Verbindung merken
        await rememberPasswordForOffline(entered);
        setRememberUntil(Number(data.rememberUntil) || 0);
        setOfflineLocked(false);
        loginPassword.value = '';
        showMain();
        if (androidAppAfterLogin && startAndroidApp) {
          openInstallPanel();
          startAndroidApp();
        }
      } else {
        loginError.textContent = data.error || 'Anmeldung fehlgeschlagen.';
        loginError.hidden = false;
      }
    } catch (err) {
      await rebuildOfflineIndexFromCache();

      if (storedAuth() && await checkPasswordOffline(entered)) {
        // Verbindung erst jetzt verloren - trotzdem in den Offline-Betrieb
        enterOfflineMode();
        loginPassword.value = '';
        showMain();
        return;
      }
      loginError.textContent = 'Verbindung zum Server fehlgeschlagen.';
      loginError.hidden = false;
    } finally {
      androidAppAfterLogin = false;
      loginSubmit.disabled = false;
      loginSubmit.textContent = 'Anmelden';
    }
  });

  // "Passwort vergessen?" bei Links mit Konten (ab 1.7.0): Der Server
  // schickt eine Mail, wenn zum Namen eine Adresse hinterlegt ist; die
  // Antwort ist immer dieselbe.
  if (accountLogin && loginForgot) {
    loginForgot.addEventListener('click', async () => {
      loginError.hidden = true;
      const user = loginUser.value.trim();
      const show = (text) => {
        if (!loginInfo) return;
        loginInfo.textContent = text;
        loginInfo.hidden = false;
      };
      if (!user) {
        show('Bitte zuerst deinen Namen oder deine E-Mail-Adresse eingeben.');
        loginUser.focus();
        return;
      }
      if (offlineMode || navigator.onLine === false) {
        show('Dafür ist eine Internetverbindung nötig.');
        return;
      }
      loginForgot.disabled = true;
      try {
        const res = await fetch(AudioArchive.api('public/forgot'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: AudioArchive.publicToken, user }),
        });
        const data = await res.json().catch(() => ({}));
        show(res.status === 429
          ? 'Zu viele Anfragen – bitte später noch einmal versuchen.'
          : (data.message || 'Bitte später noch einmal versuchen.'));
      } catch (err) {
        show('Verbindung zum Server fehlgeschlagen.');
      } finally {
        loginForgot.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Seite neu laden (ab 0.38.0, Vikunja #50)
  //
  // Die installierte App hat keine Browserleiste und damit keinen
  // Neu-laden-Knopf. Vorher kurz nach einer neuen Fassung der App fragen
  // (Service Worker), damit ein Neuladen auch eine haengende alte Fassung
  // abloest. Die Stelle der laufenden Aufnahme merkt sich der Player beim
  // Verlassen der Seite selbst.
  // ------------------------------------------------------------------
  const reloadBtn = document.getElementById('reload-btn');
  if (reloadBtn) {
    reloadBtn.addEventListener('click', async () => {
      reloadBtn.disabled = true;
      reloadBtn.classList.add('is-busy');
      try {
        if ('serviceWorker' in navigator && navigator.onLine !== false) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await Promise.race([
              reg.update().catch(() => {}),
              new Promise((resolve) => window.setTimeout(resolve, 3000)),
            ]);
          }
        }
      } catch (e) { /* trotzdem neu laden */ }
      window.location.reload();
    });
  }

  // ------------------------------------------------------------------
  // Logout
  // ------------------------------------------------------------------
  logoutBtn.addEventListener('click', async () => {
    // Nach dem Abmelden soll nichts weiterlaufen (ab 0.38.0, Vikunja #54)
    Player.stop();
    setRememberUntil(0);
    // Offline nicht mehr ohne Passwort oeffnen (ab 0.39.0, Vikunja #53)
    setOfflineLocked(true);
    try {
      await fetch(AudioArchive.logoutUrl(), { method: 'POST', credentials: 'same-origin' });
    } catch (err) {
      // ignorieren, wir loggen lokal trotzdem aus
    }
    listContainer.innerHTML = '';
    showLogin();
  });

  // ------------------------------------------------------------------
  // Ordnerstruktur laden
  // ------------------------------------------------------------------
  // Nur die zuletzt angeforderte Ordnerliste zaehlt (ab 1.16.1): Antwortete
  // der Server auf einen frueheren Klick spaeter, sprang die Ansicht zurueck
  let librarySeq = 0;
  async function loadLibrary(path = '', source = view.source) {
    const mySeq = ++librarySeq;
    libraryStatus.hidden = false;
    libraryStatus.textContent = 'Aufnahmen werden geladen \u2026';
    listContainer.innerHTML = '';

    // Ohne Verbindung: Ansicht aus dem Offline-Speicher aufbauen
    if (offlineMode) {
      view = { source, path };

      /*
       * Zuerst die gespeicherte Ordnerliste versuchen - sie enthaelt
       * Kuenstler, Album und Spieldauer. Der Service Worker beantwortet den
       * Aufruf ohne Verbindung aus dem Speicher. Erst wenn dort nichts
       * liegt, greift das lokale Verzeichnis als Rueckfall; dort fehlen
       * diese Angaben moeglicherweise.
       */
      const stored = await offlineEntriesFromCache(path, source);
      if (mySeq !== librarySeq) return;
      currentEntries = stored === null ? offlineEntriesFor(path, source) : stored;
      tagEntries(currentEntries, source);
      Incoming.applyLookFor(source);
      Tree.select(source, path);
      Shares.onFolderLoaded();
      renderBreadcrumb();

      if (currentEntries.length === 0) {
        offlineBar.hidden = true;
        libraryStatus.textContent = 'Keine offline gespeicherten Aufnahmen vorhanden.';
        return;
      }

      /*
       * Ist dieser Ordner bereits offline gespeichert, das hinterlegte
       * Verzeichnis mit den frischen Angaben auffrischen. Dadurch fuellen
       * sich Kuenstler, Album und Spieldauer auch bei Eintraegen wieder auf,
       * die aus dem Audio-Speicher rekonstruiert werden mussten - sie sind
       * dort nicht enthalten.
       */
      const index = offlineIndex();
      if (index[indexKey(source, view.path)]) {
        const files = currentEntries.filter((e) => e.type === 'file');
        if (files.length > 0) refreshOfflineFolder(source, view.path, files);
      }

      libraryStatus.hidden = true;
      renderEntries();
      markUnavailableRows();
      refreshOfflineBar();
      return;
    }

    try {
      const res = await fetch(AudioArchive.listUrl(path, source), {
        credentials: 'same-origin',
      });

      if (mySeq !== librarySeq) return;

      if (res.status === 401) {
        showLogin();
        return;
      }

      const data = await res.json();
      if (mySeq !== librarySeq) return;

      if (!res.ok) {
        libraryStatus.textContent = res.status === 404 && AudioArchive.isIncoming(source)
          ? 'Dieser Ordner ist nicht mehr mit dir geteilt.'
          : (data.error || 'Fehler beim Laden der Aufnahmen.');
        Look.reset();
        renderBreadcrumb();
        return false;
      }

      view = { source, path: data.path || '' };
      currentEntries = tagEntries(data.entries || [], source);
      Incoming.applyLookFor(source);
      Tree.select(source, view.path);

      // Die freigegebenen Funktionen liefert der Server zusammen mit der
      // Ordnerliste mit. Erst danach die Ordner-Knoepfe (ab 1.14.0): sonst
      // fehlte "Ordner herunterladen" nach dem Neuladen in einem Unterordner.
      if (data.features) {
        features.offline = data.features.offline !== false;
        features.download = data.features.download === true;
        features.folderDownload = data.features.folderDownload === true;
        Player.setTranscode(data.features.transcode === true);
        Player.setComments(data.features.comments === true);
      }
      Shares.onFolderLoaded();

      renderBreadcrumb();

      if (currentEntries.length === 0) {
        offlineBar.hidden = true;
        libraryStatus.textContent = view.path === ''
          ? 'Es wurden noch keine Aufnahmen gefunden.'
          : 'Dieser Ordner ist leer.';
        return;
      }

      /*
       * Ist dieser Ordner bereits offline gespeichert, das hinterlegte
       * Verzeichnis mit den frischen Angaben auffrischen. Dadurch fuellen
       * sich Kuenstler, Album und Spieldauer auch bei Eintraegen wieder auf,
       * die aus dem Audio-Speicher rekonstruiert werden mussten - sie sind
       * dort nicht enthalten.
       */
      const index = offlineIndex();
      if (index[indexKey(source, view.path)]) {
        const files = currentEntries.filter((e) => e.type === 'file');
        if (files.length > 0) refreshOfflineFolder(source, view.path, files);
      }

      libraryStatus.hidden = true;
      renderEntries();
      refreshOfflineBar();
      // Angaben einzelner Aufnahmen liest der Server noch (ab 0.34.0)
      if (data.pending) fillPending(source, view.path);
    } catch (err) {
      if (mySeq !== librarySeq) return;
      libraryStatus.textContent = 'Verbindung zum Server fehlgeschlagen.';
    }
  }

  /*
   * Nachladen der Angaben (ab 0.34.0, Vikunja #43). Beim ersten Oeffnen
   * eines Ordners liest der Server nur kurz in den Dateien und liefert die
   * Liste sofort; Laenge, Titel und Cover der restlichen Aufnahmen holt
   * diese Funktion im Hintergrund nach und traegt sie in die Zeilen ein -
   * ohne die Liste neu aufzubauen.
   */
  let pendingSeq = 0;
  async function fillPending(source, path) {
    const mySeq = ++pendingSeq;
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((r) => setTimeout(r, 300));
      if (mySeq !== pendingSeq || offlineMode || view.source !== source || view.path !== path) return;
      let data;
      try {
        const res = await fetch(AudioArchive.listUrl(path, source), { credentials: 'same-origin' });
        if (!res.ok) return;
        data = await res.json();
      } catch (e) {
        return;
      }
      if (mySeq !== pendingSeq || view.source !== source || view.path !== path) return;
      const fresh = new Map((data.entries || []).filter((e) => e.type === 'file').map((e) => [e.path, e]));
      currentEntries.forEach((entry) => {
        const f = entry.type === 'file' ? fresh.get(entry.path) : null;
        if (!f) return;
        ['duration', 'title', 'artist', 'album', 'cover'].forEach((k) => { entry[k] = f[k]; });
      });
      if (!(searchApi && searchApi.active())) {
        const current = Player.getCurrentKey();
        listContainer.querySelectorAll('.explorer-row[data-key]').forEach((row) => {
          const entry = currentEntries.find((e) => e.key === row.dataset.key);
          const metaEl = row.querySelector('.explorer-row-meta');
          if (entry && metaEl) metaEl.textContent = rowMeta(entry, entry.key === current);
        });
      }
      if (!data.pending) return;
    }
  }

  // ------------------------------------------------------------------
  // Explorer-Ansicht: zeigt den Inhalt des aktuellen Ordners 1:1 so an,
  // wie er auf der Platte liegt (Unterordner zuerst, dann Dateien) -
  // beliebig tief verschachtelt, ohne feste Monats-/Tages-Ebenen.
  // ------------------------------------------------------------------
  /**
   * Haengt jedem Eintrag seine Quelle und eine eindeutige Kennung an. Der
   * Player braucht die Quelle fuer die Adresse der Aufnahme, die Liste die
   * Kennung fuer die Markierung des laufenden Titels.
   */
  function tagEntries(entries, source) {
    entries.forEach((entry) => {
      entry.source = source;
      entry.key = source + '|' + entry.path;
    });
    return entries;
  }

  function renderEntries() {
    // Namensmuster mit Blick auf alle Namen dieses Ordners (ab 1.2.3)
    seedNames(currentEntries, view.source);
    listContainer.innerHTML = '';
    listContainer.classList.remove('entering');
    void listContainer.offsetWidth; // Reflow erzwingen, damit die Animation neu startet
    listContainer.classList.add('entering');
    // Suchfeld nennt den Ordner, in dem gesucht wird (ab 0.28.0)
    if (searchApi) searchApi.updatePlaceholder();

    if (searchApi && searchApi.active()) {
      searchApi.render();
      return;
    }
    if (favApi && favApi.active()) {
      favApi.render();
      return;
    }

    // Reihenfolge nach Wahl (ab 0.22.0): Name oder Neueste zuerst
    const entries = sortEntries(currentEntries);
    // Nur die Audiodateien dieses Ordners bilden die Abspielliste
    const folderFiles = entries.filter((e) => e.type === 'file');
    const folderLabel = view.path === '' ? sourceLabel(view.source) : prettyPath(view.path);

    entries.forEach((entry) => {
      if (entry.type === 'dir') {
        const dirRow = makeRow({
          icon: folderIcon(),
          label: prettyFolderName(entry.name, view.source, entry.path),
          meta: folderMeta(entry),
          onClick: () => navigate(entry.path),
        });
        // Ordner als ZIP direkt in der Zeile, wie der Download-Knopf der
        // Aufnahmen (ab 1.1.0) - nur wenn Ordner-Download erlaubt ist und
        // eine Verbindung besteht
        // Ordner mit der laufenden Aufnahme farbig (ab 1.2.2)
        dirRow.dataset.dirSource = entry.source || view.source;
        dirRow.dataset.dirPath = entry.path;
        if (features.folderDownload === true && !offlineMode) {
          dirRow.appendChild(downloadButton(
            AudioArchive.zipUrl(entry.path, entry.source || view.source),
            entry.name + '.zip',
            'Ordner als ZIP herunterladen',
          ));
        }
        // Teilen direkt aus der Zeile (ab 1.14.0), nur auf breiten Bildschirmen
        const giveBtn = Shares.giveButton(entry.source || view.source, entry.path, 'row-give');
        if (giveBtn) dirRow.appendChild(giveBtn);
        if (favApi) favApi.decorate(dirRow, entry);
        listContainer.appendChild(dirRow);
        return;
      }

      const fileIndex = folderFiles.findIndex((f) => f.path === entry.path);
      const isActive = Player.getCurrentKey() === entry.key;

      // Formate, die dieser Browser nicht kann (z. B. AIFF ausser Safari),
      // bleiben sichtbar, aber blass mit kurzem Hinweis (ab 0.21.0)
      const support = Player.formatSupport(entry);
      const row = makeRow({
        icon: isActive && support.playable ? playingIcon() : fileIcon(),
        label: fileLabel(entry),
        meta: rowMeta(entry, isActive),
        onClick: () => Player.playFolder(folderFiles, fileIndex, folderLabel),
      });
      if (!support.playable) {
        row.classList.add('is-unsupported');
        row.title = support.hint;
      }
      // Download-Knopf nur, wenn der Admin das Herunterladen freigegeben hat
      // und eine Verbindung besteht (offline gaebe es nichts zu holen).
      if (features.download && !offlineMode) {
        row.appendChild(downloadButton(
          AudioArchive.streamUrl(entry.path, entry.source, true),
          entry.file || entry.name,
          'Aufnahme herunterladen',
        ));
      }

      row.dataset.key = entry.key;
      if (isActive) {
        row.classList.add('active');
        if (!Player.isPlaying()) row.classList.add('paused');
      }
      if (favApi) favApi.decorate(row, entry);
      listContainer.appendChild(row);
    });

    // Eintrag "Favoriten" am Ende der obersten Ebene (ab 0.24.0)
    if (favApi && favApi.enabled() && view.path === '') {
      listContainer.appendChild(favApi.entryRow());
    }
    markPlayingFolders();
  }

  /*
   * Ordner der laufenden Aufnahme farbig markieren (ab 1.2.2, Wunsch von
   * Henoch): beim Durchblaettern sieht man so in Liste und Seitenleiste,
   * in welchem Ordner - und in welchen Ordnern darueber - die Aufnahme
   * liegt, die gerade spielt. Nur Klassen umschalten, nichts neu aufbauen.
   */
  function playingFolder() {
    const key = Player.getCurrentKey();
    if (!key) return null;
    const bar = key.indexOf('|');
    const source = key.slice(0, bar);
    const path = key.slice(bar + 1);
    return { source, folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '' };
  }

  function containsPlaying(current, source, path) {
    return current !== null && current.source === source
      && (path === '' || current.folder === path || current.folder.startsWith(path + '/'));
  }

  function markPlayingFolders() {
    const current = playingFolder();
    listContainer.querySelectorAll('.explorer-row[data-dir-path]').forEach((row) => {
      // Die oberste Ebene enthaelt alles - dort nur echte Ordner markieren
      const on = row.dataset.dirPath !== '' && containsPlaying(current, row.dataset.dirSource, row.dataset.dirPath);
      row.classList.toggle('has-playing', on);
      row.title = on ? 'Hier liegt die Aufnahme, die gerade läuft' : '';
    });
    document.querySelectorAll('#audioarchive .tree-item[data-tree-source]').forEach((item) => {
      item.classList.toggle('has-playing',
        containsPlaying(current, item.dataset.treeSource, item.dataset.treePath || ''));
    });
  }

  /**
   * Download-Knopf rechts in einer Zeile (Aufnahme ab 1.0.5 rechts, Ordner
   * als ZIP ab 1.1.0). Der Klick darf die Zeile selbst (Wiedergabe starten
   * bzw. Ordner oeffnen) nicht ausloesen.
   */
  function downloadButton(href, filename, label) {
    const dl = document.createElement('a');
    dl.className = 'row-download';
    dl.href = href;
    dl.setAttribute('download', filename);
    dl.title = label;
    dl.setAttribute('aria-label', label);
    dl.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">'
      + '<path d="M12 3v10.6l3.3-3.3 1.4 1.4-5.7 5.7-5.7-5.7 1.4-1.4L10 13.6V3h2zM5 19h14v2H5z"/></svg>';
    dl.addEventListener('click', (ev) => ev.stopPropagation());
    return dl;
  }

  /*
   * Pfeil "Zurueck" links neben dem Pfad (ab 0.19.0). Vom Nutzer
   * gewuenscht: Die Anzeige bleibt klein wie bisher, bekommt aber einen
   * klaren Weg eine Ebene nach oben - auch fuer aeltere Hoerer, die den
   * Pfad selbst nicht als Bedienelement erkennen.
   */
  const crumbRow = document.createElement('div');
  crumbRow.className = 'breadcrumb-row';
  breadcrumbEl.parentNode.insertBefore(crumbRow, breadcrumbEl);
  const crumbBack = document.createElement('button');
  crumbBack.type = 'button';
  crumbBack.className = 'crumb-back';
  crumbBack.hidden = true;
  crumbBack.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" '
    + 'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M15 5l-7 7 7 7"/></svg>';
  crumbBack.addEventListener('click', () => {
    if (view.path === '') return;
    const parts = view.path.split('/');
    parts.pop();
    navigate(parts.join('/'));
  });
  crumbRow.append(crumbBack, breadcrumbEl);

  // Sortierung (ab 0.22.0; ab 0.38.0 Auswahl Name/Neueste/Zufaellig und
  // Richtungspfeil, Vikunja #30). Die Auswahl ist ein echtes <select> ueber
  // der Pille - auf dem Telefon erscheint so die gewohnte Systemauswahl.
  const SORT_LABELS = { name: 'Name', newest: 'Neueste', random: 'Zufällig' };
  const sortBox = document.createElement('div');
  sortBox.className = 'sort-control';
  const sortBtn = document.createElement('label');
  sortBtn.className = 'sort-toggle';
  const sortLabel = document.createElement('span');
  const sortSelect = document.createElement('select');
  sortSelect.className = 'sort-select';
  sortSelect.setAttribute('aria-label', 'Sortierung');
  SORT_MODES.forEach((m) => {
    const o = document.createElement('option');
    o.value = m;
    o.textContent = SORT_LABELS[m];
    sortSelect.appendChild(o);
  });
  sortBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M4 6h16M7 12h10M10 18h4"/></svg>';
  sortBtn.append(sortLabel, sortSelect);
  const sortDirBtn = document.createElement('button');
  sortDirBtn.type = 'button';
  sortDirBtn.className = 'sort-toggle sort-dir';

  function saveSort() {
    try {
      localStorage.setItem(SORT_KEY, sortMode);
      localStorage.setItem(SORT_DIR_KEY, sortDesc ? 'desc' : 'asc');
      localStorage.setItem(SORT_SEED_KEY, String(sortSeed));
    } catch (e) { /* nur fuer diese Sitzung */ }
  }

  function updateSortBtn() {
    sortSelect.value = sortMode;
    sortLabel.textContent = SORT_LABELS[sortMode];
    sortBtn.title = 'Sortiert: ' + SORT_LABELS[sortMode] + ' – tippen zum Ändern';
    const icon = (d) => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" '
      + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
    let hint;
    if (sortMode === 'random') {
      sortDirBtn.innerHTML = icon('<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>');
      hint = 'Neu mischen';
    } else {
      // Pfeil zeigt, wo das "Groessere" steht: nach unten = A-Z bzw. neueste oben
      sortDirBtn.innerHTML = icon(sortDesc ? '<path d="M12 19V5M5 12l7-7 7 7"/>' : '<path d="M12 5v14M5 12l7 7 7-7"/>');
      hint = sortMode === 'newest'
        ? (sortDesc ? 'Älteste zuerst – tippen für neueste zuerst' : 'Neueste zuerst – tippen für älteste zuerst')
        : (sortDesc ? 'Z bis A – tippen für A bis Z' : 'A bis Z – tippen für Z bis A');
    }
    sortDirBtn.title = hint;
    sortDirBtn.setAttribute('aria-label', 'Richtung: ' + hint);
  }
  updateSortBtn();
  sortSelect.addEventListener('change', () => {
    sortMode = SORT_MODES.includes(sortSelect.value) ? sortSelect.value : 'name';
    sortDesc = false; // neue Art beginnt in der gewohnten Richtung
    saveSort();
    updateSortBtn();
    renderEntries();
  });
  sortDirBtn.addEventListener('click', () => {
    if (sortMode === 'random') {
      sortSeed = Math.floor(Math.random() * 1e9) + 1;
    } else {
      sortDesc = !sortDesc;
    }
    saveSort();
    updateSortBtn();
    renderEntries();
  });
  sortBox.append(sortBtn, sortDirBtn);
  crumbRow.appendChild(sortBox);

  // ------------------------------------------------------------------
  // Suche (ab 0.22.0, Vikunja #32)
  //
  // Sucht ab 0.28.0 nur im geoeffneten Ordner samt Unterordnern (Vorgabe
  // der Verwaltung "Suchbereich", alternativ die ganze Quelle: gemeinsame
  // Aufnahmen, eigene Dateien bzw. Freigabe) - in Ordner- und Dateinamen sowie Titel,
  // Kuenstler und Album. Mehrere Woerter muessen alle vorkommen. Ohne
  // Verbindung wird in den offline gespeicherten Ordnern gesucht.
  // ------------------------------------------------------------------
  const Search = (() => {
    const row = document.createElement('div');
    row.className = 'search-row';
    row.innerHTML = '<svg class="search-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" '
      + 'stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>'
      + '<input type="search" class="search-input" placeholder="Suchen: Titel, Künstler, Ordner …" '
      + 'aria-label="Aufnahmen suchen" autocomplete="off" enterkeyhint="search">'
      + '<button type="button" class="search-clear" aria-label="Suche löschen" title="Suche löschen" hidden>'
      + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" '
      + 'stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
    crumbRow.parentNode.insertBefore(row, crumbRow);
    const input = row.querySelector('.search-input');
    const clearBtn = row.querySelector('.search-clear');

    let query = '';
    let results = [];
    let complete = true;
    let loading = false;
    let reading = false;   // Server liest noch Angaben, Treffer kommen nach
    let limited = false;   // zu viele Treffer: nur die ersten gezeigt (ab 0.38.0)
    let unread = 0;        // Aufnahmen, deren Angaben noch nicht gelesen sind (ab 0.38.0)
    let shownKey = '';     // zuletzt gezeigte Trefferliste - gegen Flackern (ab 0.38.0)
    let failed = '';       // Fehler der letzten Suche (z. B. "404"), sonst leer
    let timer = 0;
    let seq = 0;

    const fold = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const terms = (q) => fold(q).split(/\s+/).filter(Boolean);

    function active() {
      return query.length >= 2;
    }

    /** Ordner, in dem gesucht wird ('' = ganze Quelle), festgehalten beim Start der Suche. */
    let searchBase = '';
    const scopeBase = () => (AudioArchive.searchScope === 'folder' ? view.path || '' : '');
    const below = (path) => (searchBase === '' ? path : path.slice(searchBase.length + 1));
    const inBase = (path) => searchBase === '' || path.startsWith(searchBase + '/');

    /** Platzhalter des Suchfelds passend zum Bereich (ab 0.28.0). */
    function updatePlaceholder() {
      const base = scopeBase();
      input.placeholder = base === ''
        ? 'Suchen: Titel, Künstler, Ordner …'
        : 'In „' + prettyFolderName(base.split('/').pop(), view.source, base) + '“ suchen …';
    }

    async function offlineSearch(q) {
      const t = terms(q);
      const found = [];
      const folders = offlineIndexFor(view.source);
      for (const folderPath of Object.keys(folders)) {
        let entries = await offlineEntriesFromCache(folderPath, view.source);
        if (entries === null) entries = offlineEntriesFor(folderPath, view.source);
        seedNames(entries, view.source);
        entries.forEach((e) => {
          if (!inBase(e.path)) return;
          if (found.some((f) => f.path === e.path)) return;
          // Ordner nur, wenn darin etwas offline liegt - sonst waere er leer
          if (e.type === 'dir' && !Object.keys(folders).some((k) => k === e.path || k.startsWith(e.path + '/'))) return;
          // Mit Namensmustern nur die angezeigten Namen (ab 1.2.1, Vikunja #67)
          const hay = fold([shownPath(below(e.path), e, view.source), e.title, e.artist, e.album].join(' '));
          if (t.every((x) => hay.includes(x))) found.push({ ...e });
        });
      }
      found.sort((a, b) => (a.type === b.type ? 0 : a.type === 'dir' ? -1 : 1)
        || a.path.localeCompare(b.path, 'de', { numeric: true }));
      return found;
    }

    /*
     * Nachfragen, solange der Server noch Angaben liest (ab 0.38.0, Vikunja
     * #52): weiter, solange es vorangeht (weniger ungelesene Aufnahmen),
     * hoechstens aber etwa drei Minuten. Vorher war nach 12 Runden Schluss,
     * und jede Runde baute die Liste neu auf - die Ansicht blinkte.
     */
    const MAX_FOLLOW_UPS = 40;
    const MAX_STALLED = 3;

    async function run() {
      const mySeq = ++seq;
      const q = query;
      searchBase = scopeBase();
      loading = true;
      failed = '';
      reading = false;
      render();
      let list = [];
      let done = true;
      limited = false;
      unread = 0;
      try {
        if (offlineMode) {
          list = await offlineSearch(q);
        } else {
          let stalled = 0;
          let lastUnread = Infinity;
          const url = new URL(AudioArchive.api('search') + '?' + AudioArchive.sourceQuery(view.source)
            + 'q=' + encodeURIComponent(q)
            + (searchBase !== '' ? '&path=' + encodeURIComponent(searchBase) : ''), location.href).href;
          for (let attempt = 0; ; attempt++) {
            const res = await fetch(url, { credentials: 'same-origin' });
            if (res.status === 401) {
              showLogin();
              return;
            }
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            if (mySeq !== seq) return; // inzwischen weitergetippt
            list = Array.isArray(data.results) ? data.results : [];
            // Vom Server mit Blick auf die Nachbarn berechnete Namen ({x:mehrere}, ab 1.2.3)
            rememberShown(list, view.source);
            done = data.complete !== false;
            limited = data.limited === true;
            unread = Number(data.unread) || 0;
            // Der Server liest die Angaben der Aufnahmen (Titel, Kuenstler, Album)
            // nur eine Weile am Stueck; solange er dabei ist, weiter nachfragen
            // und die bisherigen Treffer schon zeigen.
            if (!data.pending || attempt >= MAX_FOLLOW_UPS) break;
            // Aeltere Server melden keine Anzahl: wie bisher hoechstens 12 Runden
            if (data.unread === undefined && attempt >= 12) break;
            if (data.unread !== undefined) {
              stalled = unread < lastUnread ? 0 : stalled + 1;
              lastUnread = unread;
              if (stalled >= MAX_STALLED) break;
            }
            results = tagEntries(list, view.source);
            complete = false;
            reading = true;
            render(true);
          }
        }
      } catch (err) {
        if (mySeq !== seq) return;
        list = [];
        done = true;
        const msg = String((err && err.message) || err);
        failed = msg.startsWith('HTTP ') ? msg.slice(5) : 'keine Verbindung';
      }
      if (mySeq !== seq) return; // inzwischen weitergetippt
      results = tagEntries(list, view.source);
      complete = done;
      loading = false;
      reading = false;
      render(true);
    }

    /** keepSame = Liste nicht neu aufbauen, wenn sich die Treffer nicht geaendert haben. */
    function render(keepSame = false) {
      libraryStatus.hidden = false;
      if (loading && !reading) {
        listContainer.innerHTML = '';
        shownKey = '';
        libraryStatus.textContent = 'Suche \u2026';
        return;
      }
      if (failed) {
        listContainer.innerHTML = '';
        shownKey = '';
        libraryStatus.textContent = 'Die Suche hat nicht geklappt (Fehler ' + failed + '). '
          + 'Bitte die Seite neu laden. Bleibt der Fehler, bitte dem Administrator Bescheid geben.';
        return;
      }
      const n = results.length;
      const where = searchBase !== '' ? ' in „' + prettyFolderName(searchBase.split('/').pop(), view.source, searchBase) + '“' : '';
      if (reading) {
        libraryStatus.textContent = (n === 0 ? 'Suche läuft' : n + ' Treffer bisher')
          + ' – Titel und Künstler werden noch gelesen'
          + (unread > 0 ? ' (noch ' + unread + (unread === 1 ? ' Aufnahme' : ' Aufnahmen') + ')' : '')
          + ' \u2026';
      } else if (complete) {
        libraryStatus.textContent = n === 0
          ? 'Nichts gefunden für „' + query + '“' + where + '.'
          : n + ' Treffer für „' + query + '“' + where + (offlineMode ? ' (nur offline gespeicherte)' : '');
      } else if (limited) {
        libraryStatus.textContent = 'Mehr als ' + n + ' Treffer für „' + query + '“' + where
          + ' – nur die ersten werden gezeigt. Bitte genauer suchen (mehrere Wörter möglich).';
      } else {
        // Nur Titel/Kuenstler/Album einiger Aufnahmen fehlen noch; Datei- und
        // Ordnernamen sind vollstaendig durchsucht (ab 0.38.0, Vikunja #52)
        libraryStatus.textContent = (n === 0 ? 'Nichts gefunden für „' + query + '“' + where : n + ' Treffer für „' + query + '“' + where)
          + '. Datei- und Ordnernamen sind ganz durchsucht; bei '
          + (unread > 0 ? unread + (unread === 1 ? ' Aufnahme' : ' Aufnahmen') : 'einigen Aufnahmen')
          + ' sind Titel und Künstler noch nicht gelesen – das holt Nextcloud im Hintergrund nach. Später findet die Suche dort evtl. mehr.';
      }
      // Gleiche Treffer wie zuletzt: Liste stehen lassen (kein Flackern)
      const key = results.map((e) => e.type + ':' + e.path).join('\n') + '|' + sortMode + sortDesc + sortSeed;
      if (keepSame && key === shownKey && listContainer.childElementCount > 0) return;
      shownKey = key;
      listContainer.innerHTML = '';
      const files = sortEntries(results).filter((e) => e.type === 'file');
      sortEntries(results).forEach((entry) => {
        const where = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
        if (entry.type === 'dir') {
          listContainer.appendChild(makeRow({
            icon: folderIcon(),
            label: prettyFolderName(entry.name, view.source, entry.path),
            sub: where ? prettyPath(where) : sourceLabel(view.source),
            meta: folderMeta(entry),
            onClick: () => {
              clear();
              navigate(entry.path);
            },
          }));
          return;
        }
        const index = files.indexOf(entry);
        const isActive = Player.getCurrentKey() === entry.key;
        const support = Player.formatSupport(entry);
        const row = makeRow({
          icon: isActive && support.playable ? playingIcon() : fileIcon(),
          label: fileLabel(entry),
          sub: where ? prettyPath(where) : sourceLabel(view.source),
          meta: rowMeta(entry, isActive),
          onClick: () => Player.playFolder(files, index, 'Suche: ' + query),
        });
        row.dataset.key = entry.key;
        if (!support.playable) {
          row.classList.add('is-unsupported');
          row.title = support.hint;
        }
        if (isActive) {
          row.classList.add('active');
          if (!Player.isPlaying()) row.classList.add('paused');
        }
        listContainer.appendChild(row);
      });
    }

    function clear() {
      const was = active();
      query = '';
      input.value = '';
      clearBtn.hidden = true;
      results = [];
      failed = '';
      reading = false;
      loading = false;
      seq++;
      window.clearTimeout(timer);
      row.classList.remove('is-searching');
      document.getElementById('audioarchive').classList.remove('aa-searching');
      if (was) {
        libraryStatus.hidden = true;
        renderEntries();
      }
    }

    input.addEventListener('input', () => {
      const q = input.value.trim();
      clearBtn.hidden = input.value === '';
      window.clearTimeout(timer);
      if (q.length < 2) {
        if (active()) clear();
        query = '';
        clearBtn.hidden = input.value === '';
        return;
      }
      query = q;
      if (favApi && favApi.active()) favApi.close(false);
      row.classList.add('is-searching');
      document.getElementById('audioarchive').classList.add('aa-searching');
      timer = window.setTimeout(run, 350);
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') clear();
      if (ev.key === 'Enter') {
        window.clearTimeout(timer);
        if (input.value.trim().length >= 2) {
          query = input.value.trim();
          run();
        }
        input.blur(); // Tastatur am Telefon schliessen
      }
    });
    clearBtn.addEventListener('click', () => {
      clear();
      input.focus();
    });

    return { active, render, clear, updatePlaceholder };
  })();
  searchApi = Search;

  // ------------------------------------------------------------------
  // Weiterhoeren (ab 0.23.0, Vikunja #35)
  //
  // Beim Oeffnen bietet eine Karte ueber der Liste die zuletzt gehoerte,
  // nicht zu Ende gehoerte Aufnahme an. Antippen oeffnet ihren Ordner und
  // spielt sie ab der gemerkten Stelle (die merkt sich player.js).
  // ------------------------------------------------------------------
  const Resume = (() => {
    const DISMISS_KEY = 'audioarchive_resume_dismissed';
    const card = document.createElement('div');
    card.className = 'resume-card';
    card.hidden = true;
    const searchRow = document.querySelector('#audioarchive .search-row');
    searchRow.parentNode.insertBefore(card, searchRow);
    let entry = null;

    const fmt = (s) => {
      const t = Math.max(0, Math.round(s || 0));
      const h = Math.floor(t / 3600);
      const m = Math.floor((t % 3600) / 60);
      const sec = String(t % 60).padStart(2, '0');
      return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
    };

    function dismissedKey(e) {
      return e.source + '|' + e.path + '|' + e.at;
    }

    function show() {
      entry = Player.lastSession();
      let dismissed = '';
      try {
        dismissed = localStorage.getItem(DISMISS_KEY) || '';
      } catch (e) { /* egal */ }
      if (!entry || Player.getCurrentKey() || dismissed === dismissedKey(entry)
        || Date.now() - entry.at > 60 * 24 * 3600 * 1000) {
        card.hidden = true;
        return;
      }
      const where = entry.path.includes('/') ? prettyPath(entry.path.slice(0, entry.path.lastIndexOf('/')), entry.source) : sourceLabel(entry.source);
      card.innerHTML = '';
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'resume-go';
      go.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
        + '<span class="resume-text"><span class="resume-label">Weiterhören</span>'
        + '<span class="resume-title"></span><span class="resume-where"></span></span>';
      go.querySelector('.resume-title').textContent = (entry.title && entry.title.trim()) || entry.name;
      go.querySelector('.resume-where').textContent = 'bei ' + fmt(entry.t) + ' von ' + fmt(entry.d) + ' · ' + where;
      go.addEventListener('click', () => start());
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'resume-close';
      close.setAttribute('aria-label', 'Ausblenden');
      close.title = 'Ausblenden';
      close.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      close.addEventListener('click', () => {
        try {
          localStorage.setItem(DISMISS_KEY, dismissedKey(entry));
        } catch (e) { /* egal */ }
        card.hidden = true;
      });
      card.append(go, close);
      card.hidden = false;
    }

    async function start() {
      const e = entry;
      if (!e) return;
      card.hidden = true;
      const folder = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : '';
      if (view.source !== e.source || view.path !== folder) {
        await navigate(folder, e.source);
      }
      const files = sortEntries(currentEntries).filter((x) => x.type === 'file');
      const index = files.findIndex((x) => x.path === e.path);
      if (index === -1) {
        libraryStatus.hidden = false;
        libraryStatus.textContent = 'Die zuletzt gehörte Aufnahme ist nicht mehr vorhanden.';
        return;
      }
      Player.playFolder(files, index, folder === '' ? sourceLabel(e.source) : prettyPath(folder));
    }

    return { show, hide() { card.hidden = true; } };
  })();
  resumeApi = Resume;

  // ------------------------------------------------------------------
  // Favoriten (ab 0.24.0, Vikunja #3)
  //
  // Stern rechts in jeder Zeile (Ordner und Aufnahmen). Angemeldete Nutzer
  // setzen echte Nextcloud-Favoriten (Server), Hoerer ueber einen Link
  // speichern sie auf dem Geraet. Die Ansicht "Favoriten" steht ganz unten:
  // als letzter Eintrag der obersten Ebene und im Ordnerbaum. Abschaltbar in
  // der Verwaltung und je Nutzer (Darstellung).
  // ------------------------------------------------------------------
  const Favorites = (() => {
    const server = AudioArchive.loggedIn && !AudioArchive.isPublic();
    const SCOPE = AudioArchive.apiToken || AudioArchive.publicToken || 'user';
    const LOCAL_KEY = 'audioarchive_favs_' + SCOPE;
    const CACHE_KEY = 'audioarchive_favs_cache';
    let local = {};
    try {
      const stored = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
      if (stored && typeof stored === 'object') local = stored;
    } catch (e) { /* ohne Speicher: nur fuer diese Sitzung */ }

    let isActive = false;
    let loading = false;
    let results = [];
    let note = '';

    const header = document.createElement('div');
    header.className = 'fav-header';
    header.hidden = true;
    header.innerHTML = '<button type="button" class="crumb-back fav-back" aria-label="Zurück" title="Zurück">'
      + '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" '
      + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>'
      + '<span class="fav-title">' + starSvg(true) + '<span>Favoriten</span></span>';
    crumbRow.parentNode.insertBefore(header, crumbRow.nextSibling);
    header.querySelector('.fav-back').addEventListener('click', () => close(true));

    function enabled() {
      return AudioArchive.favorites === true;
    }

    function localKey(entry) {
      return (entry.source || 'shared') + '|' + entry.path;
    }

    function isFav(entry) {
      return server ? entry.fav === true : !!local[localKey(entry)];
    }

    function saveLocal() {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(local));
      } catch (e) { /* nicht kritisch */ }
    }

    function paint(btn, on) {
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const label = on ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.innerHTML = starSvg(on);
    }

    async function toggle(entry, btn) {
      const on = !isFav(entry);
      if (server) {
        if (offlineMode) {
          Player.showMessage('Favoriten ändern geht nur mit Internetverbindung');
          return;
        }
        btn.disabled = true;
        try {
          const res = await fetch(AudioArchive.api('favorite'), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', requesttoken: AudioArchive.requestToken },
            body: JSON.stringify({ path: entry.path, source: entry.source || 'shared', on }),
          });
          if (!res.ok) throw new Error('fav');
          entry.fav = on;
        } catch (e) {
          btn.disabled = false;
          return;
        }
        btn.disabled = false;
      } else if (on) {
        local[localKey(entry)] = {
          type: entry.type, name: entry.name, path: entry.path, source: entry.source || 'shared',
          file: entry.file || '', title: entry.title || '', artist: entry.artist || '', album: entry.album || '',
          duration: entry.duration || null, size: entry.size || null, mtime: entry.mtime || null,
          added: entry.added || null, cover: entry.cover || null, at: Date.now(),
        };
        saveLocal();
      } else {
        delete local[localKey(entry)];
        saveLocal();
      }
      paint(btn, on);
      if (isActive && !on) {
        results = results.filter((r) => localKey(r) !== localKey(entry));
        render();
      }
    }

    /** Stern an eine Zeile haengen. */
    function decorate(row, entry) {
      if (!enabled()) return;
      if (server && offlineMode) return; // ohne Verbindung nicht aenderbar
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'row-fav';
      paint(btn, isFav(entry));
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggle(entry, btn);
      });
      const meta = row.querySelector('.explorer-row-meta');
      if (meta && meta.nextSibling) row.insertBefore(btn, meta.nextSibling); else row.appendChild(btn);
    }

    /** Letzter Eintrag der obersten Ebene. */
    function entryRow() {
      const count = server ? null : Object.keys(local).length;
      const row = makeRow({
        icon: starSvg(true),
        label: 'Favoriten',
        meta: count ? count + (count === 1 ? ' Eintrag' : ' Einträge') : '',
        onClick: () => open(),
      });
      row.classList.add('fav-entry');
      return row;
    }

    function sources() {
      const list = [];
      if (AudioArchive.hasShared) list.push('shared');
      AudioArchive.extraSources.forEach((s) => list.push(s.id)); // ab 0.32.0
      list.push('home');
      if (AudioArchive.isIncoming(view.source)) list.push(view.source);
      return list;
    }

    async function open() {
      if (searchApi && searchApi.active()) searchApi.clear();
      isActive = true;
      loading = true;
      note = '';
      document.getElementById('audioarchive').classList.add('aa-favorites');
      header.hidden = false;
      render();
      let list = [];
      if (server) {
        if (offlineMode) {
          try {
            list = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
          } catch (e) {
            list = [];
          }
          note = 'ohne Verbindung: Stand der letzten Anzeige';
        } else {
          for (const source of sources()) {
            try {
              const url = new URL(AudioArchive.api('favorites') + '?' + AudioArchive.sourceQuery(source), location.href).href;
              const res = await fetch(url, { credentials: 'same-origin' });
              if (!res.ok) continue;
              const data = await res.json();
              // Dieselbe Datei ueber zwei Quellen (gemeinsamer Ordner liegt in
              // den eigenen Dateien): nur einmal zeigen, die erste Quelle gilt
              (data.results || []).forEach((e) => {
                if (e.id && list.some((x) => x.id === e.id)) return;
                list.push({ ...e, source });
              });
            } catch (e) { /* Quelle ueberspringen */ }
          }
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(list));
          } catch (e) { /* nicht kritisch */ }
        }
      } else {
        list = Object.values(local)
          .sort((a, b) => (a.type === b.type ? 0 : a.type === 'dir' ? -1 : 1)
            || String(a.path).localeCompare(String(b.path), 'de', { numeric: true }));
      }
      if (!isActive) return;
      list.forEach((e) => {
        e.key = (e.source || 'shared') + '|' + e.path;
        if (server) e.fav = true;
      });
      results = list;
      loading = false;
      render();
    }

    function render() {
      listContainer.innerHTML = '';
      libraryStatus.hidden = false;
      if (loading) {
        libraryStatus.textContent = 'Favoriten werden geladen \u2026';
        return;
      }
      if (results.length === 0) {
        libraryStatus.textContent = 'Noch keine Favoriten. Tippe in der Liste auf den Stern \u2606 neben einem Ordner oder einer Aufnahme.';
        return;
      }
      libraryStatus.textContent = results.length + (results.length === 1 ? ' Favorit' : ' Favoriten') + (note ? ' (' + note + ')' : '');
      const files = results.filter((e) => e.type === 'file');
      results.forEach((entry) => {
        const where = entry.path.includes('/') ? prettyPath(entry.path.slice(0, entry.path.lastIndexOf('/')), entry.source) : sourceLabel(entry.source);
        if (entry.type === 'dir') {
          const r = makeRow({
            icon: folderIcon(),
            label: prettyFolderName(entry.name, entry.source, entry.path),
            sub: where,
            meta: folderMeta(entry),
            onClick: () => {
              close(false);
              navigate(entry.path, entry.source);
            },
          });
          decorate(r, entry);
          listContainer.appendChild(r);
          return;
        }
        const index = files.indexOf(entry);
        const isPlaying = Player.getCurrentKey() === entry.key;
        const support = Player.formatSupport(entry);
        const r = makeRow({
          icon: isPlaying && support.playable ? playingIcon() : fileIcon(),
          label: fileLabel(entry),
          sub: where,
          meta: rowMeta(entry, isPlaying),
          onClick: () => Player.playFolder(files, index, 'Favoriten'),
        });
        r.dataset.key = entry.key;
        if (!support.playable) r.classList.add('is-unsupported');
        if (isPlaying) r.classList.add('active');
        decorate(r, entry);
        listContainer.appendChild(r);
      });
    }

    function close(rerender) {
      if (!isActive) return;
      isActive = false;
      header.hidden = true;
      document.getElementById('audioarchive').classList.remove('aa-favorites');
      libraryStatus.hidden = true;
      if (rerender) {
        renderBreadcrumb();
        loadLibrary(view.path, view.source);
      }
    }

    return { enabled, active: () => isActive, open, render, close, decorate, entryRow };
  })();
  favApi = Favorites;

  function renderBreadcrumb() {
    breadcrumbEl.innerHTML = '';

    const segments = view.path === '' ? [] : view.path.split('/');

    crumbBack.hidden = segments.length === 0;
    if (segments.length > 0) {
      const parentName = segments.length === 1
        ? sourceLabel(view.source)
        : prettyFolderName(segments[segments.length - 2], view.source, segments.slice(0, -1).join('/'));
      crumbBack.setAttribute('aria-label', 'Zurück zu ' + parentName);
      crumbBack.title = 'Zurück zu ' + parentName;
    }

    // Wurzel ("Aufnahmen") ist anklickbar, sobald man tiefer steht
    const rootIsCurrent = segments.length === 0;
    const rootEl = document.createElement(rootIsCurrent ? 'span' : 'button');
    rootEl.textContent = sourceLabel(view.source);
    if (rootIsCurrent) {
      rootEl.className = 'crumb crumb--current';
    } else {
      rootEl.type = 'button';
      rootEl.className = 'crumb';
      rootEl.addEventListener('click', () => navigate(''));
    }
    breadcrumbEl.appendChild(rootEl);

    segments.forEach((segment, i) => {
      breadcrumbEl.appendChild(crumbSeparator());

      const isLast = i === segments.length - 1;
      const targetPath = segments.slice(0, i + 1).join('/');
      const el = document.createElement(isLast ? 'span' : 'button');
      el.textContent = prettyFolderName(segment, view.source, targetPath);

      if (isLast) {
        el.className = 'crumb crumb--current';
      } else {
        el.type = 'button';
        el.className = 'crumb';
        el.addEventListener('click', () => navigate(targetPath));
      }
      breadcrumbEl.appendChild(el);
    });
  }

  function crumbSeparator() {
    const s = document.createElement('span');
    s.className = 'crumb-sep';
    s.setAttribute('aria-hidden', 'true');
    // Pfeil statt Schraegstrich: liest sich als "darin", nicht wie ein
    // Dateipfad
    s.textContent = '\u203a';
    return s;
  }

  function makeRow({ icon, label, meta, onClick, sub }) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'explorer-row';
    // sub: kleine zweite Zeile, z. B. der Ordner eines Suchtreffers (ab 0.22.0)
    const labelHtml = sub
      ? `<span class="explorer-row-label explorer-row-label--two">${escapeHtml(label)}<span class="explorer-row-sub">${escapeHtml(sub)}</span></span>`
      : `<span class="explorer-row-label">${escapeHtml(label)}</span>`;
    row.innerHTML = `
      <span class="explorer-row-icon">${icon}</span>
      ${labelHtml}
      <span class="explorer-row-meta">${escapeHtml(meta || '')}</span>
    `;
    row.addEventListener('click', onClick);
    return row;
  }

  /** Stern fuer Favoriten (ab 0.24.0): gefuellt oder als Umriss. */
  function starSvg(filled) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="' + (filled ? 'currentColor' : 'none') + '" '
      + 'stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
  }

  function folderIcon() {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
  }

  function fileIcon() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
  }

  // Kleine animierte "Equalizer"-Balken statt Datei-Icon, damit auf einen
  // Blick klar ist, welcher Titel gerade tatsächlich läuft (Anforderung:
  // bei mehreren angetippten Titeln nacheinander soll eindeutig erkennbar
  // sein, welcher zuletzt/aktuell läuft).
  function playingIcon() {
    return `<span class="eq-icon" aria-hidden="true">
      <span class="eq-bar"></span><span class="eq-bar"></span><span class="eq-bar"></span>
    </span>`;
  }

  /**
   * Spieldauer als mm:ss bzw. h:mm:ss. Faellt auf die Dateigroesse zurueck,
   * wenn die Dauer nicht ermittelt werden konnte (z.B. beschaedigte Datei).
   */
  function formatDuration(seconds) {
    if (!seconds || !isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;

    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    }
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  /**
   * Text rechts in einer Aufnahme-Zeile (ab 0.21.0 gemeinsam fuer Aufbau
   * und Aktualisierung): "Laeuft gerade", sonst Laenge bzw. Groesse, bei
   * Nicht-MP3 mit Formatkuerzel; nicht abspielbare Formate mit Hinweis.
   */
  function rowMeta(entry, isActive) {
    const support = Player.formatSupport(entry);
    if (isActive && support.playable) return 'L\u00e4uft gerade';
    // Laenge und Datum lassen sich in der Verwaltung abschalten (ab 0.33.0, Vikunja #50)
    const show = AudioArchive.listDisplay;
    return [
      support.playable ? (show.trackDuration ? trackMeta(entry) : '') : support.short,
      support.label,
      show.trackDate ? shortDate(entry.mtime) : '',
    ].filter(Boolean).join(' \u00b7 ');
  }

  // ------------------------------------------------------------------
  // Datum und Sortierung (ab 0.22.0, Vikunja #30)
  //
  // Aufnahmen zeigen, wann sie zuletzt geaendert wurden, Ordner, wann sie
  // hinzugekommen sind - klein rechts neben Laenge bzw. Anzahl. Sortiert
  // wird nach Name (wie bisher) oder "Neueste zuerst"; Ordner stehen immer
  // vor den Aufnahmen. Die Vorgabe stellt der Administrator ein, jeder
  // Hoerer kann umschalten - sein Geraet merkt sich das.
  // ------------------------------------------------------------------
  // (Zustand SORT_KEY/sortMode steht oben bei currentEntries)

  function shortDate(ts) {
    if (!ts || ts <= 0) return '';
    return new Date(ts * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function folderMeta(entry) {
    // Die Anzahl zeigt nur, wer sie in der Verwaltung einschaltet (ab 0.30.0, Vikunja #42)
    const count = AudioArchive.showFolderCount ? (entry.count || 0) : 0; // null bei den eigenen Dateien (nicht gezaehlt)
    return [
      AudioArchive.listDisplay.folderDate ? shortDate(entry.added) : '', // abschaltbar ab 0.33.0 (Vikunja #50)
      count > 0 ? count + (count === 1 ? ' Aufnahme' : ' Aufnahmen') : '',
    ].filter(Boolean).join(' \u00b7 ');
  }

  /** Fester Zufallswert je Eintrag: gleiche Mischung, bis neu gemischt wird. */
  function shuffleRank(entry) {
    let h = sortSeed >>> 0;
    const key = String(entry.path || entry.name || '');
    for (let i = 0; i < key.length; i++) {
      h = Math.imul(h ^ key.charCodeAt(i), 2654435761) >>> 0;
    }
    h ^= h >>> 16;
    return Math.imul(h, 2246822507) >>> 0;
  }

  function sortEntries(entries) {
    const dirs = entries.filter((e) => e.type === 'dir');
    const files = entries.filter((e) => e.type !== 'dir');
    const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'de', { numeric: true, sensitivity: 'base' });
    let cmp;
    if (sortMode === 'newest') {
      const when = (e) => (e.type === 'dir' ? e.added : e.mtime) || 0;
      cmp = (a, b) => (when(b) - when(a)) || byName(a, b);
    } else if (sortMode === 'random') {
      // Zufaellig (ab 0.38.0): die Aufnahmen werden gemischt (und so auch
      // abgespielt), Ordner bleiben zum Wiederfinden nach Name geordnet
      return [...dirs.sort(byName), ...files.sort((a, b) => shuffleRank(a) - shuffleRank(b) || byName(a, b))];
    } else {
      cmp = byName;
    }
    const dirCmp = sortDesc ? (a, b) => cmp(b, a) : cmp;
    return [...dirs.sort(dirCmp), ...files.sort(dirCmp)];
  }

  /** Anzeigetext rechts in der Zeile: bevorzugt die Laenge, sonst die Groesse. */
  function trackMeta(entry) {
    return formatDuration(entry.duration) || formatSize(entry.size);
  }

  function formatSize(bytes) {
    if (!bytes || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return mb.toFixed(1).replace('.', ',') + ' MB';
    return Math.round(bytes / 1024) + ' KB';
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ------------------------------------------------------------------
  // Offline-Speicherung eines Ordners.
  //
  // Die Aufnahmen werden in einen eigenen Cache der PWA gelegt (Cache API).
  // Sie liegen damit NICHT als mp3-Datei im Dateisystem/Download-Ordner des
  // Geraets, sondern nur innerhalb der App - der Service Worker liefert sie
  // von dort aus, wenn keine Verbindung besteht. Beim Abmelden bzw. ueber den
  // Knopf lassen sie sich wieder entfernen.
  // ------------------------------------------------------------------
  const OFFLINE_AUDIO_CACHE = 'audioarchive-offline-audio';
  const offlineSupported = 'caches' in window;
  let offlineBusy = false;

  function streamUrlFor(path, source) {
    return AudioArchive.streamUrl(path, source);
  }

  /** Zaehlt, wie viele Dateien dieses Ordners bereits offline vorliegen. */
  async function countOfflineFiles(files) {
    if (!offlineSupported || files.length === 0) return 0;
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      const results = await Promise.all(
        files.map((f) => cache.match(streamUrlFor(f.path, f.source)).then((r) => !!r))
      );
      return results.filter(Boolean).length;
    } catch (err) {
      return 0;
    }
  }

  async function refreshOfflineBar() {
    const files = currentEntries.filter((e) => e.type === 'file');

    if (!features.offline || !offlineSupported || files.length === 0 || offlineBusy) {
      if (!offlineBusy) offlineBar.hidden = true;
      return;
    }

    // Ohne Verbindung laesst sich nichts nachladen - nur das Entfernen
    // gespeicherter Aufnahmen bleibt sinnvoll.
    if (offlineMode && view.path === '') {
      offlineBar.hidden = true;
      return;
    }

    offlineBar.hidden = false;
    const stored = await countOfflineFiles(files);
    const allStored = stored === files.length;

    offlineBtn.textContent = allStored
      ? 'Offline-Aufnahmen entfernen'
      : 'Diesen Ordner offline verfügbar machen';
    offlineBtn.classList.toggle('is-stored', allStored);
    offlineBtn.disabled = false;

    offlineInfo.textContent = stored === 0
      ? ''
      : `${stored} von ${files.length} offline verfügbar`;
  }

  /** Adresse der Ordnerliste - wird zusammen mit den Dateien gespeichert. */
  function listUrlFor(path, source) {
    return AudioArchive.listUrl(path, source);
  }

  /**
   * Legt die Ordnerliste mit in den Offline-Speicher.
   *
   * Kuenstler, Album und Spieldauer stehen NUR in dieser Antwort - die
   * Audiodateien selbst enthalten sie nicht in einer Form, die die App ohne
   * Server auslesen koennte. Ohne diesen Schritt saehe man ohne Verbindung
   * nur die Dateinamen.
   */
  async function storeFolderListing(path, source) {
    try {
      const cache = await caches.open(OFFLINE_AUDIO_CACHE);
      const url = listUrlFor(path, source);
      const res = await fetch(url, { credentials: 'same-origin' });
      if (res.ok) await cache.put(url, res);
    } catch (err) {
      // Nicht kritisch: Dann greift ersatzweise das lokale Verzeichnis.
    }
  }

  async function downloadFolderOffline(files, source, path) {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE);
    let done = 0;
    let failed = 0;
    const saved = [];

    /*
     * Ab 0.18.3: Ordnerliste ZUERST ablegen und das Verzeichnis nach JEDER
     * gespeicherten Datei fortschreiben. Vorher geschah beides erst nach
     * der letzten Datei - brach das Speichern ab (App geschlossen,
     * Verbindung weg), fehlte der Ordner offline ganz, obwohl schon
     * Aufnahmen auf dem Geraet lagen.
     */
    await storeFolderListing(path, source);

    for (const file of files) {
      const url = streamUrlFor(file.path, file.source);
      try {
        if (await cache.match(url)) {
          done++;
          saved.push(file);
          continue;
        }

        // Bewusst ohne Range-Header anfordern, damit die VOLLSTAENDIGE Datei
        // als 200-Antwort im Cache landet (Teilantworten mit 206 lassen sich
        // nicht speichern). Der Service Worker schneidet spaeter selbst die
        // angeforderten Bereiche heraus.
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) { failed++; continue; }
        await cache.put(url, res);
        done++;
        saved.push(file);
        setOfflineFolder(source, path, saved.slice());
      } catch (err) {
        failed++;
      }
      offlineInfo.textContent = `Wird gespeichert … ${done + failed} von ${files.length}`;
    }
    if (saved.length > 0) setOfflineFolder(source, path, saved.slice());

    // Cover mitspeichern (ab 0.14) - mehrere Titel teilen sich oft eines
    // (cover.jpg im Ordner), deshalb jede Adresse nur einmal. Fehlt eines,
    // zeigt der Player offline eben das App-Symbol.
    const covers = new Set(files.filter((f) => f.cover)
      .map((f) => AudioArchive.coverUrl(f.path, f.source, f.cover)));
    for (const url of covers) {
      try {
        if (await cache.match(url)) continue;
        const res = await fetch(url, { credentials: 'same-origin' });
        if (res.ok) await cache.put(url, res);
      } catch (err) { /* nicht kritisch */ }
    }

    return { done, failed };
  }

  async function removeFolderOffline(files) {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE);
    for (const file of files) {
      await cache.delete(streamUrlFor(file.path, file.source));
      if (file.cover) await cache.delete(AudioArchive.coverUrl(file.path, file.source, file.cover));
    }
    // Die mitgespeicherte Ordnerliste ebenfalls entfernen
    await cache.delete(listUrlFor(view.path, view.source));
  }

  /**
   * Fragt eine Offline-PIN ab und legt ihren Pruefwert lokal ab.
   *
   * Warum ueberhaupt eine PIN? Angemeldete Nextcloud-Nutzer haben kein
   * App-Passwort, und ihre Nextcloud-Anmeldung laesst sich ohne Verbindung
   * nicht pruefen - das Kontopasswort darf dafuer keinesfalls lokal liegen.
   * Die PIN schuetzt deshalb ausschliesslich den Zugriff auf die bereits
   * heruntergeladenen Aufnahmen am Geraet. Gespeichert wird wie beim
   * oeffentlichen Passwort nur ein gesalzener Pruefwert, nie die PIN selbst.
   */
  function askOfflinePin() {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'offline-pin';
      box.innerHTML = `
        <p>Lege eine PIN fest. Sie wird abgefragt, wenn du die gespeicherten
        Aufnahmen ohne Internetverbindung hörst.</p>
        <input type="password" id="offline-pin-input" inputmode="numeric"
               autocomplete="new-password" placeholder="PIN">
        <div class="offline-pin-actions">
          <button type="button" id="offline-pin-ok">Übernehmen</button>
          <button type="button" id="offline-pin-cancel">Abbrechen</button>
        </div>
        <p class="offline-pin-error" id="offline-pin-error" hidden></p>
      `;
      offlineBar.after(box);

      const input = box.querySelector('#offline-pin-input');
      const error = box.querySelector('#offline-pin-error');
      input.focus();

      const finish = (value) => { box.remove(); resolve(value); };

      box.querySelector('#offline-pin-ok').addEventListener('click', () => {
        const value = input.value.trim();
        if (value.length < 4) {
          error.textContent = 'Bitte mindestens vier Zeichen eingeben.';
          error.hidden = false;
          return;
        }
        finish(value);
      });

      box.querySelector('#offline-pin-cancel').addEventListener('click', () => finish(null));
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') box.querySelector('#offline-pin-ok').click();
      });
    });
  }

  offlineBtn.addEventListener('click', async () => {
    const files = currentEntries.filter((e) => e.type === 'file');
    if (files.length === 0 || offlineBusy) return;

    const removing = offlineBtn.classList.contains('is-stored');
    // Ordner festhalten (ab 1.16.1): Waehrend des Speicherns darf man
    // weiterblaettern - vorher galt der Abschluss dann dem falschen Ordner
    const { source: folderSource, path: folderPath } = view;

    /*
     * Vor dem ersten Speichern sicherstellen, dass ueberhaupt eine
     * Offline-Anmeldung moeglich ist. Ohne sie waeren die Aufnahmen zwar
     * gespeichert, aber ohne Verbindung nicht erreichbar.
     */
    // Ab 0.39.0 (Vikunja #53) ohne PIN, wenn offline ohne Passwort geoeffnet wird
    if (!removing && !storedAuth() && !AudioArchive.openAccess && !AudioArchive.offlineOpen) {
      const pin = await askOfflinePin();
      if (pin === null) return;
      await rememberPasswordForOffline(pin);
    }

    offlineBusy = true;
    offlineBtn.disabled = true;

    try {
      if (removing) {
        offlineInfo.textContent = 'Wird entfernt …';
        await removeFolderOffline(files);
        // Auch aus dem Verzeichnis nehmen, sonst bliebe der Ordner offline
        // sichtbar, obwohl seine Aufnahmen geloescht sind.
        removeOfflineFolder(folderSource, folderPath);
        offlineInfo.textContent = 'Offline-Aufnahmen entfernt.';
      } else {
        offlineInfo.textContent = `Wird gespeichert … 0 von ${files.length}`;
        const { done, failed } = await downloadFolderOffline(files, folderSource, folderPath);

        /*
         * Entscheidend: Die Dateiliste MIT allen Angaben ins Verzeichnis
         * schreiben. Im Audio-Speicher liegen nur die Aufnahmen selbst -
         * Kuenstler, Album und Spieldauer stehen ausschliesslich hier.
         * Ohne diesen Schritt muss die App ohne Verbindung alles aus den
         * Dateinamen rekonstruieren, und genau diese Angaben fehlen dann.
         */
        if (done > 0) {
          /*
           * Ab 0.18.3 schreibt downloadFolderOffline() beides schon
           * unterwegs; hier nur noch die frische Ordnerliste.
           *
           * Zwei Ablagen mit Absicht:
           *   - die Antwort des Servers im Offline-Speicher (vollstaendig,
           *     ueberlebt das Loeschen der Browserdaten nicht, wohl aber
           *     einen leeren localStorage)
           *   - dieselben Angaben im lokalen Verzeichnis (Grundlage fuer die
           *     Ordneransicht ohne Verbindung)
           * Kuenstler, Album und Spieldauer stehen NUR hier - die
           * Audiodateien selbst liefern sie der App nicht.
           */
          await storeFolderListing(folderPath, folderSource);
        }

        offlineInfo.textContent = failed === 0
          ? `${done} Aufnahmen offline verfügbar.`
          : `${done} gespeichert, ${failed} fehlgeschlagen.`;
      }
    } catch (err) {
      offlineInfo.textContent = 'Offline-Speichern fehlgeschlagen.';
    } finally {
      offlineBusy = false;
      offlineBtn.disabled = false;
      Player.refreshOffline();
      // Beschriftung/Zaehler frisch bestimmen, Statustext dabei kurz stehen lassen
      const message = offlineInfo.textContent;
      await refreshOfflineBar();
      if (message && view.source === folderSource && view.path === folderPath) offlineInfo.textContent = message;
    }
  });

  // ------------------------------------------------------------------
  // Aktive Zeile aktualisieren, OHNE die ganze Liste neu aufzubauen -
  // das hält das Scrollen flüssig (kein Neuaufbau aller DOM-Knoten, keine
  // erneute Ein-Animation) und verhindert Ruckler beim Titelwechsel.
  // ------------------------------------------------------------------
  function updateActiveRow() {
    const currentKey = Player.getCurrentKey();
    const playing = Player.isPlaying();

    listContainer.querySelectorAll('.explorer-row[data-key]').forEach((row) => {
      const isActive = row.dataset.key === currentKey;
      const wasActive = row.classList.contains('active');

      // Zeile pausiert/läuft: steuert nur die Animation der Equalizer-Balken
      row.classList.toggle('paused', isActive && !playing);

      const entry = currentEntries.find((e) => e.key === row.dataset.key);
      const metaEl = row.querySelector('.explorer-row-meta');

      // Erst beim Abspielen erkannt, dass der Browser die Datei nicht
      // dekodieren kann (ab 0.21.0): Zeile nachtraeglich blass stellen
      const support = entry ? Player.formatSupport(entry) : { playable: true, hint: '' };
      if (row.classList.contains('is-unsupported') === support.playable) {
        row.classList.toggle('is-unsupported', !support.playable);
        row.title = support.hint;
        if (metaEl && entry) metaEl.textContent = rowMeta(entry, isActive);
      }

      if (isActive === wasActive) return; // Icon/Text müssen nicht neu gesetzt werden

      row.classList.toggle('active', isActive);

      const iconEl = row.querySelector('.explorer-row-icon');

      if (iconEl) iconEl.innerHTML = isActive && support.playable ? playingIcon() : fileIcon();
      if (metaEl) {
        metaEl.textContent = entry ? rowMeta(entry, isActive) : '';
      }
    });
  }

  // Titelwechsel (Autoplay, Sperrbildschirm-"Nächster Titel") und
  // Play/Pause spiegeln sich beide in der Liste wider.
  Player.onTrackChange((...args) => {
    if (resumeApi) resumeApi.hide();
    updateActiveRow(...args);
    markPlayingFolders();
  });
  Player.onPlayStateChange(updateActiveRow);

  // Ordner der laufenden Aufnahme im Player (ab 1.1.0): Name wie in der
  // Liste; ganz oben in einer Quelle deren Name. Antippen oeffnet ihn.
  function folderOfTrack(track) {
    const path = String(track.path || '');
    return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  }
  Player.setFolderLabeler((track) => {
    const dir = folderOfTrack(track);
    return dir ? prettyFolderName(dir.split('/').pop(), track.source || view.source, dir) : sourceLabel(track.source || view.source);
  });
  // Titel im Player ohne Titel aus der Datei: Name nach den Mustern (ab 1.2.0)
  Player.setNameFormatter((track) => fileLabel(track, track.source || view.source));
  Player.onOpenFolder((track) => {
    navigate(folderOfTrack(track), track.source || view.source);
  });

  // ------------------------------------------------------------------
  // "Danach naechster Ordner" (ab 0.15)
  //
  // Ist ein Ordner fertig, sucht der Server den naechsten Ordner mit
  // Aufnahmen in Baum-Reihenfolge (erst Unterordner, dann daneben, dann eine
  // Ebene hoeher). Ohne Verbindung geht es nur durch die offline
  // gespeicherten Ordner, in derselben Reihenfolge.
  // Zeigt die Liste gerade den fertigen Ordner, wandert sie mit.
  // ------------------------------------------------------------------
  /** Pfade in Baum-Reihenfolge vergleichen (Abschnitt fuer Abschnitt, 2 vor 10). */
  function compareTreePaths(a, b) {
    const pa = a === '' ? [] : a.split('/');
    const pb = b === '' ? [] : b.split('/');
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      const c = pa[i].localeCompare(pb[i], 'de', { numeric: true, sensitivity: 'base' });
      if (c !== 0) return c;
    }
    return pa.length - pb.length;
  }

  async function findNextFolder(source, folder) {
    if (offlineMode) {
      const saved = Object.keys(offlineIndexFor(source))
        .filter((p) => (offlineIndexFor(source)[p].entries || []).some((e) => e.type === 'file'))
        .sort(compareTreePaths);
      return saved.find((p) => compareTreePaths(p, folder) > 0) ?? null;
    }
    const res = await fetch(AudioArchive.nextFolderUrl(folder, source), { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.path === 'string' ? data.path : null;
  }

  async function filesOfFolder(source, path) {
    if (offlineMode) {
      const entries = (await offlineEntriesFromCache(path, source)) || offlineEntriesFor(path, source);
      return tagEntries(entries, source).filter((e) => e.type === 'file');
    }
    const res = await fetch(AudioArchive.listUrl(path, source), { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return tagEntries(data.entries || [], source).filter((e) => e.type === 'file');
  }

  Player.onQueueEnd(async ({ source, folder }) => {
    // Bis zu einigen Ordner weit suchen, falls einer leer zurueckkommt
    let current = folder;
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await findNextFolder(source, current);
      if (next === null) return null;
      const tracks = await filesOfFolder(source, next);
      if (tracks.length > 0) {
        return {
          tracks,
          label: next === '' ? sourceLabel(source) : prettyPath(next),
          /*
           * Erst beim tatsaechlichen Wechsel aufgerufen - gesucht wird schon
           * waehrend des letzten Titels. Die Liste wandert nur mit, wenn sie
           * dann noch den fertigen Ordner zeigt.
           */
          onStart: () => {
            if (!mainScreen.hidden && view.source === source && view.path === folder) {
              loadLibrary(next, source);
            }
          },
        };
      }
      current = next;
    }
    return null;
  });

  // ------------------------------------------------------------------
  // Ordnerbaum in der Seitenleiste (nur angemeldet)
  //
  // Zwei Wurzeln: der gemeinsame Ordner des Administrators (falls
  // eingerichtet) und die eigenen Dateien. Unterordner werden erst beim
  // Aufklappen geladen - die eigenen Dateien koennen sehr umfangreich sein.
  // Ohne Verbindung baut sich der Baum aus den offline gespeicherten
  // Ordnern auf.
  // ------------------------------------------------------------------
  const Tree = (() => {
    const enabled = AudioArchive.loggedIn && !AudioArchive.isPublic();
    const sidebar = document.getElementById('sidebar');
    const treeEl = document.getElementById('tree');
    const toggleBtn = document.getElementById('sidebar-toggle');
    const backdrop = document.getElementById('sidebar-backdrop');
    const root = document.getElementById('audioarchive');

    /** Knoten je Kennung "quelle|pfad": { li, item, toggle, children, loaded, expanded } */
    const nodes = new Map();
    let selectedKey = null;
    let built = false;
    // Wird erfuellt, sobald "Mit mir geteilt" aufgebaut ist
    let incomingReady = Promise.resolve();

    const key = (source, path) => source + '|' + path;
    // Vom Nutzer ausgeblendet (ab 1.16.0) - gilt nur hier im Baum
    const isHidden = (source, path) => AudioArchive.hiddenFolders.has(key(source, path));

    const folderSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
    const homeSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z"/></svg>';
    const sharedSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-1 13.5v-9l6 4.5z"/></svg>';
    const peopleSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm7 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 13c-3.3 0-7 1.7-7 4v3h14v-3c0-2.3-3.7-4-7-4zm7 0c-.5 0-1 0-1.5.1 1.5 1 2.5 2.3 2.5 3.9v3h5v-3c0-2.2-3.4-4-6-4z"/></svg>';
    const linkSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';
    const chevronSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';

    function isNarrow() {
      return window.matchMedia('(max-width: 1023px)').matches;
    }

    function setOpen(open) {
      root.classList.toggle('aa-sidebar-open', open);
      backdrop.hidden = !open;
      toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    /** Unterordner laden - online vom Server, offline aus dem Verzeichnis. */
    async function fetchChildren(source, path) {
      if (offlineMode) {
        return offlineEntriesFor(path, source)
          .filter((e) => e.type === 'dir')
          .map((d) => ({
            name: d.name,
            path: d.path,
            hasChildren: offlineEntriesFor(d.path, source).some((e) => e.type === 'dir'),
          }));
      }
      const res = await fetch(AudioArchive.treeUrl(path, source), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('tree');
      const data = await res.json();
      return Array.isArray(data.dirs) ? data.dirs : [];
    }

    /**
     * @param {object} [opts] onSelect: eigener Klick statt Ordnerwechsel
     *                        (Freigaben), loader: eigene Kinder
     */
    function createNode(source, path, label, hasChildren, icon, isRoot, opts = {}) {
      const li = document.createElement('li');
      li.setAttribute('role', 'treeitem');
      if (isRoot) li.className = 'tree-root';

      const item = document.createElement('div');
      item.className = 'tree-item';

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'tree-toggle' + (hasChildren ? '' : ' is-empty');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Aufklappen');
      toggle.innerHTML = chevronSvg;

      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'tree-label';
      labelBtn.innerHTML = `<span class="tree-icon">${icon}</span><span class="tree-label-text"></span>`;
      labelBtn.querySelector('.tree-label-text').textContent = label;
      labelBtn.title = label;

      item.append(toggle, labelBtn);
      // Teilen direkt aus dem Baum (ab 1.14.0)
      const giveBtn = Shares.giveButton(source, path, 'tree-give', () => {
        if (isNarrow()) setOpen(false);
      });
      if (giveBtn) item.appendChild(giveBtn);
      li.appendChild(item);
      // Fuer die Markierung des Ordners mit der laufenden Aufnahme (ab 1.2.2)
      if (typeof source === 'string' && typeof path === 'string') {
        item.dataset.treeSource = source;
        item.dataset.treePath = path;
        if (containsPlaying(playingFolder(), source, path)) item.classList.add('has-playing');
      }

      const children = document.createElement('ul');
      children.setAttribute('role', 'group');
      children.hidden = true;
      li.appendChild(children);

      const node = { li, item, toggle, children, loaded: false, expanded: false, source, path, loader: opts.loader };
      nodes.set(key(source, path), node);

      toggle.addEventListener('click', () => (node.expanded ? collapse(node) : expand(node)));
      labelBtn.addEventListener('click', () => {
        if (isNarrow()) setOpen(false);
        if (opts.onSelect) {
          opts.onSelect();
          if (!node.expanded && hasChildren) expand(node);
          return;
        }
        if (key(view.source, view.path) !== key(source, path)) {
          navigate(path, source);
        } else {
          // Derselbe Ordner: Uebersicht bzw. Favoriten verlassen (ab 1.14.0)
          Shares.closeOverview();
          if (favApi && favApi.active()) favApi.close(true);
        }
        if (!node.expanded && hasChildren) expand(node);
      });

      return node;
    }

    function expand(node) {
      node.expanded = true;
      node.toggle.setAttribute('aria-expanded', 'true');
      node.children.hidden = false;
      if (node.loaded) return Promise.resolve();
      // Laeuft das Laden schon (z.B. Aufbau und Auswahl gleichzeitig), auf
      // denselben Vorgang warten statt die Kinder doppelt anzulegen
      if (!node.loading) {
        node.loading = loadChildren(node).finally(() => { node.loading = null; });
      }
      return node.loading;
    }

    async function loadChildren(node) {
      node.children.innerHTML = '<li class="tree-status">Wird geladen …</li>';
      if (node.loader) {
        try {
          await node.loader(node);
          node.loaded = true;
        } catch (err) {
          node.children.innerHTML = '<li class="tree-status">Nicht erreichbar</li>';
        }
        return;
      }
      try {
        const dirs = (await fetchChildren(node.source, node.path)).filter((d) => !isHidden(node.source, d.path));
        seedNames(dirs.map((d) => ({ type: 'dir', name: d.name, path: d.path })), node.source);
        node.children.innerHTML = '';
        dirs.forEach((dir) => {
          const child = createNode(node.source, dir.path, prettyFolderName(dir.name, node.source, dir.path), dir.hasChildren, folderSvg, false);
          node.children.appendChild(child.li);
        });
        node.loaded = true;
        if (dirs.length === 0) node.toggle.classList.add('is-empty');
        markSelected();
      } catch (err) {
        node.children.innerHTML = '<li class="tree-status">Nicht erreichbar</li>';
      }
    }

    function collapse(node) {
      node.expanded = false;
      node.toggle.setAttribute('aria-expanded', 'false');
      node.children.hidden = true;
    }

    // "Meine Freigaben" geoeffnet: statt des Ordners diesen Eintrag markieren
    let overviewOpen = false;

    function markSelected() {
      const active = overviewOpen ? key('shares', '') : selectedKey;
      nodes.forEach((node, k) => node.item.classList.toggle('is-active', k === active));
    }

    /** Oberste Bereiche (ohne "Mit mir geteilt"). */
    function rootSources() {
      const roots = [];
      if (offlineMode) {
        // Ohne Verbindung nur Quellen, fuer die etwas gespeichert ist
        const available = offlineSources();
        if (available.has('shared')) roots.push('shared');
        AudioArchive.extraSources.forEach((s) => { if (available.has(s.id)) roots.push(s.id); });
        if (available.has('home')) roots.push('home');
      } else {
        if (AudioArchive.hasShared) roots.push('shared');
        // Weitere Quellen des Administrators (ab 0.32.0, Vikunja #8) - je ein eigener Eintrag
        AudioArchive.extraSources.forEach((s) => roots.push(s.id));
        roots.push('home');
      }
      return roots;
    }

    function build() {
      treeEl.innerHTML = '';
      nodes.clear();

      rootSources().filter((source) => !isHidden(source, '')).forEach((source) => {
        const node = createNode(source, '', sourceLabel(source), true,
          source === 'home' ? homeSvg : sharedSvg, true);
        treeEl.appendChild(node.li);
        expand(node);
      });

      // Mit mir geteilt (ab 0.13) - erscheint nur, wenn es etwas gibt
      const incomingSlot = document.createElement('li');
      incomingSlot.hidden = true;
      treeEl.appendChild(incomingSlot);
      incomingReady = Incoming.load().then((list) => {
        const shares = (offlineMode
          ? list.filter((share) => offlineSources().has('in:' + share.id))
          : list).filter((share) => !isHidden('in:' + share.id, ''));
        if (shares.length === 0 || isHidden('incoming', '')) {
          incomingSlot.remove();
          return;
        }
        const group = createNode('incoming', '', 'Mit mir geteilt', true, peopleSvg, true, {
          onSelect: () => {},
          loader: async (node) => {
            node.children.innerHTML = '';
            shares.forEach((share) => {
              const child = createNode('in:' + share.id, '', share.label, true, sharedSvg, false);
              child.li.title = 'Geteilt von ' + share.creatorName;
              node.children.appendChild(child.li);
            });
          },
        });
        incomingSlot.replaceWith(group.li);
        return expand(group);
      }).then(() => {
        markSelected();
        // Namen und Aussehen sind jetzt bekannt
        if (AudioArchive.isIncoming(view.source)) {
          Incoming.applyLookFor(view.source);
          renderBreadcrumb();
        }
      }).catch(() => incomingSlot.remove());

      // Eigene Freigaben - nur mit Verbindung, sie sind nicht offline gespeichert
      if (AudioArchive.canShare && !offlineMode) {
        const sharesNode = createNode('shares', '', 'Meine Freigaben', true, linkSvg, true, {
          loader: loadShareItems,
          onSelect: () => Shares.openOverview(),
        });
        treeEl.appendChild(sharesNode.li);
      }
      // Favoriten ganz unten (ab 0.24.0, Wunsch: "Favoritenordner nach unten")
      if (favApi && favApi.enabled()) {
        const favNode = createNode('favorites', '', 'Favoriten', false, starSvg(true), true, {
          onSelect: () => favApi.open(),
        });
        treeEl.appendChild(favNode.li);
      }
      built = true;
    }

    /** Kinder von "Meine Freigaben": eine Zeile je Freigabe. */
    async function loadShareItems(node) {
      // Nach Namen, Abgelaufenes ans Ende (ab 1.14.0; vorher nach Anlagedatum)
      const shares = Shares.sortShares(await Shares.fetchOwn(), 'name');
      node.children.innerHTML = '';
      if (shares.length === 0) {
        node.children.innerHTML = '<li class="tree-status">Noch keine Freigaben</li>';
        return;
      }
      shares.forEach((share) => {
        const label = Shares.nameOf(share);
        const child = createNode('share', String(share.id), label, false,
          share.kind === 'internal' ? peopleSvg : linkSvg, false, {
          onSelect: () => Shares.openFromList(share),
        });
        if (share.expired || share.missing) child.item.classList.add('is-inactive');
        node.children.appendChild(child.li);
      });
    }

    return {
      /** Alle Bereiche und Unterordner fuer die Auswahl in der Darstellung (ab 1.16.0). */
      async choices() {
        const shares = await Incoming.load().catch(() => []);
        const list = rootSources().map((source) => ({ source, path: '', label: sourceLabel(source), hasChildren: true }));
        if (shares.length) {
          list.push({
            source: 'incoming', path: '', label: 'Mit mir geteilt', hasChildren: true,
            children: shares.map((s) => ({ source: 'in:' + s.id, path: '', label: s.label, hasChildren: true })),
          });
        }
        return list;
      },
      async subfolders(source, path) {
        const dirs = await fetchChildren(source, path);
        seedNames(dirs.map((d) => ({ type: 'dir', name: d.name, path: d.path })), source);
        return dirs.map((d) => ({ source, path: d.path, label: prettyFolderName(d.name, source, d.path), hasChildren: d.hasChildren }));
      },

      init() {
        if (!enabled) return;
        sidebar.hidden = false;
        toggleBtn.hidden = false;
        // "Zu Nextcloud" (ab 0.21.1): vor allem in der installierten App
        // gibt es sonst keinen Weg zur uebrigen Nextcloud
        const ncLink = document.getElementById('nextcloud-link');
        if (ncLink && AudioArchive.nextcloudUrl) {
          ncLink.href = AudioArchive.nextcloudUrl;
          ncLink.hidden = false;
        }
        toggleBtn.addEventListener('click', () => setOpen(!root.classList.contains('aa-sidebar-open')));
        backdrop.addEventListener('click', () => setOpen(false));
        build();
      },

      /**
       * Angezeigte Ordnernamen neu berechnen (Live-Vorschau, ab 1.5.0).
       * Nur Ordner: Bei den Zeilen unter "Meine Freigaben" ('share') steht im
       * Pfad die Nummer der Freigabe - sie erschien sonst als Name (1.19.1).
       */
      relabel() {
        nodes.forEach((node) => {
          if (!node.path || typeof node.source !== 'string' || ['shares', 'share', 'incoming'].includes(node.source)) return;
          const text = node.item.querySelector('.tree-label-text');
          if (!text) return;
          const label = prettyFolderName(node.path.split('/').pop(), node.source, node.path);
          text.textContent = label;
          text.parentNode.title = label;
        });
      },

      /** Uebersicht "Meine Freigaben" offen? Dann diesen Eintrag markieren (ab 1.14.0). */
      setOverview(open) {
        overviewOpen = open;
        markSelected();
      },

      /** "Meine Freigaben" neu laden (nach Anlegen/Loeschen). */
      refreshShares() {
        const node = nodes.get(key('shares', ''));
        if (!node) return;
        node.loaded = false;
        if (node.expanded) {
          node.expanded = false;
          expand(node);
        }
      },

      /** Nach dem Wechsel in den Offline-Betrieb neu aufbauen. */
      rebuild() {
        if (!enabled || !built) return;
        build();
        if (selectedKey) {
          const [source, ...rest] = selectedKey.split('|');
          this.select(source, rest.join('|'));
        }
      },

      /**
       * Markiert den geoeffneten Ordner und klappt seine Vorfahren auf,
       * damit er im Baum sichtbar ist.
       */
      async select(source, path) {
        if (!enabled) return;
        selectedKey = key(source, path);
        markSelected();

        const segments = path === '' ? [] : path.split('/');
        let current = '';
        if (AudioArchive.isIncoming(source)) await incomingReady;
        const rootNode = nodes.get(key(source, ''));
        if (rootNode && !rootNode.expanded) await expand(rootNode);

        for (const segment of segments.slice(0, -1)) {
          current = current === '' ? segment : current + '/' + segment;
          const node = nodes.get(key(source, current));
          if (!node) break;
          if (!node.expanded || !node.loaded) await expand(node);
        }

        markSelected();
        const active = nodes.get(selectedKey);
        if (active && !isNarrow()) active.item.scrollIntoView({ block: 'nearest' });
      },
    };
  })();

  // ------------------------------------------------------------------
  // Freigaben: Ordner samt Unterordnern ueber einen eigenen Link teilen
  //
  // Jede Freigabe hat eigene Einstellungen wie der Administrator-Link:
  // Passwort (optional), Ablaufdatum, Offline/Download, Aussehen,
  // Hintergrundbild, Beta-Hinweis. Verwaltet wird hier in der App - ueber
  // den Knopf ueber der Liste oder "Meine Freigaben" im Ordnerbaum.
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // Leiste ueber einem mit mir geteilten Ordner (ab 0.13): wer ihn geteilt
  // hat, und die Wahl, ob sein Aussehen gelten soll
  // ------------------------------------------------------------------
  const IncomingBar = (() => {
    const bar = document.getElementById('incoming-bar');
    const info = document.getElementById('incoming-info');
    const toggle = document.getElementById('incoming-design');
    const toggleWrap = document.getElementById('incoming-design-wrap');

    if (toggle) {
      toggle.addEventListener('change', async () => {
        toggle.disabled = true;
        try {
          await Incoming.setUseShareDesign(view.source, toggle.checked);
        } catch (err) {
          toggle.checked = !toggle.checked;
        } finally {
          toggle.disabled = false;
        }
      });
    }

    return {
      update() {
        if (!bar) return;
        const share = Incoming.get(view.source);
        if (!share) {
          bar.hidden = true;
          return;
        }
        info.textContent = 'Geteilt von ' + share.creatorName
          + (share.expires ? ' · bis ' + share.expires.split('-').reverse().join('.') : '');
        // Die Wahl gibt es nur, wenn der Teilende ein Aussehen festgelegt
        // hat - und nur mit Verbindung, sie wird auf dem Server gespeichert
        toggleWrap.hidden = !share.hasLook || offlineMode;
        toggle.checked = share.useShareDesign !== false;
        bar.hidden = false;
      },
    };
  })();

  const Shares = (() => {
    const enabled = AudioArchive.canShare && !AudioArchive.isPublic();
    const actions = document.getElementById('folder-actions');
    const shareBtn = document.getElementById('folder-teilen-btn');
    const zipBtn = document.getElementById('zip-btn');
    const panel = document.getElementById('teilen-panel');

    // Nach dem Oeffnen aus "Meine Freigaben": diese Freigabe in der Liste hervorheben,
    // sobald ihr Ordner geladen ist
    let pendingShareId = null;
    let pendingEdit = false; // danach gleich das Formular (Uebersicht, ab 1.14.0)
    let current = []; // Freigaben des geoeffneten Ordners

    function folderName() {
      return view.path === '' ? sourceLabel(view.source) : prettyFolderName(view.path.split('/').pop(), view.source, view.path);
    }

    async function request(url, options = {}) {
      const res = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers: { requesttoken: AudioArchive.requestToken, ...(options.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || (res.status === 412
          ? 'Sitzung abgelaufen – bitte die Seite neu laden.'
          : 'Aktion fehlgeschlagen.'));
      }
      return data;
    }

    function sharesUrl(query) {
      return AudioArchive.api('shares') + (query ? '?' + query : '');
    }

    async function fetchOwn() {
      const data = await request(sharesUrl(''));
      const list = data.shares || [];
      sharedKeys = new Set(list.filter((s) => !s.expired && !s.missing).map((s) => {
        const t = targetOf(s);
        return t.source + '|' + t.path;
      }));
      markShared();
      return list;
    }

    // ---------- Teilen-Symbol in Liste und Baum (ab 1.14.0) ----------
    let sharedKeys = new Set();
    let openSeq = 0;
    const giveSvg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'
      + '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>'
      + '<line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>';

    /** Wo die App den Ordner einer Freigabe oeffnet. */
    function targetOf(share) {
      // Weitergeteilt (ab 0.26.0): der Ordner liegt unter "Mit mir geteilt"
      if (share.via) return { source: 'in:' + share.via.id, path: share.via.path };
      const source = share.source === 'home' || AudioArchive.isExtra(share.source) ? share.source : 'shared';
      return { source, path: share.path };
    }

    /**
     * Darf dieser Ordner geteilt werden? Die eigenen Dateien als Ganzes
     * nicht; mit mir geteilte Ordner nur, wenn die Freigabe Weiterteilen
     * erlaubt (ab 0.26.0). Dieselben Regeln prueft der Server.
     */
    function canGive(source, path) {
      if (!enabled || offlineMode) return false;
      if (source === 'home') return path !== '';
      if (AudioArchive.isIncoming(source)) {
        const incoming = Incoming.get(source);
        return !!incoming && incoming.allowReshare === true;
      }
      return source === 'shared' || AudioArchive.isExtra(source);
    }

    function styleGive(btn) {
      const on = sharedKeys.has(btn.dataset.giveSource + '|' + btn.dataset.givePath);
      const text = on ? 'Geteilt – Freigaben ansehen' : 'Ordner teilen';
      btn.classList.toggle('is-on', on);
      btn.title = text;
      btn.setAttribute('aria-label', text);
    }

    function markShared() {
      document.querySelectorAll('#audioarchive [data-give-path]').forEach(styleGive);
    }

    /** Knopf fuer eine Zeile oder einen Baum-Eintrag; null, wenn Teilen dort nicht geht. */
    function giveButton(source, path, className, before) {
      if (!canGive(source, path)) return null;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = className;
      btn.dataset.giveSource = source;
      btn.dataset.givePath = path;
      btn.innerHTML = giveSvg;
      styleGive(btn);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (before) before();
        openFolderShares(source, path);
      });
      // Die Zeile reagiert selbst auf Enter/Leertaste
      btn.addEventListener('keydown', (ev) => ev.stopPropagation());
      return btn;
    }

    /** Ordner oeffnen und seine Freigaben zeigen. */
    async function openFolderShares(source, path, shareId = 0, edit = false) {
      const my = ++openSeq;
      pendingShareId = shareId;
      pendingEdit = edit;
      if (view.source === source && view.path === path
        && !(searchApi && searchApi.active()) && !(favApi && favApi.active())) {
        closeOverview();
        showPending();
        return;
      }
      await navigate(path, source);
      // Wechsel abgebrochen oder Ordner nicht erreichbar: nicht spaeter aufgehen
      if (my === openSeq) pendingShareId = null;
    }

    function showPending() {
      if (pendingShareId === null) return false;
      const id = pendingShareId;
      const edit = pendingEdit;
      pendingShareId = null;
      pendingEdit = false;
      openList(id).then(() => {
        const share = edit ? current.find((s) => s.id === id) : null;
        if (share && !panel.hidden) openForm(share, share.kind);
      });
      return true;
    }

    // ---------- Uebersicht "Meine Freigaben" (ab 1.14.0) ----------
    const overview = document.getElementById('freigaben-panel');
    const OVERVIEW_SORT_KEY = 'aa-freigaben-sort';

    function nameOf(share) {
      return share.settings.title || share.folderName || share.path || 'Freigabe';
    }

    function sortShares(list, mode) {
      const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), 'de', { numeric: true, sensitivity: 'base' });
      const inactive = (s) => (s.expired || s.missing ? 1 : 0);
      const compare = {
        name: byName,
        newest: (a, b) => (b.created || 0) - (a.created || 0) || byName(a, b),
        // Was zuerst ablaeuft, steht oben; unbegrenzte danach
        expires: (a, b) => (a.expires || '9999').localeCompare(b.expires || '9999') || byName(a, b),
      }[mode] || byName;
      return list.slice().sort((a, b) => inactive(a) - inactive(b) || compare(a, b));
    }

    function closeOverview() {
      if (!overview || overview.hidden) return;
      overview.hidden = true;
      overview.textContent = '';
      document.getElementById('audioarchive').classList.remove('aa-uebersicht');
      Tree.setOverview(false);
    }

    /**
     * Eigene Notiz einer Freigabe (ab 1.15.0): anzeigen, hinzufuegen,
     * aendern. Leer speichern entfernt sie.
     */
    const NOTE_MAX = 2000;
    const NOTE_PLACEHOLDER = 'z. B. an Familie Müller geschickt, für die Chorprobe im März';

    function noteInput(value) {
      const area = el('textarea', 'panel-input notiz-input');
      area.rows = 3;
      area.maxLength = NOTE_MAX;
      area.placeholder = NOTE_PLACEHOLDER;
      area.value = value || '';
      return area;
    }

    /**
     * chip: kleiner Zettel hinter dem Namen, einzeilig (ganzer Text beim
     * Darueberfahren); editor: Platz fuer das Eingabefeld unter der Zeile.
     */
    function noteUi(share) {
      const chip = el('button', 'notiz-chip');
      chip.type = 'button';
      const editor = el('div', 'notiz-editor');
      editor.hidden = true;

      function show() {
        const note = share.settings.note || '';
        editor.hidden = true;
        editor.textContent = '';
        chip.textContent = note ? '📝 ' + note : '+ 📝';
        chip.classList.toggle('is-leer', !note);
        chip.title = note ? note + '\n\n(Klicken zum Bearbeiten)' : 'Notiz hinzufügen';
        chip.setAttribute('aria-label', note ? 'Notiz: ' + note + ' – bearbeiten' : 'Notiz hinzufügen');
        chip.setAttribute('aria-expanded', 'false');
      }

      function write() {
        editor.textContent = '';
        const area = noteInput(share.settings.note);
        area.setAttribute('aria-label', 'Notiz zu „' + nameOf(share) + '“');
        const hint = el('span', 'panel-hint', 'Nur für dich sichtbar.');
        const row = el('div', 'panel-row');
        const done = () => {
          show();
          chip.focus();
        };
        const save = button('Speichern', 'panel-button--primary', async () => {
          save.disabled = true;
          try {
            const data = await request(AudioArchive.api('shares/' + share.id + '/note'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ note: area.value }),
            });
            share.settings.note = data.note;
            done();
          } catch (err) {
            hint.textContent = err.message;
            save.disabled = false;
          }
        });
        row.append(save, button('Abbrechen', '', done), hint);
        editor.append(area, row);
        editor.hidden = false;
        chip.setAttribute('aria-expanded', 'true');
        area.focus();
      }

      chip.addEventListener('click', () => (editor.hidden ? write() : show()));
      show();
      return { chip, editor };
    }

    /** Loeschen mit Rueckfrage; true, wenn geloescht. */
    async function removeShare(share) {
      const consequence = share.kind === 'internal'
        ? 'Die Personen sehen den Ordner danach nicht mehr.'
        : 'Der Link funktioniert danach nicht mehr.';
      if (!window.confirm('„' + nameOf(share) + '“ löschen? ' + consequence)) return false;
      await request(AudioArchive.api('shares/' + share.id + '/delete'), { method: 'POST' });
      return true;
    }

    async function openOverview() {
      if (!enabled || !overview) return;
      // Offenes Formular mit Aenderungen: erst nachfragen
      const guard = shareGuard ? shareGuard('shares', '') : null;
      if (guard && !(await guard)) return;
      close();
      if (searchApi && searchApi.active()) searchApi.clear();
      if (favApi && favApi.active()) favApi.close(true);
      document.getElementById('audioarchive').classList.add('aa-uebersicht');
      overview.hidden = false;
      overview.textContent = '';
      Tree.setOverview(true);

      const title = el('h2', 'panel-title', 'Meine Freigaben');
      const status = el('p', 'panel-hint', 'Freigaben werden geladen …');
      overview.append(title, status);
      let shares;
      try {
        shares = await fetchOwn();
      } catch (err) {
        status.textContent = err.message;
        overview.appendChild(button('Schließen', '', closeOverview));
        return;
      }
      if (overview.hidden) return;

      const isLink = (s) => s.kind !== 'internal';
      const FILTERS = [
        ['all', 'Alle', () => true],
        ['links', 'Links', isLink],
        ['people', 'Personen', (s) => !isLink(s)],
        ['ended', 'Abgelaufen', (s) => s.expired || s.missing],
      ];
      let filter = 'all';
      let sort = 'name';
      try {
        const saved = localStorage.getItem(OVERVIEW_SORT_KEY);
        if (['name', 'newest', 'expires'].includes(saved)) sort = saved;
      } catch (e) { /* nicht kritisch */ }

      const tools = el('div', 'panel-row freigaben-tools');
      const search = el('input', 'panel-input freigaben-search');
      search.type = 'search';
      search.placeholder = 'Name, Ordner, Person oder Notiz suchen …';
      search.setAttribute('aria-label', 'Freigaben durchsuchen');
      const sortSelectEl = el('select', 'panel-input freigaben-sort');
      sortSelectEl.setAttribute('aria-label', 'Sortierung');
      [['name', 'Name (A–Z)'], ['newest', 'Neueste zuerst'], ['expires', 'Ablaufdatum']].forEach(([v, label]) => {
        const o = el('option', '', label);
        o.value = v;
        sortSelectEl.appendChild(o);
      });
      sortSelectEl.value = sort;
      tools.append(search, sortSelectEl);
      const tabs = el('div', 'panel-tabs freigaben-filter');
      const listEl = el('div', 'freigaben-list');
      overview.append(tabs, tools, listEl);

      const whereOf = (share) => {
        const t = targetOf(share);
        return sourceLabel(t.source) + (t.path ? ' › ' + t.path.split('/').join(' › ') : '');
      };

      function renderTabs() {
        tabs.textContent = '';
        FILTERS.forEach(([id, label, test]) => {
          const count = shares.filter(test).length;
          if (id === 'ended' && count === 0) {
            if (filter === 'ended') filter = 'all';
            return;
          }
          const t = el('button', 'panel-tab', label + ' (' + count + ')');
          t.type = 'button';
          t.dataset.filter = id;
          t.setAttribute('aria-pressed', 'false');
          t.addEventListener('click', () => {
            filter = id;
            render();
          });
          tabs.appendChild(t);
        });
      }

      function render() {
        renderTabs();
        tabs.querySelectorAll('.panel-tab').forEach((t) => {
          t.classList.toggle('is-active', t.dataset.filter === filter);
          t.setAttribute('aria-pressed', t.dataset.filter === filter ? 'true' : 'false');
        });
        tools.hidden = shares.length === 0;
        tabs.hidden = shares.length === 0;
        const q = search.value.trim().toLowerCase();
        const test = FILTERS.find((f) => f[0] === filter)[2];
        const hits = sortShares(shares.filter((s) => test(s)
          && (nameOf(s) + ' ' + whereOf(s) + ' ' + describe(s) + ' ' + (s.slug || '') + ' ' + (s.settings.note || '')).toLowerCase().includes(q)), sort);
        listEl.textContent = '';
        status.hidden = hits.length > 0;
        if (shares.length === 0) {
          status.textContent = 'Noch keine Freigaben. Einen Ordner öffnen und auf „Diesen Ordner teilen“ tippen.';
        } else if (hits.length === 0) {
          status.textContent = 'Keine passende Freigabe gefunden.';
        }
        hits.forEach((share) => listEl.appendChild(renderRow(share)));
      }

      const ICONS = {
        copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>',
        edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
        remove: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
      };

      function iconButton(icon, label, className, onClick) {
        const b = el('button', 'freigabe-icon' + (className ? ' ' + className : ''));
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" '
          + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[icon] + '</svg>';
        b.addEventListener('click', onClick);
        return b;
      }

      /** Zwei schmale Zeilen: Name mit Notiz, darunter Ordner und Zugang. */
      function renderRow(share) {
        const row = el('div', 'freigabe' + (share.expired || share.missing ? ' is-ended' : ''));
        const name = el(share.missing ? 'span' : 'button', 'freigabe-name', nameOf(share));
        name.title = nameOf(share);
        if (!share.missing) {
          name.type = 'button';
          name.addEventListener('click', () => openFromList(share));
        }
        const note = noteUi(share);
        const head = el('div', 'freigabe-kopf');
        head.append(name, note.chip);
        const infoText = whereOf(share) + ' · ' + describe(share);
        const info = el('p', 'panel-hint freigabe-info', infoText);
        info.title = infoText;
        info.setAttribute('role', 'status');
        const say = (message) => {
          info.textContent = message;
          window.setTimeout(() => { info.textContent = infoText; }, 4000);
        };
        const text = el('div', 'freigabe-text');
        text.append(head, info);
        const actions = el('div', 'freigabe-actions');
        if (isLink(share) && !share.expired && !share.missing) {
          actions.appendChild(iconButton('copy', 'Link kopieren', '', async () => {
            try {
              await navigator.clipboard.writeText(share.url);
              say('Link kopiert.');
            } catch (err) {
              window.prompt('Link zum Kopieren:', share.url);
            }
          }));
        }
        if (!share.missing) actions.appendChild(iconButton('edit', 'Bearbeiten', '', () => openFromList(share, true)));
        actions.appendChild(iconButton('remove', 'Löschen', 'is-danger', async () => {
          try {
            if (!(await removeShare(share))) return;
            shares = shares.filter((s) => s.id !== share.id);
            render();
            sharesChanged();
          } catch (err) {
            say(err.message);
          }
        }));
        row.append(text, actions, note.editor);
        return row;
      }

      search.addEventListener('input', render);
      sortSelectEl.addEventListener('change', () => {
        sort = sortSelectEl.value;
        try { localStorage.setItem(OVERVIEW_SORT_KEY, sort); } catch (e) { /* nicht kritisch */ }
        render();
      });
      const row = el('div', 'panel-row panel-actions');
      row.appendChild(button('Schließen', '', closeOverview));
      overview.appendChild(row);
      render();
      overview.scrollIntoView({ block: 'nearest' });
    }

    /** Nach Anlegen, Aendern oder Loeschen: Baum und Symbole auffrischen. */
    function sharesChanged() {
      Tree.refreshShares();
      fetchOwn().catch(() => null);
    }

    async function fetchForFolder() {
      const data = await request(sharesUrl(
        'source=' + encodeURIComponent(view.source) + '&path=' + encodeURIComponent(view.path)
      ));
      return data.shares || [];
    }

    function el(tag, className, text) {
      const e = document.createElement(tag);
      if (className) e.className = className;
      if (text !== undefined) e.textContent = text;
      return e;
    }

    function button(label, className, onClick) {
      const b = el('button', 'panel-button' + (className ? ' ' + className : ''), label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    }

    // Offenes Formular (ab 1.5.0): { source, path, dirty, save }
    let formState = null;
    let lastTab = 'access';

    function close() {
      panel.hidden = true;
      panel.textContent = '';
      formState = null;
      if (namePreview) {
        namePreview = null;
        refreshShownNames();
      }
    }

    function inScope(source, path) {
      if (!formState || source !== formState.source) return false;
      const base = formState.path;
      return base === '' || path === base || String(path).startsWith(base + '/');
    }

    /** Regeln einer Freigabe auf Pfade der aktuellen Ansicht umrechnen. */
    function scopedRules(rules, base) {
      if (!base) return rules;
      const j = (x) => (x ? base + '/' + x : base);
      return rules.map((r) => {
        if (r.kind === 'name') return { ...r, path: j(r.path) };
        const where = r.where && r.where.path ? { path: j(r.where.path), sub: r.where.sub !== false } : { path: base, sub: true };
        return { ...r, where, except: (r.except || []).map(j) };
      });
    }

    /** Noch nicht gespeicherte Namensregeln gleich in Liste, Pfad und Baum zeigen. */
    function previewNames(rules) {
      if (!formState) return;
      namePreview = { source: formState.source, rules: scopedRules(rules || [], formState.path) };
      refreshShownNames();
    }

    function refreshShownNames() {
      if (!(searchApi && searchApi.active()) && !(favApi && favApi.active()) && Array.isArray(currentEntries)) renderEntries();
      renderBreadcrumb();
      Tree.relabel();
    }

    /** Rueckfrage beim Verlassen des geteilten Ordners mit Aenderungen. */
    function askLeave() {
      return new Promise((resolve) => {
        const host = document.getElementById('audioarchive') || document.body;
        const overlay = el('div', 'aa-confirm');
        const box = el('div', 'aa-confirm-box');
        box.setAttribute('role', 'alertdialog');
        box.append(el('p', 'aa-confirm-title', 'Ungespeicherte Änderungen'),
          el('p', 'panel-hint', 'Du verlässt den Ordner, den du gerade teilst. Sollen die Änderungen an der Freigabe gespeichert werden?'));
        const row = el('div', 'panel-row');
        const done = (value) => {
          overlay.remove();
          resolve(value);
        };
        row.append(
          button('Speichern', 'panel-button--primary', async () => {
            overlay.remove();
            const ok = formState ? await formState.save() : true;
            if (ok) close();
            resolve(!!ok);
          }),
          button('Verwerfen', '', () => {
            close();
            done(true);
          }),
          button('Abbrechen', '', () => done(false))
        );
        box.appendChild(row);
        overlay.appendChild(box);
        host.appendChild(overlay);
        row.querySelector('button').focus();
      });
    }

    if (enabled) {
      shareGuard = (source, path) => {
        if (!formState || inScope(source, path)) return null;
        if (!formState.dirty) {
          close();
          return null;
        }
        return askLeave();
      };
    }

    function showError(target, message) {
      target.textContent = message || '';
      target.hidden = !message;
    }

    async function copyLink(input, feedback) {
      try {
        await navigator.clipboard.writeText(input.value);
        feedback.textContent = 'Link kopiert.';
      } catch (err) {
        input.select();
        feedback.textContent = 'Bitte von Hand kopieren.';
      }
    }

    // ---------- Liste der Freigaben dieses Ordners ----------
    async function openList(highlightId) {
      // Formular zu: keine Vorschau, keine Rueckfrage mehr
      formState = null;
      if (namePreview) {
        namePreview = null;
        refreshShownNames();
      }
      panel.hidden = false;
      panel.textContent = '';
      panel.appendChild(el('h2', 'panel-title', 'Teilen: ' + folderName()));
      const status = el('p', 'panel-hint', 'Freigaben werden geladen …');
      panel.appendChild(status);

      try {
        current = await fetchForFolder();
      } catch (err) {
        status.textContent = err.message;
        panel.appendChild(button('Schließen', '', close));
        return;
      }
      status.textContent = 'Eine Freigabe umfasst immer auch alle Unterordner.';

      const links = current.filter((share) => share.kind !== 'internal');
      const internal = current.filter((share) => share.kind === 'internal');

      // Mit Personen aus Nextcloud
      const people = group('Mit Personen und Gruppen');
      people.appendChild(el('p', 'panel-hint', internal.length === 0
        ? 'Noch nicht geteilt. Die Personen sehen den Ordner in dieser App unter „Mit mir geteilt“.'
        : 'Die Personen sehen den Ordner in dieser App unter „Mit mir geteilt“.'));
      internal.forEach((share) => people.appendChild(renderShareItem(share, share.id === highlightId)));
      const peopleRow = el('div', 'panel-row');
      peopleRow.appendChild(button('Mit Personen teilen', 'panel-button--primary', () => openForm(null, 'internal')));
      people.appendChild(peopleRow);
      panel.appendChild(people);

      // Oeffentliche Links
      const linkGroup = group('Öffentliche Links');
      linkGroup.appendChild(el('p', 'panel-hint', links.length === 0
        ? 'Noch kein Link. Über einen Link kann man auch ohne Nextcloud-Konto zuhören.'
        : 'Jeder Link hat eigene Einstellungen. Zuhören geht auch ohne Nextcloud-Konto.'));
      links.forEach((share) => linkGroup.appendChild(renderShareItem(share, share.id === highlightId)));
      const linkRow = el('div', 'panel-row');
      linkRow.appendChild(button('Neuer Link', 'panel-button--primary', () => openForm(null, 'link')));
      linkGroup.appendChild(linkRow);
      panel.appendChild(linkGroup);

      const row = el('div', 'panel-row panel-actions');
      row.append(button('Schließen', '', close));
      panel.appendChild(row);
      panel.scrollIntoView({ block: 'nearest' });
    }

    function formatDate(iso) {
      return iso.split('-').reverse().join('.');
    }

    function describe(share) {
      const parts = [];
      if (share.kind === 'internal') {
        parts.push(AudioArchive.describeMembers(share.members));
        if (share.settings.allowReshare) parts.push('dürfen weiterteilen');
      } else {
        parts.push('🔗 Link ' + (share.accounts ? 'mit persönlichen Konten' : (share.hasPassword ? 'mit Passwort' : 'ohne Passwort')));
      }
      if (share.via && share.via.creatorName) parts.push('weitergeteilt aus einer Freigabe von ' + share.via.creatorName);
      parts.push(share.expires ? 'gültig bis ' + formatDate(share.expires) : 'unbegrenzt');
      if (share.expired) parts.push('ABGELAUFEN');
      if (share.missing) parts.push('ORDNER FEHLT');
      return parts.join(' · ');
    }

    function renderShareItem(share, highlight) {
      const item = el('div', 'share-item' + (highlight ? ' is-new' : ''));
      const itemHead = el('div', 'freigabe-kopf');
      itemHead.appendChild(el('p', 'share-item-title', share.settings.title || share.folderName || 'Freigabe'));
      item.appendChild(itemHead);
      if (share.own) {
        const note = noteUi(share);
        itemHead.appendChild(note.chip);
        item.appendChild(note.editor);
      }
      // Reiter "Freigabe" und "Statistik" (ab 1.8.0) - die Statistik nur bei eigenen Freigaben
      let overview = item;
      if (share.own) {
        const tabs = el('div', 'panel-tabs share-item-tabs');
        tabs.setAttribute('role', 'tablist');
        overview = el('div', 'share-item-pane');
        const stats = statsView(share);
        stats.el.classList.add('share-item-pane');
        stats.el.hidden = true;
        const tabFor = (label, pane, onShow) => {
          const t = el('button', 'panel-tab', label);
          t.type = 'button';
          t.setAttribute('role', 'tab');
          t.addEventListener('click', () => {
            [overview, stats.el].forEach((p) => { p.hidden = p !== pane; });
            tabs.querySelectorAll('.panel-tab').forEach((b) => {
              b.classList.toggle('is-active', b === t);
              b.setAttribute('aria-selected', b === t ? 'true' : 'false');
            });
            if (onShow) onShow();
          });
          return t;
        };
        const first = tabFor('Freigabe', overview);
        first.classList.add('is-active');
        first.setAttribute('aria-selected', 'true');
        tabs.append(first, tabFor('Statistik', stats.el, () => stats.load()));
        item.append(tabs, overview, stats.el);
      }
      overview.appendChild(el('p', 'panel-hint', describe(share)));
      const feedback = el('span', 'panel-hint share-feedback');

      if (share.kind !== 'internal') {
        const linkRow = el('div', 'panel-row');
        const input = el('input', 'share-link');
        input.type = 'text';
        input.readOnly = true;
        input.value = share.url;
        linkRow.append(input, button('Kopieren', '', () => copyLink(input, feedback)));
        overview.appendChild(linkRow);
      }

      const row = el('div', 'panel-row');
      row.appendChild(button('Bearbeiten', '', () => openForm(share, share.kind)));
      if (share.kind !== 'internal') {
        row.appendChild(button('Öffnen', '', () => window.open(share.url, '_blank', 'noopener')));
      }
      row.append(
        button('Löschen', 'panel-button--danger', async () => {
          try {
            if (!(await removeShare(share))) return;
            sharesChanged();
            openList();
          } catch (err) {
            feedback.textContent = err.message;
          }
        }),
        feedback
      );
      overview.appendChild(row);
      return item;
    }

    // ---------- Konten eines Links (ab 1.7.0) ----------

    /**
     * CSV oder aus einer Tabelle eingefuegter Text -> [{name, email, password}].
     * Trennzeichen (Tab, Semikolon, Komma) wird erkannt, Anfuehrungszeichen
     * beachtet. Eine erste Zeile mit Ueberschriften (Name, E-Mail, Passwort)
     * legt die Spalten fest, sonst gilt diese Reihenfolge.
     */
    function parseAccountTable(text) {
      const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
      const first = src.split('\n').find((l) => l.trim() !== '') || '';
      const count = (ch) => first.split(ch).length - 1;
      const delim = ['\t', ';', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), '\t');
      const rows = [];
      let row = [];
      let cell = '';
      let quoted = false;
      for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (quoted) {
          if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
        } else if (c === '"' && cell === '') {
          quoted = true;
        } else if (c === delim) {
          row.push(cell); cell = '';
        } else if (c === '\n') {
          row.push(cell); rows.push(row); row = []; cell = '';
        } else {
          cell += c;
        }
      }
      if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
      const clean = rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
      if (clean.length === 0) return [];

      let cols = { name: 0, email: 1, password: 2 };
      const head = clean[0].map((x) => x.toLowerCase());
      const find = (re) => head.findIndex((x) => re.test(x));
      const hName = find(/^(name|vorname|nachname|person|anzeigename|benutzer(name)?|user(name)?)$/);
      const hMail = find(/mail/);
      const hPass = find(/^(passwort|password|kennwort|pw)$/);
      if (hName >= 0 || hMail >= 0 || hPass >= 0) {
        clean.shift();
        // Vorname + Nachname in zwei Spalten zusammenfuehren
        const first = find(/^vorname$/);
        const last = find(/^nachname$/);
        cols = { name: hName, email: hMail, password: hPass, first, last };
      }
      return clean.map((r) => {
        let name = cols.name >= 0 ? (r[cols.name] || '') : '';
        if (cols.first >= 0 && cols.last >= 0) name = ((r[cols.first] || '') + ' ' + (r[cols.last] || '')).trim();
        return {
          name,
          email: cols.email >= 0 ? (r[cols.email] || '') : '',
          password: cols.password >= 0 ? (r[cols.password] || '') : '',
        };
      });
    }

    /** Textdatei lesen: UTF-8, sonst Windows-1252 (Excel-CSV). */
    async function readTextFile(file) {
      const buf = await file.arrayBuffer();
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch (e) {
        return new TextDecoder('windows-1252').decode(buf);
      }
    }

    function accountsPane(share, getAccessMode) {
      const pane = group('Konten');
      // Sofort gespeichert: zaehlt nicht als ungespeicherte Aenderung am Formular
      ['input', 'change'].forEach((t) => pane.addEventListener(t, (e) => e.stopPropagation()));
      const base = AudioArchive.api('shares/' + share.id + '/accounts');
      const modeHint = el('p', 'panel-hint');
      pane.append(
        el('p', 'panel-hint', 'Jede Person meldet sich mit ihrem Namen oder ihrer E-Mail-Adresse und einem eigenen Passwort an. '
          + 'Die Liste gilt nur für diesen Link. Mit E-Mail-Adresse bekommt die Person eine Einladung und legt ihr Passwort selbst fest; '
          + '„Passwort vergessen?“ funktioniert dann ebenfalls per Mail. Du kannst jedes Passwort auch selbst setzen.'),
        modeHint
      );
      const syncMode = () => {
        modeHint.textContent = getAccessMode() === 'accounts'
          ? ''
          : 'Hinweis: Die Konten gelten erst, wenn unter „Zugang“ „Persönliche Konten“ gewählt und gespeichert ist.';
        modeHint.hidden = getAccessMode() === 'accounts';
      };
      syncMode();

      const result = el('div', 'acct-result panel-hint');
      result.hidden = true;
      const filter = textInput('', 'Suchen …', 'search');
      filter.hidden = true;
      const listWrap = el('div', '');
      const status = el('p', 'panel-hint', 'Wird geladen …');
      let accounts = [];
      let minPassword = 8;

      function showResult(data) {
        result.textContent = '';
        const parts = [];
        if (data.created) parts.push(data.created + ' neu');
        if (data.updated) parts.push(data.updated + ' aktualisiert');
        if (data.sent) parts.push(data.sent + (data.sent === 1 ? ' Einladung' : ' Einladungen') + ' gesendet');
        result.appendChild(el('span', '', parts.length ? parts.join(', ') + '.' : 'Nichts übernommen.'));
        if (Array.isArray(data.errors) && data.errors.length) {
          const ul = el('ul', '');
          data.errors.slice(0, 50).forEach((msg) => ul.appendChild(el('li', '', msg)));
          if (data.errors.length > 50) ul.appendChild(el('li', '', '… und ' + (data.errors.length - 50) + ' weitere'));
          result.appendChild(ul);
        }
        result.hidden = false;
      }

      function setData(data) {
        accounts = Array.isArray(data.accounts) ? data.accounts : [];
        if (data.minPassword) minPassword = data.minPassword;
        render();
      }

      function stateText(a) {
        if (a.hasPassword) return 'Passwort gesetzt';
        if (a.invitePending) return 'Eingeladen, Passwort noch offen';
        return a.email ? 'Noch nicht eingeladen' : 'Ohne Passwort – bitte setzen';
      }

      function render() {
        listWrap.textContent = '';
        status.textContent = accounts.length === 0
          ? 'Noch niemand eingetragen.'
          : accounts.length + (accounts.length === 1 ? ' Person' : ' Personen');
        filter.hidden = accounts.length < 10;
        const term = filter.value.trim().toLowerCase();
        const shown = term ? accounts.filter((a) => (a.name + ' ' + a.email).toLowerCase().includes(term)) : accounts;
        if (shown.length === 0) return;
        const table = el('table', 'aa-table');
        const head = el('tr', '');
        ['Person', 'Stand', ''].forEach((t) => head.appendChild(el('th', '', t)));
        table.appendChild(head);
        shown.forEach((a) => table.appendChild(renderRow(a)));
        listWrap.appendChild(table);
      }

      function renderRow(a) {
        const tr = el('tr', '');
        const who = el('td', '');
        who.appendChild(el('span', '', a.name));
        if (a.email) who.appendChild(el('span', 'aa-sub', a.email));
        tr.append(who, el('td', '', stateText(a)));
        const actions = el('td', '');
        const box = el('div', 'acct-actions');
        const feedback = el('span', 'panel-hint');
        box.appendChild(button('Bearbeiten', '', () => openEdit(tr, a)));
        if (a.email) {
          box.appendChild(button(a.hasPassword ? 'Rücksetz-Mail' : 'Einladung senden', '', async (ev) => {
            ev.target.disabled = true;
            try {
              setData(await request(base + '/' + a.id + '/mail', { method: 'POST' }));
              result.textContent = 'Mail an ' + a.email + ' gesendet.';
              result.hidden = false;
            } catch (err) {
              feedback.textContent = err.message;
              ev.target.disabled = false;
            }
          }));
        }
        box.appendChild(button('Löschen', 'panel-button--danger', async () => {
          if (!window.confirm('„' + a.name + '“ löschen? Die Person kann sich danach nicht mehr anmelden.')) return;
          try {
            setData(await request(base + '/' + a.id + '/delete', { method: 'POST' }));
          } catch (err) {
            feedback.textContent = err.message;
          }
        }));
        actions.append(box, feedback);
        tr.appendChild(actions);
        return tr;
      }

      function openEdit(tr, a) {
        const td = el('td', '');
        td.colSpan = 3;
        const form = el('div', 'acct-edit');
        const name = textInput(a.name, 'Name');
        const email = textInput(a.email, 'E-Mail (optional)', 'email');
        const pw = textInput('', 'Neues Passwort (leer = unverändert)', 'password');
        pw.autocomplete = 'new-password';
        const err = el('p', 'panel-error');
        err.hidden = true;
        const row = el('div', 'panel-row');
        row.append(
          button('Speichern', 'panel-button--primary', async () => {
            showError(err, '');
            if (pw.value && pw.value.length < minPassword) {
              showError(err, 'Das Passwort muss mindestens ' + minPassword + ' Zeichen lang sein.');
              return;
            }
            try {
              setData(await request(base + '/' + a.id, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name.value, email: email.value, password: pw.value }),
              }));
            } catch (e) {
              showError(err, e.message);
            }
          }),
          button('Abbrechen', '', () => render())
        );
        form.append(field('Name', name), field('E-Mail (optional)', email), field('Passwort setzen', pw,
          'Mindestens ' + minPassword + ' Zeichen. Teile es der Person selbst mit.'), err, row);
        td.appendChild(form);
        tr.textContent = '';
        tr.appendChild(td);
        name.focus();
      }

      async function send(rows, invite) {
        const data = await request(base, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows, invite }),
        });
        setData(data);
        showResult(data);
      }

      // Einzeln hinzufuegen
      const add = el('div', 'acct-edit');
      const newName = textInput('', 'Name');
      const newMail = textInput('', 'E-Mail (optional)', 'email');
      const newPw = textInput('', 'Passwort (optional)', 'password');
      newPw.autocomplete = 'new-password';
      const invite = checkbox('Personen mit E-Mail und ohne Passwort per Mail einladen', true);
      const addErr = el('p', 'panel-error');
      addErr.hidden = true;
      const addRow = el('div', 'panel-row');
      addRow.appendChild(button('Hinzufügen', 'panel-button--primary', async () => {
        showError(addErr, '');
        if (!newName.value.trim()) {
          showError(addErr, 'Bitte einen Namen eingeben.');
          return;
        }
        try {
          await send([{ name: newName.value, email: newMail.value, password: newPw.value }], invite.input.checked);
          newName.value = '';
          newMail.value = '';
          newPw.value = '';
          newName.focus();
        } catch (e) {
          showError(addErr, e.message);
        }
      }));
      add.append(el('span', 'panel-field-label', 'Person hinzufügen'), newName, newMail, newPw, addErr, addRow);

      // Liste aus CSV oder Tabelle
      const bulk = el('div', 'acct-edit');
      const paste = el('textarea', 'panel-input acct-paste');
      paste.placeholder = 'Name;E-Mail;Passwort\nAnna Muster;anna@example.org;\nBernd Beispiel;;geheim123';
      paste.hidden = true;
      const bulkErr = el('p', 'panel-error');
      bulkErr.hidden = true;
      const pick = el('label', 'panel-button', 'CSV-Datei laden …');
      const file = document.createElement('input');
      file.type = 'file';
      file.accept = '.csv,.txt,.tsv,text/csv,text/plain';
      file.hidden = true;
      pick.appendChild(file);
      const importRows = async (rows) => {
        showError(bulkErr, '');
        if (rows.length === 0) {
          showError(bulkErr, 'Keine Zeilen gefunden.');
          return;
        }
        try {
          await send(rows, invite.input.checked);
          paste.value = '';
          paste.hidden = true;
          pasteBtn.textContent = 'Aus Tabelle einfügen';
        } catch (e) {
          showError(bulkErr, e.message);
        }
      };
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        if (f.size > 2 * 1024 * 1024) {
          showError(bulkErr, 'Die Datei ist zu groß (höchstens 2 MB).');
          return;
        }
        await importRows(parseAccountTable(await readTextFile(f)));
      });
      const pasteBtn = button('Aus Tabelle einfügen', '', () => {
        if (paste.hidden) {
          paste.hidden = false;
          paste.focus();
          pasteBtn.textContent = 'Eingefügte Zeilen übernehmen';
        } else {
          importRows(parseAccountTable(paste.value));
        }
      });
      const bulkRow = el('div', 'panel-row');
      bulkRow.append(pick, pasteBtn);
      bulk.append(
        el('span', 'panel-field-label', 'Viele auf einmal'),
        el('p', 'panel-hint', 'Spalten: Name, E-Mail, Passwort – E-Mail und Passwort dürfen leer sein. Eine erste Zeile mit diesen Überschriften ist erlaubt. '
          + 'Aus Excel, Numbers oder LibreOffice kopierte Zeilen lassen sich direkt einfügen. Gibt es den Namen schon, werden E-Mail bzw. Passwort aktualisiert.'),
        bulkRow, paste, bulkErr
      );

      filter.addEventListener('input', render);
      pane.append(result, status, filter, listWrap, invite.wrap, add, bulk);

      let loaded = false;
      return {
        el: pane,
        syncMode,
        async load() {
          syncMode();
          if (loaded) return;
          loaded = true;
          try {
            setData(await request(base));
          } catch (e) {
            loaded = false;
            status.textContent = e.message;
          }
        },
      };
    }

    // ---------- Statistik: Hilfen (ab 1.7.0) ----------

    function formatListened(seconds) {
      const s = Math.max(0, Math.round(seconds));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      if (h > 0) return h + ' Std. ' + m + ' Min.';
      if (m > 0) return m + ' Min.';
      return s + ' Sek.';
    }

    function formatMonth(month) {
      const names = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
      return names[(month % 100) - 1] + ' ' + Math.floor(month / 100);
    }

    // ---------- Statistik in der Freigabeliste (ab 1.8.0) ----------

    const SVGNS = 'http://www.w3.org/2000/svg';
    function svg(tag, attrs) {
      const e = document.createElementNS(SVGNS, tag);
      Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, String(v)));
      return e;
    }

    /** Achse: runde Obergrenze und 3 Teilstriche. */
    function niceMax(max, metric) {
      if (max <= 0) return metric === 'seconds' ? 600 : 3;
      const unit = metric === 'seconds' ? (max >= 7200 ? 3600 : 60) : 1;
      const v = max / unit;
      const pow = Math.pow(10, Math.floor(Math.log10(v)));
      const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((x) => x * 3 >= v) || 10 * pow;
      return Math.max(step * 3, 3) * unit;
    }

    function axisLabel(value, metric) {
      if (metric !== 'seconds') return String(Math.round(value));
      return value >= 3600 ? (Math.round((value / 3600) * 10) / 10).toString().replace('.', ',') + ' Std.'
        : Math.round(value / 60) + ' Min.';
    }

    /**
     * Liniendiagramm fuer eine Reihe: points = [{label, tip, value}].
     * Duenne Linie, leichte Flaeche, zurueckhaltendes Raster; beim Zeigen
     * Fadenkreuz mit Wert. showLabel(i) entscheidet, welche x-Beschriftung steht.
     */
    function lineChart(title, points, metric, showLabel) {
      const wrap = el('figure', 'stats-chart');
      wrap.appendChild(el('figcaption', 'stats-chart-title', title));
      const W = 640;
      const H = 200;
      const L = 58;
      const R = 12;
      const T = 10;
      const B = 30;
      const iw = W - L - R;
      const ih = H - T - B;
      const max = niceMax(Math.max(0, ...points.map((p) => p.value)), metric);
      const x = (i) => L + (points.length === 1 ? iw / 2 : (i * iw) / (points.length - 1));
      const y = (v) => T + ih - (v / max) * ih;
      const chart = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'stats-svg', role: 'img', 'aria-label': title });
      for (let g = 0; g <= 3; g++) {
        const v = (max * g) / 3;
        chart.appendChild(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: g === 0 ? 'stats-axis' : 'stats-grid' }));
        const t = svg('text', { x: L - 8, y: y(v) + 4, class: 'stats-tick', 'text-anchor': 'end' });
        t.textContent = axisLabel(v, metric);
        chart.appendChild(t);
      }
      points.forEach((p, i) => {
        if (!showLabel(i)) return;
        // Rand: erste/letzte Beschriftung nach innen ausrichten
        const anchor = x(i) > W - R - 24 ? 'end' : 'middle';
        const t = svg('text', { x: anchor === 'end' ? W - 2 : x(i), y: H - 8, class: 'stats-tick', 'text-anchor': anchor });
        t.textContent = p.label;
        chart.appendChild(t);
      });
      const coords = points.map((p, i) => x(i) + ',' + y(p.value));
      if (points.length > 1) {
        chart.appendChild(svg('polygon', {
          points: x(0) + ',' + y(0) + ' ' + coords.join(' ') + ' ' + x(points.length - 1) + ',' + y(0),
          class: 'stats-area',
        }));
      }
      chart.appendChild(svg('polyline', { points: coords.join(' '), class: 'stats-line' }));
      if (points.length === 1) chart.appendChild(svg('circle', { cx: x(0), cy: y(points[0].value), r: 4, class: 'stats-dot' }));

      // Zeigen: Fadenkreuz, Punkt und Wert
      const cross = svg('line', { y1: T, y2: T + ih, class: 'stats-cross' });
      const dot = svg('circle', { r: 5, class: 'stats-dot' });
      cross.style.display = 'none';
      dot.style.display = 'none';
      chart.append(cross, dot);
      const tip = el('div', 'stats-tip');
      tip.hidden = true;
      const hit = svg('rect', { x: L, y: T, width: iw, height: ih, class: 'stats-hit' });
      chart.appendChild(hit);
      const show = (clientX) => {
        const box = chart.getBoundingClientRect();
        const px = ((clientX - box.left) / box.width) * W;
        const i = Math.max(0, Math.min(points.length - 1,
          Math.round(points.length === 1 ? 0 : ((px - L) / iw) * (points.length - 1))));
        const p = points[i];
        cross.setAttribute('x1', x(i));
        cross.setAttribute('x2', x(i));
        dot.setAttribute('cx', x(i));
        dot.setAttribute('cy', y(p.value));
        cross.style.display = '';
        dot.style.display = '';
        tip.textContent = p.tip + ': ' + (metric === 'seconds' ? formatListened(p.value) : p.value + ' Wiedergaben');
        tip.hidden = false;
        tip.style.left = Math.min(85, Math.max(15, (x(i) / W) * 100)) + '%';
      };
      const hide = () => {
        cross.style.display = 'none';
        dot.style.display = 'none';
        tip.hidden = true;
      };
      hit.addEventListener('pointermove', (e) => show(e.clientX));
      hit.addEventListener('pointerdown', (e) => show(e.clientX));
      hit.addEventListener('pointerleave', hide);
      const box = el('div', 'stats-chart-box');
      box.append(chart, tip);
      wrap.appendChild(box);
      return wrap;
    }

    const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
    function dayText(day) {
      const s = String(day);
      return s.slice(6, 8) + '.' + s.slice(4, 6) + '.' + s.slice(0, 4);
    }

    /** Statistik einer eigenen Freigabe, als Reiter am Eintrag der Freigabeliste. */
    function statsView(share) {
      const pane = el('div', 'stats-view');
      const base = AudioArchive.api('shares/' + share.id + '/stats');
      const controls = el('div', 'panel-row stats-controls');
      const range = el('select', 'panel-input');
      const metricSel = el('select', 'panel-input');
      [['seconds', 'Hörzeit'], ['plays', 'Wiedergaben']].forEach(([v, l]) => {
        const o = el('option', '', l);
        o.value = v;
        metricSel.appendChild(o);
      });
      metricSel.value = share.settings.statsMetric === 'plays' ? 'plays' : 'seconds';
      controls.append(range, metricSel);
      const status = el('p', 'panel-hint', 'Wird geladen …');
      const body = el('div', '');
      pane.append(controls, status, body);
      let data = null;

      // Aufnahmen sortieren und relative Hoerzeit (ab 1.16.0)
      const SORTS = [['seconds', 'Hörzeit'], ['plays', 'Wiedergaben'], ['share', 'Ø gehört'], ['times', '× Länge'],
        ['duration', 'Länge der Aufnahme'], ['name', 'Name']];
      const REL_HINTS = {
        share: 'so viel wird je Wiedergabe im Schnitt gehört.',
        times: 'gesamte Hörzeit im Verhältnis zur Länge der Aufnahme.',
        part: 'Anteil an der Hörzeit aller Aufnahmen im Zeitraum.',
      };
      const sort = { by: metricSel.value, dir: -1 };
      const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
      const percent = (x) => (x === null ? '–' : (x > 0 && x < 0.01 ? '< 1' : Math.round(x * 100)) + ' %');
      const times = (x) => (x === null ? '–' : (x > 0 && x < 0.05 ? '< 0,1' : number.format(x)) + ' ×');

      /** Relative Werte einer Aufnahme; null = nicht berechenbar. */
      function relative(item) {
        const length = item.duration > 0 ? item.duration : 0;
        const all = data.items.reduce((sum, i) => sum + i.seconds, 0);
        return {
          // Mehr als einmal ganz kann eine Wiedergabe nicht gehoert sein;
          // kurze Reinhoerer (unter 30 s) haben Hoerzeit ohne Wiedergabe
          share: length && item.plays > 0 ? Math.min(1, item.seconds / (item.plays * length)) : null,
          times: length ? item.seconds / length : null,
          part: all > 0 ? item.seconds / all : null,
        };
      }

      function sortItems(list) {
        const byName = (a, b) => a.path.split('/').pop().localeCompare(b.path.split('/').pop(), 'de', { numeric: true });
        const value = (i) => {
          if (sort.by === 'share' || sort.by === 'times') return relative(i)[sort.by];
          return i[sort.by] === undefined ? null : i[sort.by];
        };
        if (sort.by === 'name') return list.slice().sort((a, b) => sort.dir * byName(a, b));
        return list.map((i) => [i, value(i)]).sort(([a, x], [b, y]) => {
          // Unbekanntes steht in beiden Richtungen am Ende
          if (x === null || y === null) return (x === null) - (y === null) || byName(a, b);
          return sort.dir * (x - y) || byName(a, b);
        }).map(([i]) => i);
      }

      function fillRanges(months, current) {
        range.textContent = '';
        [['all', 'Gesamt'], ['w4', 'Letzte 4 Wochen'], ['m3', 'Letzte 3 Monate'], ['m12', 'Letzte 12 Monate']]
          .forEach(([v, l]) => {
            const o = el('option', '', l);
            o.value = v;
            range.appendChild(o);
          });
        months.slice().reverse().forEach((m) => {
          const o = el('option', '', formatMonth(m.month));
          o.value = String(m.month);
          range.appendChild(o);
        });
        range.value = current;
      }

      function render() {
        body.textContent = '';
        status.hidden = true;
        const metric = metricSel.value;
        const v = (o) => (o ? o[metric] || 0 : 0);
        const charts = Array.isArray(data.charts) ? data.charts : [];
        if (!data.enabled) {
          body.appendChild(el('p', 'panel-hint',
            'Die Statistik ist für diese Freigabe ausgeschaltet – es wird nichts gezählt. Einschalten unter „Bearbeiten“ → „Statistik“.'));
        }
        if (data.months.length === 0) {
          body.appendChild(el('p', 'panel-hint', 'Noch keine Zahlen – sobald jemand über diese Freigabe hört, erscheinen sie hier.'));
          return;
        }
        const totals = el('div', 'stats-totals');
        const tile = (value, label) => {
          const t = el('div', 'stats-total');
          t.append(el('b', '', value), el('span', '', label));
          return t;
        };
        totals.append(tile(formatListened(data.seconds), 'Hörzeit'), tile(String(data.plays), 'Wiedergaben'),
          tile(String(data.items.length) + (data.more ? '+' : ''), 'Aufnahmen gehört'));
        body.appendChild(totals);

        const needTime = charts.some((c) => ['hours', 'weekdays', 'weeks'].includes(c));
        if (needTime) {
          if (!data.timeSince) {
            body.appendChild(el('p', 'panel-hint',
              'Tageszeit, Wochentage und Wochen werden seit Version 1.8.0 gezählt – hier gibt es noch keine Daten dazu.'));
          } else {
            if (data.range === 'all' || (data.from && data.from < data.timeSince)) {
              body.appendChild(el('p', 'panel-hint', 'Tageszeit, Wochentage und Wochen: gezählt seit ' + dayText(data.timeSince) + '.'));
            }
            if (charts.includes('hours')) {
              body.appendChild(lineChart('Tageszeit', data.hours.map((h, i) => ({
                label: i + ' Uhr', tip: i + '–' + (i + 1) + ' Uhr', value: v(h),
              })), metric, (i) => i % 3 === 0));
            }
            if (charts.includes('weekdays')) {
              body.appendChild(lineChart('Wochentage', data.weekdays.map((d, i) => ({
                label: WEEKDAYS[i], tip: WEEKDAYS_LONG[i], value: v(d),
              })), metric, () => true));
            }
            if (charts.includes('weeks') && data.weeks.length) {
              const every = Math.max(1, Math.ceil(data.weeks.length / 8));
              body.appendChild(lineChart('Wochen', data.weeks.map((w) => ({
                label: 'KW ' + Number(w.week.split('W')[1]),
                tip: 'KW ' + Number(w.week.split('W')[1]) + ' (ab ' + dayText(w.start) + ')',
                value: v(w),
              })), metric, (i) => (data.weeks.length - 1 - i) % every === 0));
            }
          }
        }
        if (charts.includes('months')) {
          const list = data.from
            ? data.months.filter((m) => m.month >= Math.floor(data.from / 100) && m.month <= Math.floor(data.to / 100))
            : data.months;
          if (list.length) {
            const every = Math.max(1, Math.ceil(list.length / 8));
            body.appendChild(lineChart('Monate', list.map((m) => ({
              label: formatMonth(m.month).replace(/^(\S{3})\S*/, '$1'), tip: formatMonth(m.month), value: v(m),
            })), metric, (i) => (list.length - 1 - i) % every === 0));
          }
        }
        if (charts.includes('items') && data.items.length) {
          const head = el('span', 'panel-field-label', 'Je Aufnahme');
          body.appendChild(head);
          if (data.itemsWholeMonths) {
            body.appendChild(el('p', 'panel-hint', 'Aufnahmen werden je Monat gezählt – hier ganze Monate des Zeitraums.'));
          }
          const items = sortItems(data.items);
          const top = Math.max(1, ...data.items.map(v));
          const tools = el('div', 'panel-row stats-controls stats-sort');
          const sortSel = el('select', 'panel-input');
          sortSel.setAttribute('aria-label', 'Aufnahmen sortieren nach');
          SORTS.forEach(([k, l]) => {
            const o = el('option', '', l);
            o.value = k;
            sortSel.appendChild(o);
          });
          sortSel.value = sort.by;
          const down = sort.dir < 0;
          const dirBtn = button(down ? '↓' : '↑', '', () => {
            sort.dir = -sort.dir;
            render();
            const again = body.querySelector('.stats-sort button');
            if (again) again.focus();
          });
          dirBtn.title = 'Reihenfolge umkehren';
          dirBtn.setAttribute('aria-label', 'Reihenfolge umkehren (jetzt ' + (down ? 'absteigend' : 'aufsteigend') + ')');
          sortSel.addEventListener('change', () => {
            sort.by = sortSel.value;
            sort.dir = sort.by === 'name' ? 1 : -1;
            render();
            const again = body.querySelector('.stats-sort select');
            if (again) again.focus();
          });
          tools.append(el('span', 'panel-hint', 'Sortieren nach'), sortSel, dirBtn);
          body.appendChild(tools);

          const t = el('table', 'aa-table stats-items');
          const h = el('tr', '');
          [['Aufnahme', ''], ['Hörzeit', 'aa-num'], ['Wiederg.', 'aa-num', 'Wiedergaben'],
            ['Ø gehört', 'aa-num stats-rel', REL_HINTS.share], ['× Länge', 'aa-num stats-rel', REL_HINTS.times],
            ['Anteil', 'aa-num stats-rel', REL_HINTS.part]].forEach(([x, c, tip]) => {
            const th = el('th', c, x);
            if (tip) th.title = tip;
            h.appendChild(th);
          });
          t.appendChild(h);
          items.slice(0, 50).forEach((item) => {
            const tr = el('tr', '');
            const cell = el('td', '');
            const parts = item.path.split('/');
            cell.appendChild(el('span', '', parts.pop().replace(/\.[a-z0-9]{2,4}$/i, '')));
            if (parts.length) cell.appendChild(el('span', 'aa-sub', parts.join(' / ')));
            const r = relative(item);
            // Auf schmalen Bildschirmen statt der drei Spalten
            cell.appendChild(el('span', 'aa-sub stats-rel-line',
              ['Ø ' + percent(r.share) + ' gehört', times(r.times) + ' Länge', percent(r.part) + ' Anteil']
                .map((x) => x.replace(/ /g, '\u00a0')).join(' · ')));
            const bar = el('span', 'stats-bar');
            bar.style.width = Math.max(2, Math.round((v(item) / top) * 100)) + '%';
            cell.appendChild(bar);
            tr.append(cell, el('td', 'aa-num', formatListened(item.seconds)), el('td', 'aa-num', String(item.plays)),
              el('td', 'aa-num stats-rel', percent(r.share)), el('td', 'aa-num stats-rel', times(r.times)),
              el('td', 'aa-num stats-rel', percent(r.part)));
            t.appendChild(tr);
          });
          body.appendChild(t);
          body.appendChild(el('p', 'panel-hint', '„Ø gehört“: ' + REL_HINTS.share + ' „× Länge“: ' + REL_HINTS.times
            + ' „Anteil“: ' + REL_HINTS.part + (items.some((i) => !i.duration) ? ' „–“: Länge nicht bekannt oder Datei nicht mehr da.' : '')));
          if (items.length > 50) body.appendChild(el('p', 'panel-hint', 'Gezeigt werden die ersten 50 – alle stehen in der CSV-Datei.'));
        }

        const row = el('div', 'panel-row');
        row.append(
          button('Als CSV herunterladen', '', () => {
            const q = (x) => '"' + String(x).replace(/"/g, '""') + '"';
            const dec = (x, digits) => (x === null ? '' : x.toFixed(digits).replace('.', ','));
            const lines = [['Aufnahme', 'Hörzeit (Minuten)', 'Wiedergaben', 'Länge (Minuten)', 'Ø gehört (%)', 'Hörzeit × Länge',
              'Anteil an der Hörzeit (%)'].map(q).join(';')];
            sortItems(data.items).forEach((i) => {
              const r = relative(i);
              lines.push([q(i.path), dec(i.seconds / 60, 1), i.plays, dec(i.duration ? i.duration / 60 : null, 1),
                dec(r.share === null ? null : r.share * 100, 1), dec(r.times, 2),
                dec(r.part === null ? null : r.part * 100, 1)].join(';'));
            });
            if (data.timeSince) {
              lines.push('', [q('Tageszeit'), q('Hörzeit (Minuten)'), q('Wiedergaben')].join(';'));
              data.hours.forEach((x, i) => lines.push([q(i + '–' + (i + 1) + ' Uhr'), (x.seconds / 60).toFixed(1).replace('.', ','), x.plays].join(';')));
              lines.push('', [q('Woche'), q('Hörzeit (Minuten)'), q('Wiedergaben')].join(';'));
              data.weeks.forEach((w) => lines.push([q(w.week), (w.seconds / 60).toFixed(1).replace('.', ','), w.plays].join(';')));
            }
            const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'statistik-' + (share.slug || share.id) + '-' + range.value + '.csv';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          }),
          button('Zurücksetzen', 'panel-button--danger', async () => {
            if (!window.confirm('Alle Zahlen dieser Freigabe löschen? Das lässt sich nicht rückgängig machen.')) return;
            try {
              await request(base + '/reset', { method: 'POST' });
              load('all');
            } catch (e) {
              status.textContent = e.message;
              status.hidden = false;
            }
          })
        );
        body.appendChild(row);
      }

      async function load(r) {
        status.textContent = 'Wird geladen …';
        status.hidden = false;
        try {
          data = await request(base + '?range=' + encodeURIComponent(r));
          fillRanges(data.months, data.range);
          render();
        } catch (e) {
          body.textContent = '';
          status.textContent = e.message;
        }
      }
      range.addEventListener('change', () => load(range.value));
      metricSel.addEventListener('change', () => {
        // Die Liste folgt der Groesse, solange nicht anders sortiert ist
        if (sort.by === 'seconds' || sort.by === 'plays') sort.by = metricSel.value;
        if (data) render();
      });

      let loaded = false;
      return {
        el: pane,
        load() {
          if (!loaded) {
            loaded = true;
            load('all');
          }
        },
      };
    }

    /** Einstellungen der Statistik im Bearbeiten-Formular (ab 1.8.0). */
    function statsSettings(st, isNew) {
      const pane = group('Statistik');
      const on = checkbox('Statistik führen', isNew ? true : st.stats !== false);
      pane.append(on.wrap, el('p', 'panel-hint',
        'Zählt, wie lange und wie oft über diese Freigabe gehört wird – nur Summen, ohne Personen. Offline Gehörtes kommt dazu, '
        + 'sobald das Gerät wieder online ist. Nur du siehst die Zahlen: in der Liste der Freigaben beim Eintrag unter „Statistik“. '
        + 'Ausgeschaltet wird nichts gezählt; bisherige Zahlen bleiben.'));
      const more = el('div', '');
      const chosen = Array.isArray(st.statsCharts) ? st.statsCharts : ['hours', 'weekdays', 'weeks', 'items'];
      const boxes = {};
      more.appendChild(el('span', 'panel-field-label', 'Diagramme'));
      [['hours', 'Tageszeit'], ['weekdays', 'Wochentage'], ['weeks', 'Wochen'], ['months', 'Monate'], ['items', 'Liste je Aufnahme']]
        .forEach(([key, label]) => {
          boxes[key] = checkbox(label, isNew ? key !== 'months' : chosen.includes(key));
          more.appendChild(boxes[key].wrap);
        });
      const metric = el('select', 'panel-input');
      [['seconds', 'Hörzeit'], ['plays', 'Wiedergaben']].forEach(([v, l]) => {
        const o = el('option', '', l);
        o.value = v;
        metric.appendChild(o);
      });
      metric.value = st.statsMetric === 'plays' ? 'plays' : 'seconds';
      more.appendChild(field('Diagramme zeigen zuerst', metric, 'In der Statistik lässt sich jederzeit umschalten.'));
      pane.appendChild(more);
      const sync = () => { more.hidden = !on.input.checked; };
      on.input.addEventListener('change', sync);
      sync();
      return {
        el: pane,
        value() {
          return {
            stats: on.input.checked,
            statsCharts: Object.keys(boxes).filter((k) => boxes[k].input.checked),
            statsMetric: metric.value,
          };
        },
      };
    }

    // ---------- Formular: neue Freigabe oder bearbeiten ----------
    function field(label, input, hint) {
      const wrap = el('label', 'panel-field');
      wrap.appendChild(el('span', 'panel-field-label', label));
      wrap.appendChild(input);
      if (hint) wrap.appendChild(el('span', 'panel-hint', hint));
      return wrap;
    }

    function textInput(value, placeholder, type = 'text') {
      const input = el('input', 'panel-input');
      input.type = type;
      input.value = value || '';
      if (placeholder) input.placeholder = placeholder;
      return input;
    }

    function checkbox(label, checked) {
      const wrap = el('label', 'panel-choice');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!checked;
      wrap.append(input, document.createTextNode(' ' + label));
      return { wrap, input };
    }

    /** Auswahl "Wiederholen (Vorgabe)" fuer einen Link (ab 0.28.0, Vikunja #2). */
    function repeatSelect(value) {
      return repeatDefaultSelect(value, 'Vorgabe der Verwaltung');
    }

    function group(title) {
      const fs = el('fieldset', 'panel-group');
      fs.appendChild(el('legend', '', title));
      return fs;
    }

    /**
     * Wunschname wie auf dem Server: klein, Umlaute ausgeschrieben,
     * Sonderzeichen als Bindestrich. Nur fuer die Vorschau - geprueft wird
     * auf dem Server.
     */
    function slugify(text) {
      return String(text || '').trim().toLowerCase()
        .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    }

    /** Anfang jeder Link-Adresse: .../apps/audioarchive/s/ */
    function linkBase() {
      return new URL(AudioArchive.scope + 's/', location.href).href;
    }

    /**
     * Auswahl von Personen und Gruppen mit Suche. Die Suche laeuft ueber
     * Nextcloud und beachtet dessen Einstellungen zum Teilen.
     */
    function memberPicker(initial) {
      const chosen = new Map();
      (initial || []).forEach((m) => chosen.set(m.type + '|' + m.id, m));

      const wrap = el('div', 'member-picker');
      const chips = el('div', 'member-chips');
      const input = textInput('', 'Name oder Gruppe suchen …');
      input.setAttribute('autocomplete', 'off');
      const results = el('div', 'member-results');
      results.hidden = true;

      // Alle angemeldeten Nutzer (ab 1.3.0): ersetzt die frueheren Quellen
      // der Verwaltung; waehlbar fuer Administratoren
      const ALL = 'all|*';
      let everyone = null;
      if (AudioArchive.shareAll || chosen.has(ALL)) {
        everyone = checkbox('Alle angemeldeten Nutzer', chosen.has(ALL));
        everyone.wrap.classList.add('member-all');
        chosen.delete(ALL);
        const sync = () => {
          const on = everyone.input.checked;
          chips.hidden = on;
          input.hidden = on;
          if (on) results.hidden = true;
        };
        everyone.input.addEventListener('change', sync);
        wrap.appendChild(everyone.wrap);
        // nach dem Einfuegen der uebrigen Teile
        setTimeout(sync, 0);
      }
      wrap.append(chips, input, results);

      function renderChips() {
        chips.textContent = '';
        if (chosen.size === 0) {
          chips.appendChild(el('span', 'panel-hint', 'Noch niemand ausgewählt.'));
          return;
        }
        chosen.forEach((member, id) => {
          const chip = el('span', 'member-chip');
          chip.appendChild(el('span', '', (member.type === 'group' ? 'Gruppe: ' : '') + member.label));
          const remove = el('button', 'member-chip-remove', '×');
          remove.type = 'button';
          remove.setAttribute('aria-label', member.label + ' entfernen');
          remove.addEventListener('click', () => { chosen.delete(id); renderChips(); });
          chip.appendChild(remove);
          chips.appendChild(chip);
        });
      }

      let timer = null;
      let seq = 0;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        const term = input.value.trim();
        if (term.length < 1) {
          results.hidden = true;
          return;
        }
        timer = setTimeout(async () => {
          const mine = ++seq;
          try {
            const data = await request(AudioArchive.api('members/search') + '?search=' + encodeURIComponent(term));
            if (mine !== seq) return; // veraltete Antwort
            results.textContent = '';
            const list = (data.results || []).filter((m) => !chosen.has(m.type + '|' + m.id));
            if (list.length === 0) {
              results.appendChild(el('p', 'panel-hint', 'Niemand gefunden.'));
            }
            list.forEach((member) => {
              const b = el('button', 'member-result', (member.type === 'group' ? 'Gruppe: ' : '') + member.label);
              b.type = 'button';
              b.addEventListener('click', () => {
                chosen.set(member.type + '|' + member.id, member);
                input.value = '';
                results.hidden = true;
                renderChips();
                input.focus();
              });
              results.appendChild(b);
            });
            results.hidden = false;
          } catch (err) {
            results.textContent = '';
            results.appendChild(el('p', 'panel-hint', err.message));
            results.hidden = false;
          }
        }, 250);
      });

      renderChips();
      return {
        wrap,
        value: () => (everyone && everyone.input.checked
          ? [{ type: 'all', id: '*' }]
          : Array.from(chosen.values()).map((m) => ({ type: m.type, id: m.id }))),
      };
    }

    /**
     * @param {object|null} share bestehende Freigabe oder null (neu)
     * @param {string} kind 'link' oder 'internal'
     */
    function openForm(share, kind) {
      const isNew = share === null;
      const isInternal = (isNew ? kind : share.kind) === 'internal';
      const st = isNew ? {} : share.settings;

      panel.hidden = false;
      panel.textContent = '';
      const heading = isNew
        ? (isInternal ? 'Mit Personen teilen: ' : 'Neuer Link: ') + folderName()
        : (isInternal ? 'Freigabe bearbeiten: ' : 'Link bearbeiten: ') + (share.folderName || folderName());
      panel.appendChild(el('h2', 'panel-title', heading));
      panel.appendChild(el('p', 'panel-hint', 'Umfasst den Ordner mit allen Unterordnern.'));

      // Zugang
      const access = group(isInternal ? 'Personen und Gruppen' : 'Zugang');
      let members = null;
      let password = null;
      let removePassword = null;
      let slug = null;
      let accessMode = null;
      let syncAccess = () => {};
      let accountsUi = null;

      if (isInternal) {
        members = memberPicker(isNew ? [] : share.members);
        access.appendChild(members.wrap);
        access.appendChild(el('p', 'panel-hint',
          'Sichtbar nur in dieser App, nicht in der Dateien-App.'));
      } else {
        // Wunschname
        slug = textInput(isNew ? '' : share.slug, 'z. B. vortraege-2026');
        slug.setAttribute('autocomplete', 'off');
        const preview = el('span', 'panel-hint share-slug-preview');
        const syncPreview = () => {
          const value = slugify(slug.value);
          preview.textContent = value
            ? linkBase() + value
            : (isNew ? 'Leer = zufällige Adresse (schwer zu erraten).' : 'Leer = zufällige Adresse.');
        };
        slug.addEventListener('input', syncPreview);
        syncPreview();
        const slugField = field('Wunschname im Link (optional)', slug);
        slugField.appendChild(preview);
        if (!isNew) {
          slugField.appendChild(el('span', 'panel-hint',
            'Wird der Name geändert, funktioniert der bisherige Link nicht mehr.'));
        }
        access.appendChild(slugField);

        // Zugangsart (ab 1.7.0): offen, gemeinsames Passwort oder persoenliche Konten
        accessMode = el('select', 'panel-input');
        [['open', 'Offen – jeder mit dem Link'],
          ['password', 'Gemeinsames Passwort'],
          ['accounts', 'Persönliche Konten (Name/E-Mail und eigenes Passwort)']].forEach(([value, label]) => {
          const opt = el('option', '', label);
          opt.value = value;
          accessMode.appendChild(opt);
        });
        accessMode.value = isNew ? 'open' : (share.accounts ? 'accounts' : (share.hasPassword ? 'password' : 'open'));
        const modeHint = el('span', 'panel-hint');
        access.appendChild(field('Zugang', accessMode));
        access.appendChild(modeHint);

        password = textInput('', (!isNew && share.hasPassword) ? 'Leer lassen = unverändert' : 'Passwort', 'password');
        password.autocomplete = 'new-password';
        const passwordField = field('Passwort', password,
          (!isNew && share.hasPassword) ? 'Ein Passwort ist gesetzt.' : 'Alle hören mit demselben Passwort zu.');
        access.appendChild(passwordField);
        removePassword = { input: { checked: false } };
        syncAccess = () => {
          const mode = accessMode.value;
          passwordField.hidden = mode !== 'password';
          // Gespeichertes Passwort nur bei "Offen" entfernen; bei Konten bleibt es fuer spaeter
          removePassword.input.checked = mode === 'open' && !isNew && share.hasPassword;
          modeHint.textContent = mode === 'open'
            ? 'Jeder mit dem Link kann zuhören. Wunschnamen sind leichter zu erraten.'
            : (mode === 'accounts'
              ? (isNew ? 'Die Personen trägst du nach dem Anlegen im Reiter „Konten“ ein.'
                : 'Die Personen verwaltest du im Reiter „Konten“.')
              : '');
          modeHint.hidden = modeHint.textContent === '';
          if (accountsUi) accountsUi.syncMode();
        };
        accessMode.addEventListener('change', syncAccess);
        syncAccess();
      }

      const expires = textInput(isNew ? '' : share.expires, '', 'date');
      expires.min = new Date().toISOString().slice(0, 10);
      access.appendChild(field('Ablaufdatum (optional)', expires,
        'Leer = unbegrenzt. Gilt bis einschließlich dieses Tages.'));
      // Eigene Notiz (ab 1.15.0) - nur der Ersteller sieht und aendert sie
      const note = isNew || share.own ? noteInput(st.note) : null;
      if (note) {
        access.appendChild(field('Notiz (optional)', note,
          'Nur für dich, z. B. an wen du den Link geschickt hast oder wofür er ist. Empfänger sehen sie nicht.'));
      }
      panel.appendChild(access);

      // Funktionen
      const functions = group('Funktionen');
      const offline = checkbox('Offline speichern erlauben', isNew ? true : st.featureOffline);
      const download = checkbox('Herunterladen als Datei erlauben', isNew ? false : st.featureDownload);
      // Unterordner als ZIP (ab 0.25.0) - die oberste Ebene der Freigabe nie
      const folderDownload = checkbox('Unterordner als ZIP herunterladen erlauben', isNew ? false : st.featureFolderDownload === true);
      functions.append(offline.wrap, download.wrap, folderDownload.wrap);
      // Wiederholen-Vorgabe fuer diesen Link (ab 0.28.0, Vikunja #2)
      const repeat = repeatSelect(st.repeatDefault || '');
      // Kommentare ueber diese Freigabe (ab 0.29.0, Vikunja #5) - nur, wenn die Verwaltung sie anbietet
      let comments = null;
      if (AudioArchive.commentsOffered) {
        comments = checkbox('Kommentare zu Aufnahmen erlauben', isNew ? false : st.featureComments === true);
        functions.append(comments.wrap, el('p', 'panel-hint',
          'Zuhörer können zu einer Aufnahme etwas schreiben (bei Links mit selbst gewähltem Namen). '
          + 'Die Kommentare stehen in Nextcloud bei der Datei; jeder Zuhörer sieht nur seine eigenen.'));
      }
      functions.appendChild(field('Wiederholen (Vorgabe)', repeat,
        'So steht der Wiederholen-Knopf beim Öffnen. Die Zuhörer können ihn selbst umstellen.'));
      // Weiterteilen (ab 0.26.0, Vikunja #8) - nur bei Personen und Gruppen;
      // wer ueber einen Link zuhoert, hat kein Konto und kann nie weiterteilen
      let reshare = null;
      if (isInternal) {
        reshare = checkbox('Empfänger dürfen weiterteilen', isNew ? false : st.allowReshare === true);
        functions.append(reshare.wrap, el('p', 'panel-hint',
          'Dann können die Personen den Ordner selbst mit anderen teilen – an Personen, Gruppen oder per Link. '
          + 'Wer nur über einen Link zuhört, kann nie weiterteilen. Wird der Schalter ausgeschaltet, gelten auch ihre Freigaben nicht mehr.'));
      }
      panel.appendChild(functions);

      // Aussehen
      const look = group('Aussehen');
      if (isInternal) {
        look.appendChild(el('p', 'panel-hint',
          'Die Personen können wählen, ob sie dieses Aussehen oder ihr eigenes sehen. Leere Felder übernehmen ihre eigene Darstellung.'));
      }
      const title = textInput(st.title, folderName());
      look.appendChild(field('Titel', title, isInternal ? 'Leer = Name des Ordners. Ein eigener Titel erscheint im Ordnerbaum und oben.' : 'Leer = Name des Ordners'));
      const subtitle = textInput(st.subtitle, '');
      look.appendChild(field('Zusatzzeile (optional)', subtitle));
      // Zusatzzeile beim Scrollen stehen lassen (ab 1.13.0)
      const subtitleFixed = checkbox('Zusatzzeile beim Scrollen stehen lassen', st.subtitleFixed === true);
      look.append(subtitleFixed.wrap, el('p', 'panel-hint',
        'Gilt auf dem Handy. Aus: Die Zeile scrollt mit der Liste nach oben weg, so bleibt mehr Platz für die Aufnahmen.'));
      // Text ueber den Aufnahmen (ab 0.31.0, Vikunja #39)
      // Ab 0.37.0 (Vikunja #49) mit Formatierungsleiste. Als <div>, nicht
      // per field() im <label> - dort loeste ein Klick den ersten Knopf aus.
      const notice = window.AARichText
        ? window.AARichText.create({ value: st.notice || '', label: 'Text über den Aufnahmen' })
        : null;
      {
        const wrap = el('div', 'panel-field');
        wrap.appendChild(el('span', 'panel-field-label', 'Text über den Aufnahmen (optional)'));
        if (notice) wrap.appendChild(notice.el);
        wrap.appendChild(el('span', 'panel-hint',
          'Steht über der Liste, z. B. ein Gruß oder ein Hinweis – mit Schriftart, Größe, Farbe und mehr. Leer = kein Text.'));
        look.appendChild(wrap);
      }
      // Text einklappbar - je Freigabe (ab 1.3.0; bis 1.18.0 mit ✕ ausblendbar)
      const noticeClosable = el('select', 'panel-input');
      [['', 'Vorgabe der Verwaltung (' + (AudioArchive.noticeClosableDefault ? 'ja' : 'nein') + ')'],
        ['yes', 'Ja – jeder kann ihn ein- und ausklappen'],
        ['no', 'Nein – der Text ist immer offen']].forEach(([value, label]) => {
        const opt = el('option', '', label);
        opt.value = value;
        noticeClosable.appendChild(opt);
      });
      noticeClosable.value = ['yes', 'no'].includes(st.noticeClosable) ? st.noticeClosable : '';
      look.appendChild(field('Text ein- und ausklappbar', noticeClosable,
        'Eingeklappt bleibt ein kleiner Knopf „Text anzeigen“. Das Gerät merkt sich die Wahl, bis der Text geändert wird.'));

      /*
       * Gestaltung der Freigabe (ab 0.17): dieselben vier wie persoenlich,
       * dazu "Vorgabe" (Administrator bzw. beim Empfaenger dessen eigene).
       * "Benutzerdefiniert" speichert die Werte in der Freigabe selbst.
       */
      let chosenDesign = st.design || '';
      if (chosenDesign === 'admin' && !AudioArchive.adminStyleOffered) chosenDesign = '';
      const classicThumb = AAStyle.classicThumb(AudioArchive.ncPrimary() ? '#' + AudioArchive.ncPrimary().replace('#', '') : '');
      const cardOptions = [
        { value: '', label: isInternal ? 'Vorgabe' : 'Standard', desc: isInternal ? 'Wie beim Empfänger' : 'Standard-Aussehen der App', style: AAStyle.DEFAULTS },
        { value: 'nextcloud', label: 'Klassisch', desc: 'Nextcloud-Design, Hell/Dunkel automatisch', style: classicThumb },
        { value: 'custom', label: 'Modern', desc: 'Rund mit Glaseffekt, Farben wählbar', style: AAStyle.DEFAULTS },
      ];
      if (AudioArchive.adminStyleOffered) {
        cardOptions.push({ value: 'admin', label: 'Vom Administrator', desc: 'Gestaltung des Administrators', style: AAStyle.DEFAULTS });
      }
      cardOptions.push({ value: 'defined', label: 'Benutzerdefiniert', desc: 'Alles selbst einstellen', style: st.style || AAStyle.DEFAULTS });

      const modernBox = el('div', 'share-design-modern');
      const definedBox = el('div', 'share-design-defined');
      const syncDesign = () => {
        modernBox.hidden = chosenDesign !== 'custom';
        definedBox.hidden = chosenDesign !== 'defined';
      };
      const cards = AAStyle.createDesignCards({
        name: 'share-design-' + (isNew ? 'new' : share.id),
        options: cardOptions,
        value: chosenDesign,
        onChange(value) {
          chosenDesign = value;
          syncDesign();
        },
      });
      look.appendChild(el('span', 'panel-field-label', 'Gestaltung'));
      look.appendChild(cards.el);

      // Vorschaubilder mit den echten Vorgaben des Administrators
      fetch(AudioArchive.api('user/settings'), { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data) return;
          const admin = data.admin || {};
          const adminModern = AAStyle.modernThumb({ accent: admin.themeAccent, bar: admin.themeBar, base: admin.themeBase });
          const adminStyle = data.adminStyle ? AAStyle.normalize(data.adminStyle) : null;
          if (adminStyle) cards.setThumb('admin', adminStyle);
          if (!isInternal) {
            cards.setThumb('', data.adminDesign === 'nextcloud' ? classicThumb
              : (data.adminDesign === 'admin' && adminStyle ? adminStyle : adminModern));
          }
          if (!ownColors.input.checked) cards.setThumb('custom', adminModern);
        })
        .catch(() => {});

      // Modern: Farben mit Vorlagen
      const ownColors = checkbox('Eigene Farben', !!(st.themeAccent || st.themeBar || st.themeBase));
      modernBox.appendChild(ownColors.wrap);
      const colorWrap = el('div', 'share-colors-wrap');
      const colorRow = el('div', 'panel-row share-colors');
      const colorInputs = {};
      const syncModernThumb = () => {
        if (!ownColors.input.checked) return;
        cards.setThumb('custom', AAStyle.modernThumb({
          accent: colorInputs.themeAccent.value, bar: colorInputs.themeBar.value, base: colorInputs.themeBase.value,
        }));
      };
      const palettes = AAStyle.createPalettePicker((p) => {
        ownColors.input.checked = true;
        colorInputs.themeAccent.value = p.accent;
        colorInputs.themeBar.value = p.bar;
        colorInputs.themeBase.value = p.base;
        syncColors();
      }, st.themeAccent ? { accent: st.themeAccent, bar: st.themeBar, base: st.themeBase } : null);
      colorWrap.appendChild(palettes.el);
      [['themeAccent', 'Akzent', AudioArchive.themeAccent], ['themeBar', 'Leisten', AudioArchive.themeBar], ['themeBase', 'Grundton', AudioArchive.themeBase]]
        .forEach(([keyName, label, fallback]) => {
          const input = el('input', 'panel-color');
          input.type = 'color';
          input.value = st[keyName] || fallback || '#888888';
          input.addEventListener('input', () => {
            palettes.mark({ accent: colorInputs.themeAccent.value, bar: colorInputs.themeBar.value, base: colorInputs.themeBase.value });
            syncModernThumb();
          });
          colorInputs[keyName] = input;
          const wrap = el('label', 'panel-color-field');
          wrap.append(input, el('span', 'panel-hint', label));
          colorRow.appendChild(wrap);
        });
      colorWrap.appendChild(colorRow);
      modernBox.appendChild(colorWrap);
      const syncColors = () => {
        colorWrap.hidden = !ownColors.input.checked;
        syncModernThumb();
      };
      ownColors.input.addEventListener('change', syncColors);
      syncColors();
      look.appendChild(modernBox);

      // Benutzerdefiniert: Editor
      const editor = AAStyle.createEditor({
        value: st.style || AAStyle.DEFAULTS,
        onChange(style) { cards.setThumb('defined', style); },
      });
      definedBox.appendChild(editor.el);
      look.appendChild(definedBox);
      syncDesign();

      // Hintergrundbild - braucht eine gespeicherte Freigabe
      const bgState = el('p', 'panel-hint');
      look.appendChild(el('span', 'panel-field-label', 'Hintergrundbild'));
      look.appendChild(bgState);
      if (isNew) {
        bgState.textContent = 'Nach dem Anlegen einstellbar.';
      } else {
        const bgRow = el('div', 'panel-row');
        const pick = el('label', 'panel-button', 'Bild wählen …');
        const file = document.createElement('input');
        file.type = 'file';
        file.accept = 'image/png,image/jpeg,image/webp';
        file.hidden = true;
        pick.appendChild(file);
        const removeBg = button('Entfernen', '', async () => {
          try {
            await request(AudioArchive.api('shares/' + share.id + '/background/remove'), { method: 'POST' });
            share.hasBackground = false;
            syncBg();
          } catch (err) { bgState.textContent = err.message; }
        });
        const syncBg = () => {
          removeBg.hidden = !share.hasBackground;
          bgState.textContent = share.hasBackground
            ? 'Eigenes Bild gesetzt – gilt in allen Gestaltungen.'
            : 'Kein eigenes Bild – es gilt die Vorgabe.';
        };
        file.addEventListener('change', async () => {
          if (!file.files[0]) return;
          const form = new FormData();
          form.append('file', file.files[0]);
          bgState.textContent = 'Wird hochgeladen …';
          try {
            await request(AudioArchive.api('shares/' + share.id + '/background'), { method: 'POST', body: form });
            share.hasBackground = true;
            syncBg();
          } catch (err) {
            bgState.textContent = err.message;
          } finally {
            file.value = '';
          }
        });
        bgRow.append(pick, removeBg);
        look.appendChild(bgRow);
        syncBg();
      }

      /*
       * Bild fuer Aufnahmen ohne Cover (ab 0.20): eines der mitgelieferten
       * Zeichen (randlos in der Leistenfarbe der Freigabe) oder ein eigenes
       * Bild. "Standard" = Archiv-Liste mit Lautsprecher.
       */
      let chosenCover = st.coverIcon || '';
      if (chosenCover === 'custom' && (isNew || !share.hasCoverImage)) chosenCover = '';
      look.appendChild(el('span', 'panel-field-label', 'Bild bei Aufnahmen ohne Cover'));
      const coverCards = el('div', 'aa-design-cards aa-cover-cards');
      const coverName = 'share-cover-' + (isNew ? 'new' : share.id);
      const coverInputs = {};
      [
        ['', 'Standard', 'speaker'],
        ['badge', 'Lautsprecher rund', 'badge'],
        ['box', 'Box', 'box'],
        ['phones', 'Kopfhörer', 'phones'],
        ['play', 'Abspielen', 'play'],
        ['mic', 'Mikrofon', 'mic'],
        ['custom', 'Eigenes Bild', ''],
      ].forEach(([value, label, icon]) => {
        const card = el('label', 'aa-design-card aa-cover-card');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = coverName;
        input.value = value;
        input.checked = value === chosenCover;
        input.addEventListener('change', () => { if (input.checked) chosenCover = value; });
        coverInputs[value] = input;
        const thumb = el('span', 'aa-cover-thumb');
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        if (icon) img.src = AudioArchive.iconUrl('cover' + icon + '-512');
        thumb.appendChild(img);
        card.append(input, thumb, el('span', 'aa-design-card-name', label));
        coverCards.appendChild(card);
      });
      look.appendChild(coverCards);
      const coverState = el('p', 'panel-hint');
      look.appendChild(coverState);
      const customInput = coverInputs.custom;
      const customImg = customInput.parentElement.querySelector('img');
      const syncCustom = () => {
        const has = !isNew && share.hasCoverImage && share.coverImageUrl;
        customInput.disabled = !has;
        customInput.parentElement.classList.toggle('is-empty', !has);
        if (has) customImg.src = new URL(share.coverImageUrl, location.href).href;
        else customImg.removeAttribute('src');
      };
      if (isNew) {
        coverState.textContent = 'Die Farbe folgt der Gestaltung der Freigabe. Ein eigenes Bild lässt sich nach dem Anlegen hochladen.';
      } else {
        const coverRow = el('div', 'panel-row');
        const coverPick = el('label', 'panel-button', 'Eigenes Bild wählen …');
        const coverFile = document.createElement('input');
        coverFile.type = 'file';
        coverFile.accept = 'image/png,image/jpeg,image/webp';
        coverFile.hidden = true;
        coverPick.appendChild(coverFile);
        const removeCover = button('Eigenes Bild entfernen', '', async () => {
          try {
            await request(AudioArchive.api('shares/' + share.id + '/coverimage/remove'), { method: 'POST' });
            share.hasCoverImage = false;
            share.coverImageUrl = '';
            if (chosenCover === 'custom') {
              chosenCover = '';
              coverInputs[''].checked = true;
            }
            syncCoverRow();
          } catch (err) { coverState.textContent = err.message; }
        });
        const syncCoverRow = () => {
          removeCover.hidden = !share.hasCoverImage;
          syncCustom();
          coverState.textContent = share.hasCoverImage
            ? 'Eigenes Bild vorhanden – quadratisch wirkt es am besten. Die Farbe der Zeichen folgt der Gestaltung der Freigabe.'
            : 'Die Farbe folgt der Gestaltung der Freigabe. Eigenes Bild: PNG, JPEG oder WebP, am besten quadratisch.';
        };
        coverFile.addEventListener('change', async () => {
          if (!coverFile.files[0]) return;
          const form = new FormData();
          form.append('file', coverFile.files[0]);
          coverState.textContent = 'Wird hochgeladen …';
          try {
            const data = await request(AudioArchive.api('shares/' + share.id + '/coverimage'), { method: 'POST', body: form });
            share.hasCoverImage = true;
            share.coverImageUrl = (data && data.share && data.share.coverImageUrl) || '';
            syncCoverRow();
            // Hochgeladen = gewuenscht: gleich auswaehlen, gilt mit "Speichern"
            chosenCover = 'custom';
            customInput.checked = true;
            coverState.textContent = 'Bild hochgeladen – mit „Speichern“ wird es verwendet.';
          } catch (err) {
            coverState.textContent = err.message;
          } finally {
            coverFile.value = '';
          }
        });
        coverRow.append(coverPick, removeCover);
        look.appendChild(coverRow);
        syncCoverRow();
      }
      if (isNew) syncCustom();
      panel.appendChild(look);

      // Namensmuster (ab 1.2.0, Vikunja #67), Baukasten ab 1.4.0 (#72): Namen anders anzeigen.
      // Vorschau mit den Namen des geoeffneten Ordners.
      let rulesEditor = null;
      let namesGroup = null;
      if (window.AANameRules) {
        const names = group('Namen anzeigen');
        namesGroup = names;
        const samples = (currentEntries || []).map((e) => ({ name: e.name, kind: e.type === 'dir' ? 'dir' : 'file' }));
        // Vorschau auch mit den Namen aller Unterordner (ab 1.2.4)
        const namesFrom = { path: view.path, source: view.source };
        const loadGroups = () => fetch(AudioArchive.namesUrl(namesFrom.path, namesFrom.source), { credentials: 'same-origin' })
          .then((res) => (res.ok ? res.json() : { groups: [] }))
          .then((data) => (Array.isArray(data.groups) ? data.groups : []));
        rulesEditor = window.AANameRules.editor(Array.isArray(st.nameRules) ? st.nameRules : [], samples,
          offlineMode ? null : loadGroups, () => { if (rulesEditor) previewNames(rulesEditor.value()); });
        names.appendChild(rulesEditor.el);
        panel.appendChild(names);
      }

      const error = el('p', 'panel-error');
      error.hidden = true;
      panel.appendChild(error);

      const saveLabel = isNew ? (isInternal ? 'Teilen' : 'Link anlegen') : 'Speichern';
      // Speichern liefert true/false (ab 1.5.0 auch fuer die Rueckfrage beim Verlassen)
      const doSave = async () => {
        showError(error, '');
        const settings = {
          title: title.value,
          subtitle: subtitle.value,
          subtitleFixed: subtitleFixed.input.checked,
          notice: notice ? notice.value : (st.notice || ''),
          noticeClosable: noticeClosable.value,
          design: chosenDesign,
          // Werte fuer "Benutzerdefiniert": bei Wahl, und bereits vorhandene
          // bleiben erhalten, wenn voruebergehend anders gewaehlt wird
          style: (chosenDesign === 'defined' || st.style) ? editor.get() : null,
          themeAccent: ownColors.input.checked ? colorInputs.themeAccent.value : '',
          themeBar: ownColors.input.checked ? colorInputs.themeBar.value : '',
          themeBase: ownColors.input.checked ? colorInputs.themeBase.value : '',
          featureOffline: offline.input.checked,
          featureDownload: download.input.checked,
          featureFolderDownload: folderDownload.input.checked,
          allowReshare: reshare ? reshare.input.checked : false,
          repeatDefault: repeat.value,
          featureComments: comments ? comments.input.checked : st.featureComments === true,
          coverIcon: chosenCover,
          nameRules: rulesEditor ? rulesEditor.value() : (st.nameRules || []),
          access: accessMode && accessMode.value === 'accounts' ? 'accounts' : '',
          ...statsUi.value(),
          ...(note ? { note: note.value } : {}),
        };
        if (accessMode && accessMode.value === 'password' && !password.value && (isNew || !share.hasPassword)) {
          showError(error, 'Bitte ein Passwort eingeben – oder unter „Zugang“ „Offen“ wählen.');
          showTab('access');
          return false;
        }
        const rulesError = rulesEditor ? rulesEditor.error() : '';
        if (rulesError) {
          showError(error, 'Namensmuster: ' + rulesError);
          showTab('names');
          return false;
        }
        if (isInternal && members.value().length === 0) {
          showError(error, 'Bitte mindestens eine Person oder Gruppe auswählen.');
          showTab('access');
          return false;
        }
        const body = { settings, expires: expires.value };
        if (isInternal) {
          body.members = members.value();
        } else {
          body.slug = slug.value;
          body.password = accessMode.value === 'password' ? password.value : '';
        }
        save.disabled = true;
        try {
          let data;
          if (isNew) {
            data = await request(AudioArchive.api('shares'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...body,
                kind: isInternal ? 'internal' : 'link',
                source: view.source,
                path: view.path,
              }),
            });
          } else {
            if (!isInternal) body.removePassword = removePassword ? removePassword.input.checked : false;
            data = await request(AudioArchive.api('shares/' + share.id), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            });
          }
          sharesChanged();
          openList(data.share ? data.share.id : null);
          return true;
        } catch (err) {
          showError(error, err.message);
          save.disabled = false;
          return false;
        }
      };
      const save = button(saveLabel, 'panel-button--primary', () => { doSave(); });


      const row = el('div', 'panel-row panel-actions');
      row.append(save, button('Abbrechen', '', () => openList()));
      panel.appendChild(row);

      // Tabs statt eines langen Formulars (ab 1.5.0, Vikunja #73)
      // Konten (nur Links) und Statistik (ab 1.7.0) brauchen eine gespeicherte Freigabe
      if (!isNew && !isInternal) accountsUi = accountsPane(share, () => accessMode.value);
      const statsUi = statsSettings(st, isNew);
      if (accountsUi) panel.insertBefore(accountsUi.el, error);
      if (statsUi) panel.insertBefore(statsUi.el, error);
      const lazy = { accounts: accountsUi };
      const panes = [['access', 'Zugang', access], ['functions', 'Funktionen', functions],
        ['look', 'Aussehen', look], ['names', 'Namen', namesGroup],
        ['accounts', 'Konten', accountsUi && accountsUi.el], ['stats', 'Statistik', statsUi && statsUi.el]].filter((x) => x[2]);
      const tabBar = el('div', 'panel-tabs');
      tabBar.setAttribute('role', 'tablist');
      const tabButtons = {};
      panes.forEach(([id, label, pane]) => {
        const t = el('button', 'panel-tab', label);
        t.type = 'button';
        t.setAttribute('role', 'tab');
        t.addEventListener('click', () => showTab(id));
        tabButtons[id] = t;
        tabBar.appendChild(t);
        pane.classList.add('panel-tab-pane');
        pane.setAttribute('role', 'tabpanel');
      });
      panel.insertBefore(tabBar, panes[0][2]);
      function showTab(id) {
        if (!tabButtons[id]) id = panes[0][0];
        lastTab = id;
        if (lazy[id]) lazy[id].load();
        panes.forEach(([pid, , pane]) => {
          const on = pid === id;
          pane.hidden = !on;
          tabButtons[pid].classList.toggle('is-active', on);
          tabButtons[pid].setAttribute('aria-selected', on ? 'true' : 'false');
        });
      }
      showTab(isNew ? 'access' : lastTab);

      // Offen bleiben in den Unterordnern; Aenderungen merken (ab 1.5.0)
      formState = {
        source: view.source,
        path: view.path,
        dirty: false,
        save: doSave,
      };
      const markDirty = () => { if (formState) formState.dirty = true; };
      panel.addEventListener('input', markDirty);
      panel.addEventListener('change', markDirty);
      if (rulesEditor) previewNames(rulesEditor.value());
      panel.scrollIntoView({ block: 'nearest' });
    }

    if (enabled) {
      shareBtn.addEventListener('click', () => {
        if (panel.hidden) openList(); else close();
      });
    }

    /** Aus "Meine Freigaben": zum Ordner wechseln und die Freigaben dort zeigen. */
    function openFromList(share, edit = false) {
      if (share.missing) {
        window.alert(share.via
          ? 'Diese Freigabe gilt nicht mehr: Der Ordner ist nicht mehr mit dir geteilt oder Weiterteilen ist nicht mehr erlaubt. Du kannst sie unter „Meine Freigaben“ löschen.'
          : 'Der Ordner dieser Freigabe existiert nicht mehr. Du kannst sie unter „Meine Freigaben“ löschen.');
        return;
      }
      const target = targetOf(share);
      openFolderShares(target.source, target.path, share.id, edit);
    }

    return {
      fetchOwn,
      nameOf,
      sortShares,
      giveButton,
      openOverview,
      closeOverview,
      openFromList,

      /** Beim Start: welche Ordner sind schon geteilt? (Symbole in Liste und Baum) */
      init() {
        if (enabled && !offlineMode) fetchOwn().catch(() => null);
      },

      /** Nach jedem Ordnerwechsel: Knopf zeigen/verbergen, Panel schliessen. */
      onFolderLoaded() {
        IncomingBar.update();
        // Ordner als ZIP (ab 0.25.0): nur Unterordner, nur mit Verbindung
        const zipOk = features.folderDownload === true && !offlineMode && view.path !== '';
        zipBtn.hidden = !zipOk;
        zipBtn.href = zipOk ? AudioArchive.zipUrl(view.path, view.source) : '#';
        if (!enabled) {
          shareBtn.hidden = true;
          actions.hidden = !zipOk;
          return;
        }
        const shareable = canGive(view.source, view.path);
        shareBtn.hidden = !shareable;
        actions.hidden = !shareable && !zipOk;

        // Ab 1.6.0 nur die Liste mit dieser Freigabe hervorgehoben, nicht
        // gleich das Formular - bearbeitet wird ueber "Bearbeiten"
        if (showPending()) return;
        // Formular bleibt offen, solange man im geteilten Ordner bleibt (ab 1.5.0)
        if (formState && inScope(view.source, view.path)) return;
        close();
      },

      /** Sprung aus den persoenlichen Einstellungen (#share=<id>, ab 0.26.0). */
      async openById(id) {
        try {
          const share = (await fetchOwn()).find((s) => s.id === id);
          if (share) openFromList(share);
        } catch (err) {
          // nicht erreichbar: dann eben die normale Ansicht
        }
      },
    };
  })();

  // ------------------------------------------------------------------
  // Persoenliche Darstellung (Zahnrad, nur angemeldet)
  //
  // Seit 0.13 alle Oberflaechen-Einstellungen: Gestaltung, Titel,
  // Zusatzzeile, Farben und Hintergrundbild. Sie gelten nur fuer die eigene
  // Ansicht, dazu der eigene Text ueber den Aufnahmen (ab 0.31.0). Das
  // BETA-Schild schaltet nur der Administrator.
  // Nach dem Uebernehmen wird die Seite neu geladen: Gestaltung und Bild
  // setzt der Server bereits beim Ausliefern, so steht alles sofort richtig
  // da - auch in der installierten App und im Offline-Start.
  // ------------------------------------------------------------------
  const userSettingsBtn = document.getElementById('user-settings-btn');
  const userSettingsPanel = document.getElementById('user-settings');

  if (AudioArchive.userSettings && userSettingsBtn && userSettingsPanel) {
    userSettingsBtn.hidden = false;

    const usError = document.getElementById('us-error');
    const usBackgroundState = document.getElementById('us-background-state');
    const usBackgroundFile = document.getElementById('us-background-file');
    const usBackgroundRemove = document.getElementById('us-background-remove');
    const usTitle = document.getElementById('us-title');
    const usSubtitle = document.getElementById('us-subtitle');
    // ab 0.31.0; ab 0.37.0 (Vikunja #49) mit Formatierungsleiste
    const usNoticeField = document.getElementById('us-notice');
    const usNotice = (usNoticeField && window.AARichText) ? window.AARichText.attach(usNoticeField) : usNoticeField;
    const usOwnColors = document.getElementById('us-own-colors');
    const usColors = document.getElementById('us-colors');
    const usModern = document.getElementById('us-modern');
    const usDefined = document.getElementById('us-defined');
    const usCardsMount = document.getElementById('us-design-cards');
    const usDesignHint = document.getElementById('us-design-hint');
    const usColorInputs = {
      themeAccent: document.getElementById('us-accent'),
      themeBar: document.getElementById('us-bar'),
      themeBase: document.getElementById('us-base'),
    };
    let usChanged = false;
    let usSaved = false;

    /*
     * Zustand des Panels (ab 0.17). Vier Gestaltungen plus "Vorgabe":
     *   ''          Vorgabe des Administrators
     *   'nextcloud' Klassisch
     *   'custom'    Modern (Farben waehlbar, mit Vorlagen)
     *   'admin'     vom Administrator bereitgestellt (nur wenn angeboten)
     *   'defined'   benutzerdefiniert (Editor)
     * Jede Aenderung wird sofort als Vorschau auf der Seite gezeigt.
     */
    const us = {
      loaded: null,     // Antwort von api/user/settings
      design: '',
      cards: null,
      palettes: null,
      editor: null,
    };

    const DESIGN_NAMES = {
      nextcloud: 'Klassisch',
      custom: 'Modern',
      admin: 'Vom Administrator',
      defined: 'Benutzerdefiniert',
    };

    function usShowError(message) {
      usError.textContent = message || '';
      usError.hidden = !message;
    }

    function usShowBackground(has) {
      usBackgroundRemove.hidden = !has;
      usBackgroundState.textContent = has
        ? 'Eigenes Bild gesetzt. Es gilt in allen Gestaltungen.'
        : 'Kein eigenes Bild.';
    }

    /** Schreibender Aufruf mit Nextclouds Anfrage-Token. */
    async function usRequest(name, options) {
      const res = await fetch(AudioArchive.api(name), {
        credentials: 'same-origin',
        ...options,
        headers: { requesttoken: AudioArchive.requestToken, ...(options.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || (res.status === 412
          ? 'Sitzung abgelaufen – bitte die Seite neu laden.'
          : 'Speichern fehlgeschlagen.'));
      }
      return data;
    }

    /** Farben fuer "Modern": eigene, sonst die des Administrators. */
    function modernColors() {
      const admin = (us.loaded && us.loaded.admin) || {};
      if (usOwnColors.checked) {
        return {
          themeAccent: usColorInputs.themeAccent.value,
          themeBar: usColorInputs.themeBar.value,
          themeBase: usColorInputs.themeBase.value,
        };
      }
      return {
        themeAccent: admin.themeAccent || AudioArchive.themeAccent,
        themeBar: admin.themeBar || AudioArchive.themeBar,
        themeBase: admin.themeBase || AudioArchive.themeBase,
      };
    }

    /** Aussehen, das eine Wahl ergibt - fuer die Vorschau auf der Seite. */
    function lookFor(choice) {
      const data = us.loaded || {};
      let design = choice;
      if (design === '' || (design === 'admin' && !data.adminStyleOffered)) {
        design = data.adminDesign || 'custom';
      }
      const look = { design, style: null, ...modernColors() };
      if (design === 'admin') look.style = data.adminStyle || AAStyle.DEFAULTS;
      if (design === 'defined') look.style = us.editor ? us.editor.get() : (data.style || AAStyle.DEFAULTS);
      return look;
    }

    function usPreview() {
      Look.preview(lookFor(us.design));
    }

    function syncSections() {
      usModern.hidden = us.design !== 'custom';
      usDefined.hidden = us.design !== 'defined';
      usColors.hidden = !usOwnColors.checked;
      const data = us.loaded || {};
      if (us.design === '') {
        usDesignHint.textContent = 'Es gilt das Standard-Aussehen der App – derzeit „'
          + (DESIGN_NAMES[data.adminDesign] || 'Modern') + '“.';
        usDesignHint.hidden = false;
      } else if (us.design === 'nextcloud') {
        usDesignHint.textContent = 'Farben, Hintergrund und Schrift kommen von Nextcloud und wechseln mit Hell/Dunkel.';
        usDesignHint.hidden = false;
      } else if (us.design === 'admin') {
        usDesignHint.textContent = 'Vom Administrator gestaltet – ändert er sie, siehst du das automatisch.';
        usDesignHint.hidden = false;
      } else {
        usDesignHint.hidden = true;
      }
    }

    function updateModernThumb() {
      if (!us.cards) return;
      const c = modernColors();
      us.cards.setThumb('custom', AAStyle.modernThumb({ accent: c.themeAccent, bar: c.themeBar, base: c.themeBase }));
    }

    function buildDesignUi(data) {
      usCardsMount.textContent = '';
      const admin = data.admin || {};
      const adminModern = AAStyle.modernThumb({ accent: admin.themeAccent, bar: admin.themeBar, base: admin.themeBase });
      const classic = AAStyle.classicThumb(AudioArchive.ncPrimary() ? '#' + AudioArchive.ncPrimary().replace('#', '') : '');
      const adminStyle = data.adminStyle ? AAStyle.normalize(data.adminStyle) : AAStyle.DEFAULTS;
      const defaultThumb = data.adminDesign === 'nextcloud' ? classic
        : (data.adminDesign === 'admin' ? adminStyle : adminModern);

      const options = [
        { value: '', label: 'Standard', desc: 'Standard-Aussehen der App', style: defaultThumb },
        { value: 'nextcloud', label: 'Klassisch', desc: 'Nextcloud-Design, Hell/Dunkel automatisch', style: classic },
        { value: 'custom', label: 'Modern', desc: 'Rund mit Glaseffekt, Farben wählbar', style: adminModern },
      ];
      if (data.adminStyleOffered) {
        options.push({ value: 'admin', label: 'Vom Administrator', desc: 'Gestaltung des Administrators', style: adminStyle });
      }
      options.push({ value: 'defined', label: 'Benutzerdefiniert', desc: 'Alles selbst einstellen', style: data.style || AAStyle.DEFAULTS });

      us.cards = AAStyle.createDesignCards({
        name: 'us-design',
        options,
        value: us.design,
        onChange(value) {
          us.design = value;
          syncSections();
          usPreview();
        },
      });
      usCardsMount.appendChild(us.cards.el);

      // Farbvorlagen fuer Modern
      const paletteMount = document.getElementById('us-palettes');
      paletteMount.textContent = '';
      us.palettes = AAStyle.createPalettePicker((p) => {
        usOwnColors.checked = true;
        usColorInputs.themeAccent.value = p.accent;
        usColorInputs.themeBar.value = p.bar;
        usColorInputs.themeBase.value = p.base;
        syncSections();
        updateModernThumb();
        usPreview();
      }, null);
      paletteMount.appendChild(us.palettes.el);

      // Editor fuer Benutzerdefiniert
      const editorMount = document.getElementById('us-editor');
      editorMount.textContent = '';
      us.editor = AAStyle.createEditor({
        value: data.style || AAStyle.DEFAULTS,
        imageUrl: AudioArchive.backgroundUrl || '',
        onChange(style) {
          us.cards.setThumb('defined', style);
          if (us.design === 'defined') usPreview();
        },
      });
      editorMount.appendChild(us.editor.el);
    }

    function markPalette() {
      if (!us.palettes) return;
      us.palettes.mark(usOwnColors.checked ? {
        accent: usColorInputs.themeAccent.value,
        bar: usColorInputs.themeBar.value,
        base: usColorInputs.themeBase.value,
      } : null);
    }

    usOwnColors.addEventListener('change', () => {
      syncSections();
      markPalette();
      updateModernThumb();
      usPreview();
    });
    Object.values(usColorInputs).forEach((input) => {
      input.addEventListener('input', () => {
        markPalette();
        updateModernThumb();
        usPreview();
      });
    });

    /*
     * Ordner im Ordnerbaum (ab 1.16.0): Haekchenbaum. Gespeichert wird nur,
     * was ausgeblendet ist - neue Ordner erscheinen dadurch von selbst.
     */
    const usFolders = (() => {
      const tree = document.getElementById('us-folder-tree');
      const state = document.getElementById('us-folders-state');
      const keyOf = (e) => e.source + '|' + e.path;
      let hidden = new Set();
      let changed = false;
      let rows = [];

      function showState() {
        const n = hidden.size;
        state.textContent = n === 0 ? 'Alle Ordner werden angezeigt.'
          : (n === 1 ? '1 Ordner ausgeblendet.' : n + ' Ordner ausgeblendet.');
        // Unter einem ausgeblendeten Ordner ist alles ausgeblendet
        rows.forEach((row) => {
          const on = isOn(row);
          row.box.checked = on;
          row.li.classList.toggle('is-off', !on);
        });
        // Strich statt Haken: angezeigt, aber nicht alles darin
        const partly = (row) => row.children.some((c) => !isOn(c) || partly(c));
        rows.forEach((row) => { row.box.indeterminate = isOn(row) && partly(row); });
      }

      function isOn(row) {
        for (let p = row; p; p = p.parent) if (hidden.has(p.key)) return false;
        return true;
      }

      /**
       * Ordner anzeigen. Liegt er in einem ausgeblendeten (ab 1.17.0), wird
       * der Weg dorthin mit eingeblendet - die Nachbarn bleiben aus. So
       * genuegt ein Klick fuer "nur dieser Ordner".
       */
      function show(row) {
        const way = [];
        for (let p = row; p; p = p.parent) way.unshift(p);
        const first = way.findIndex((p) => hidden.has(p.key));
        for (let i = first; i >= 0 && i < way.length - 1; i++) {
          hidden.delete(way[i].key);
          way[i].children.forEach((c) => { if (c !== way[i + 1]) hidden.add(c.key); });
        }
        hidden.delete(row.key);
      }

      function add(list, entry, parent) {
        const li = document.createElement('li');
        const line = document.createElement('div');
        line.className = 'us-folder-row';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'tree-toggle' + (entry.hasChildren ? '' : ' is-empty');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Unterordner von ' + entry.label);
        toggle.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        const name = document.createElement('span');
        name.textContent = entry.label;
        label.append(box, name);
        line.append(toggle, label);
        const sub = document.createElement('ul');
        sub.hidden = true;
        li.append(line, sub);
        list.appendChild(li);
        const row = { key: keyOf(entry), box, li, parent, children: [] };
        rows.push(row);
        if (parent) parent.children.push(row);
        box.addEventListener('change', () => {
          if (box.checked) show(row); else hidden.add(row.key);
          changed = true;
          showState();
        });
        let loaded = false;
        toggle.addEventListener('click', async () => {
          const open = sub.hidden;
          sub.hidden = !open;
          toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          if (!open || loaded) return;
          loaded = true;
          sub.innerHTML = '<li class="tree-status">Wird geladen …</li>';
          try {
            const children = entry.children || await Tree.subfolders(entry.source, entry.path);
            sub.textContent = '';
            children.forEach((c) => add(sub, c, row));
            if (children.length === 0) toggle.classList.add('is-empty');
            showState();
          } catch (err) {
            loaded = false;
            sub.innerHTML = '<li class="tree-status">Nicht erreichbar</li>';
          }
        });
      }

      document.getElementById('us-folders-all').addEventListener('click', () => {
        if (hidden.size) changed = true;
        hidden.clear();
        showState();
      });

      return {
        async load(list) {
          hidden = new Set(Array.isArray(list) ? list : []);
          changed = false;
          rows = [];
          const choices = await Tree.choices();
          tree.textContent = '';
          rows = [];
          choices.forEach((c) => add(tree, c, null));
          showState();
        },
        /** Neue Auswahl oder undefined (unveraendert: nicht mitschicken). */
        value: () => (changed ? [...hidden] : undefined),
      };
    })();

    async function openUserSettings() {
      usShowError('');
      usSaved = false;
      userSettingsPanel.hidden = false;
      userSettingsPanel.scrollIntoView({ block: 'nearest' });
      try {
        const res = await fetch(AudioArchive.api('user/settings'), { credentials: 'same-origin' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '');
        us.loaded = data;
        us.design = data.design || '';
        // "Vom Administrator" gewaehlt, aber nicht mehr angeboten: Vorgabe
        if (us.design === 'admin' && !data.adminStyleOffered) us.design = '';

        const values = data.values || {};
        const admin = data.admin || {};
        usTitle.value = values.title || '';
        usTitle.placeholder = 'Meine Dateien';
        usSubtitle.value = values.subtitle || '';
        usSubtitle.placeholder = '';
        usNotice.value = data.notice || '';
        usNotice.placeholder = '';
        const ownColors = !!(values.themeAccent || values.themeBar || values.themeBase);
        usOwnColors.checked = ownColors;
        Object.keys(usColorInputs).forEach((keyName) => {
          usColorInputs[keyName].value = values[keyName] || admin[keyName] || '#888888';
        });

        buildDesignUi(data);
        markPalette();
        updateModernThumb();
        syncSections();
        usShowBackground(data.hasBackground === true);
        usFolders.load(data.hiddenFolders);
        // Favoriten persoenlich ein/aus (ab 0.24.0)
        document.getElementById('us-favorites-wrap').hidden = data.favoritesOffered !== true;
        document.getElementById('us-favorites').checked = data.favorites !== false;
        // Wiederholen-Vorgabe persoenlich (ab 0.28.0, Vikunja #2)
        const usRepeat = document.getElementById('us-repeat');
        usRepeat.replaceChildren(...repeatDefaultSelect(data.repeatDefault || '', 'Vorgabe der Verwaltung').children);
        usRepeat.value = data.repeatDefault || '';
        // Kommentare/Bewertung persoenlich (ab 0.29.0, Vikunja #5)
        document.getElementById('us-comments-wrap').hidden = data.commentsOffered !== true;
        document.getElementById('us-comments').checked = data.comments !== false;
        document.getElementById('us-rating-wrap').hidden = !(data.commentsOffered === true && data.ratingOffered !== false);
        document.getElementById('us-rating').checked = data.rating !== false;
      } catch (err) {
        usShowError('Einstellungen konnten nicht geladen werden (keine Verbindung?).');
      }
    }

    function closeUserSettings() {
      userSettingsPanel.hidden = true;
      // Nicht uebernommene Vorschau zuruecknehmen
      if (!usSaved) Look.endPreview();
      // Ein neues oder entferntes Bild zeigt sich erst nach dem Neuladen
      if (usChanged) location.reload();
    }

    userSettingsBtn.addEventListener('click', () => {
      if (userSettingsPanel.hidden) openUserSettings(); else closeUserSettings();
    });
    document.getElementById('us-cancel').addEventListener('click', closeUserSettings);

    document.getElementById('us-save').addEventListener('click', async () => {
      usShowError('');
      const payload = {
        design: us.design,
        title: usTitle.value,
        subtitle: usSubtitle.value,
        notice: usNotice.value,
        themeAccent: usOwnColors.checked ? usColorInputs.themeAccent.value : '',
        themeBar: usOwnColors.checked ? usColorInputs.themeBar.value : '',
        themeBase: usOwnColors.checked ? usColorInputs.themeBase.value : '',
      };
      // Benutzerdefinierte Werte immer mitsichern - auch wenn gerade eine
      // andere Gestaltung gewaehlt ist, bleiben sie so fuer spaeter erhalten
      if (us.editor) payload.style = us.editor.get();
      if (!document.getElementById('us-favorites-wrap').hidden) {
        payload.favorites = document.getElementById('us-favorites').checked;
      }
      payload.hiddenFolders = usFolders.value();
      payload.repeatDefault = document.getElementById('us-repeat').value;
      if (!document.getElementById('us-comments-wrap').hidden) {
        payload.comments = document.getElementById('us-comments').checked;
      }
      if (!document.getElementById('us-rating-wrap').hidden) {
        payload.rating = document.getElementById('us-rating').checked;
      }
      try {
        await usRequest('user/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        usSaved = true;
        location.reload();
      } catch (err) {
        usShowError(err.message);
      }
    });

    usBackgroundFile.addEventListener('change', async () => {
      const file = usBackgroundFile.files[0];
      if (!file) return;
      usShowError('');
      usBackgroundState.textContent = 'Wird hochgeladen …';
      const form = new FormData();
      form.append('file', file);
      try {
        await usRequest('user/background', { method: 'POST', body: form });
        usChanged = true;
        usShowBackground(true);
      } catch (err) {
        usShowError(err.message);
        usShowBackground(!usBackgroundRemove.hidden);
      } finally {
        usBackgroundFile.value = '';
      }
    });

    usBackgroundRemove.addEventListener('click', async () => {
      usShowError('');
      try {
        await usRequest('user/background/remove', { method: 'POST' });
        usChanged = true;
        usShowBackground(false);
      } catch (err) {
        usShowError(err.message);
      }
    });
  }

  // ------------------------------------------------------------------
  // Start
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // Versionsanzeige (ab 0.15.2): unten in der Liste und in der Darstellung.
  // Offline gestartet zeigt sie die Fassung, die gerade tatsaechlich laeuft
  // (die gespeicherte Seite) - genau das ist bei Rueckfragen gefragt.
  // ------------------------------------------------------------------
  (() => {
    if (!AudioArchive.appVersion) return;
    const text = 'Audio Archive · Version ' + AudioArchive.appVersion;
    const footer = document.getElementById('app-version');
    if (footer) {
      footer.textContent = text;
      footer.hidden = false;
    }
    const panel = document.getElementById('us-version');
    if (panel) panel.textContent = text;
    /*
     * Auch auf dem Anmelde-Bildschirm, unter dem Anmeldefeld (ab 0.19.2,
     * Wunsch des Nutzers) - so laesst sich die Fassung schon vor dem
     * Anmelden ablesen. Per Skript eingefuegt statt in der Vorlage, damit
     * das Einspielen ohne Container-Neustart auskommt (OPcache haelt auch
     * PHP-Vorlagen fest).
     */
    const card = document.querySelector('#login-screen .login-card');
    if (card && !document.getElementById('login-version')) {
      const line = document.createElement('p');
      line.id = 'login-version';
      line.className = 'app-version login-version';
      line.textContent = text;
      card.appendChild(line);
    }
  })();

  /* ------------------------------------------------------------------
   * Einstellbare Breite (ab 1.9.0, Vikunja #75, Vorschlag von Hans)
   *
   * Liste und Player-Leiste folgen der CSS-Variablen --aa-content-width
   * (style.css). Einstellbar auf zwei Wegen:
   *   - am linken oder rechten Rand der Liste ziehen: Die Liste waechst
   *     symmetrisch zur Mitte; Doppelklick stellt die Standardbreite her,
   *     Pfeiltasten aendern sie in 20-px-Schritten
   *   - Schieberegler in der Darstellung (Zahnrad)
   * Gespeichert wird je Geraet im Browser (localStorage) - die passende
   * Breite haengt vom Bildschirm ab, nicht vom Konto. So geht es auch
   * ueber geteilte Links ohne Konto.
   * ------------------------------------------------------------------ */
  (() => {
    const KEY = 'audioarchive_content_width';
    const DEFAULT = 640;
    const MIN = 480;
    const MAX = 1620; // ab hier: volle Breite
    const STEP = 20;
    const root = document.getElementById('audioarchive');
    const library = document.getElementById('library');
    if (!root || !library) return;

    function normalize(v) {
      if (v === 'full') return 'full';
      const n = Math.round(Number(v) / STEP) * STEP;
      if (!Number.isFinite(n)) return DEFAULT;
      if (n >= MAX) return 'full';
      return Math.max(MIN, n);
    }
    function read() {
      try {
        const v = localStorage.getItem(KEY);
        return v ? normalize(v === 'full' ? 'full' : parseInt(v, 10)) : DEFAULT;
      } catch (e) {
        return DEFAULT;
      }
    }
    function text(v) {
      return v === 'full' ? 'Volle Breite' : v + ' px';
    }

    let current = DEFAULT;
    const label = document.createElement('div');
    label.className = 'aa-width-label';
    label.hidden = true;
    root.appendChild(label);

    const slider = document.getElementById('us-width');
    const sliderOut = document.getElementById('us-width-value');
    const resetBtn = document.getElementById('us-width-reset');

    function apply(v, save) {
      current = normalize(v);
      if (current === DEFAULT) root.style.removeProperty('--aa-content-width');
      else root.style.setProperty('--aa-content-width', current === 'full' ? '100%' : current + 'px');
      root.classList.toggle('aa-width-full', current === 'full');
      grips.forEach((g) => {
        g.setAttribute('aria-valuenow', String(current === 'full' ? MAX : current));
        g.setAttribute('aria-valuetext', text(current));
      });
      if (slider) slider.value = String(current === 'full' ? MAX : current);
      if (sliderOut) sliderOut.textContent = text(current);
      if (save) {
        try {
          if (current === DEFAULT) localStorage.removeItem(KEY);
          else localStorage.setItem(KEY, String(current));
        } catch (e) { /* privat oder voll - gilt dann nur bis zum Neuladen */ }
      }
    }

    /** Platz, den die Liste hoechstens einnehmen kann. */
    function available() {
      const parent = library.parentElement;
      const w = parent ? parent.clientWidth : 0;
      return w || (mainScreen ? mainScreen.clientWidth : window.innerWidth);
    }

    const grips = ['is-left', 'is-right'].map((side) => {
      const g = document.createElement('div');
      g.className = 'aa-width-grip ' + side;
      g.setAttribute('role', 'separator');
      g.setAttribute('aria-orientation', 'vertical');
      g.setAttribute('aria-label', 'Breite der Liste');
      g.setAttribute('aria-valuemin', String(MIN));
      g.setAttribute('aria-valuemax', String(MAX));
      g.tabIndex = 0;
      g.title = 'Ziehen ändert die Breite · Doppelklick: Standardbreite';
      const pill = document.createElement('span');
      pill.className = 'aa-width-grip-pill';
      g.appendChild(pill);
      library.appendChild(g);
      return g;
    });

    grips.forEach((g) => {
      let center = 0;
      let avail = 0;
      g.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        const rect = library.getBoundingClientRect();
        center = rect.left + rect.width / 2;
        avail = available();
        g.setPointerCapture(ev.pointerId);
        root.classList.add('aa-width-dragging');
        label.textContent = text(current);
        label.hidden = false;
      });
      g.addEventListener('pointermove', (ev) => {
        if (!g.hasPointerCapture(ev.pointerId)) return;
        const w = 2 * Math.abs(ev.clientX - center);
        apply(w >= avail - 8 ? 'full' : w, false);
        label.textContent = text(current);
      });
      const end = (ev) => {
        if (!g.hasPointerCapture(ev.pointerId)) return;
        g.releasePointerCapture(ev.pointerId);
        root.classList.remove('aa-width-dragging');
        label.hidden = true;
        apply(current, true);
      };
      g.addEventListener('pointerup', end);
      g.addEventListener('pointercancel', end);
      g.addEventListener('dblclick', () => apply(DEFAULT, true));
      g.addEventListener('keydown', (ev) => {
        const base = current === 'full' ? MAX : current;
        let next = null;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') next = base + STEP;
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') next = base - STEP;
        else if (ev.key === 'Home') next = MIN;
        else if (ev.key === 'End') next = 'full';
        if (next === null) return;
        ev.preventDefault();
        ev.stopPropagation(); // nicht als Spulen im Player werten
        apply(next, true);
      });
    });

    if (slider) {
      slider.min = String(MIN);
      slider.max = String(MAX);
      slider.step = String(STEP);
      slider.addEventListener('input', () => apply(parseInt(slider.value, 10), true));
    }
    if (resetBtn) resetBtn.addEventListener('click', () => apply(DEFAULT, true));

    /*
     * Player-Leiste genau unter der Liste ausrichten: Mit Seitenleiste
     * (Ordnerbaum) steht die Liste rechts von der Mitte - die Leiste stand
     * bisher mittig im ganzen Fenster und war bei grosser Breite deutlich
     * versetzt. Genutzt nur ab 700 px Fensterbreite (style.css).
     */
    function alignBar() {
      const r = library.getBoundingClientRect();
      if (!r.width) return; // Anmeldeseite: Liste unsichtbar
      const vw = document.documentElement.clientWidth;
      root.style.setProperty('--aa-bar-left', Math.max(0, Math.round(r.left)) + 'px');
      root.style.setProperty('--aa-bar-right', Math.max(0, Math.round(vw - r.right)) + 'px');
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(alignBar).observe(library);
    window.addEventListener('resize', alignBar);

    apply(read(), false);
    alignBar();
  })();

  /* ------------------------------------------------------------------
   * Ordnerbaum (ab 1.15.0, Wunsch von Henoch): Breite am rechten Rand
   * ziehen (Doppelklick = Standard, Pfeiltasten), je Geraet gemerkt. Dazu
   * der ganze Name neben dem Baum, wenn er dort abgeschnitten ist.
   * ------------------------------------------------------------------ */
  (() => {
    const KEY = 'audioarchive_side_width';
    const DEFAULT = 280;
    const MIN = 200;
    const MAX = 800;
    const STEP = 20;
    const root = document.getElementById('audioarchive');
    const sidebar = document.getElementById('sidebar');
    if (!root || !sidebar) return;

    let current = DEFAULT;
    const grip = document.createElement('div');
    grip.className = 'aa-side-grip';
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', 'Breite des Ordnerbaums');
    grip.setAttribute('aria-valuemin', String(MIN));
    grip.setAttribute('aria-valuemax', String(MAX));
    grip.tabIndex = 0;
    grip.title = 'Ziehen ändert die Breite · Doppelklick: Standardbreite';
    const pill = document.createElement('span');
    pill.className = 'aa-width-grip-pill';
    grip.appendChild(pill);
    sidebar.after(grip);

    /** Hoechstens 60 % des Fensters, damit die Liste Platz behaelt (wie in style.css). */
    function limit() {
      return Math.max(MIN, Math.min(MAX, Math.floor(sidebar.parentElement.clientWidth * 0.6)));
    }

    function apply(width, save) {
      const n = Math.round(Number(width));
      current = Number.isFinite(n) ? Math.max(MIN, Math.min(MAX, n)) : DEFAULT;
      if (current === DEFAULT) root.style.removeProperty('--aa-side-width');
      else root.style.setProperty('--aa-side-width', current + 'px');
      grip.setAttribute('aria-valuenow', String(current));
      grip.setAttribute('aria-valuetext', current + ' px');
      if (!save) return;
      try {
        if (current === DEFAULT) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, String(current));
      } catch (e) { /* gilt dann nur bis zum Neuladen */ }
    }

    let startX = 0;
    let startWidth = 0;
    grip.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      startX = ev.clientX;
      startWidth = sidebar.offsetWidth;
      grip.setPointerCapture(ev.pointerId);
      grip.classList.add('is-dragging');
      root.classList.add('aa-width-dragging');
    });
    grip.addEventListener('pointermove', (ev) => {
      if (!grip.hasPointerCapture(ev.pointerId) || ev.clientX === startX) return;
      apply(Math.min(limit(), startWidth + ev.clientX - startX), false);
    });
    const end = (ev) => {
      if (!grip.hasPointerCapture(ev.pointerId)) return;
      grip.releasePointerCapture(ev.pointerId);
      grip.classList.remove('is-dragging');
      root.classList.remove('aa-width-dragging');
      apply(current, true);
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('dblclick', () => apply(DEFAULT, true));
    grip.addEventListener('keydown', (ev) => {
      let next = null;
      if (ev.key === 'ArrowRight') next = current + STEP;
      else if (ev.key === 'ArrowLeft') next = current - STEP;
      else if (ev.key === 'Home') next = MIN;
      else if (ev.key === 'End') next = limit();
      if (next === null) return;
      ev.preventDefault();
      ev.stopPropagation(); // nicht als Spulen im Player werten
      apply(Math.min(limit(), next), true);
    });

    // Der Griff ist so hoch wie der Baum (der ist je nach Gestaltung kuerzer als das Fenster)
    function alignGrip() {
      grip.style.height = sidebar.offsetHeight + 'px';
      grip.style.marginTop = sidebar.offsetTop + 'px';
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(alignGrip).observe(sidebar);

    // ---------- Ganzer Name beim Darueberfahren ----------
    /*
     * Der Eintrag wird in seiner Zeile laenger und ragt hervorgehoben ueber
     * den Baum hinaus (ab 1.16.0 ruhig statt farbig). Der Baum scrollt und schneidet alles ab - deshalb eine
     * eigene Flaeche genau darueber, die sich wie der Eintrag verhaelt.
     */
    const tip = document.createElement('div');
    tip.className = 'baum-name';
    tip.setAttribute('aria-hidden', 'true'); // Bildschirmleser lesen den ganzen Namen ohnehin
    tip.hidden = true;
    root.appendChild(tip);
    let tipItem = null;

    function hideTip() {
      if (tipItem) {
        const btn = tipItem.querySelector('.tree-label');
        if (btn) btn.title = btn.textContent;
      }
      tipItem = null;
      tip.hidden = true;
    }

    function showTip(item) {
      if (item === tipItem) return;
      hideTip();
      const btn = item && item.querySelector('.tree-label');
      const text = btn && btn.querySelector('.tree-label-text');
      if (!text || text.scrollWidth <= text.clientWidth || root.classList.contains('aa-width-dragging')) return;
      const r = item.getBoundingClientRect();
      const left = btn.getBoundingClientRect().left - 6; // Innenabstand: Symbol und Text bleiben stehen
      tipItem = item;
      btn.removeAttribute('title'); // sonst doppelt
      tip.textContent = '';
      const icon = btn.querySelector('.tree-icon');
      if (icon) tip.appendChild(icon.cloneNode(true));
      const name = document.createElement('span');
      name.textContent = text.textContent;
      tip.appendChild(name);
      // Das Teilen-Symbol rueckt ans Ende des langen Namens
      const give = item.querySelector('.tree-give');
      if (give) {
        const copy = give.cloneNode(true);
        copy.tabIndex = -1;
        copy.addEventListener('click', (ev) => {
          ev.stopPropagation();
          hideTip();
          give.click();
        });
        tip.appendChild(copy);
      }
      tip.classList.toggle('is-active', item.classList.contains('is-active'));
      tip.style.maxWidth = (window.innerWidth - left - 16) + 'px';
      tip.style.minHeight = r.height + 'px';
      tip.style.left = left + 'px';
      tip.style.top = r.top + 'px';
      tip.hidden = false;
      // In Nextclouds Rahmen zaehlt "fixed" nicht ab dem Fensterrand: nachmessen
      const t = tip.getBoundingClientRect();
      tip.style.left = (left + left - t.left) + 'px';
      tip.style.top = (r.top + r.top - t.top) + 'px';
    }

    // Fokus im Baum lassen: sonst schliesst 'focusout' die Flaeche vor dem Klick
    tip.addEventListener('mousedown', (ev) => ev.preventDefault());
    tip.addEventListener('click', () => {
      const btn = tipItem && tipItem.querySelector('.tree-label');
      hideTip();
      if (btn) btn.click();
    });
    tip.addEventListener('mouseleave', (ev) => {
      if (!(tipItem && tipItem.contains(ev.relatedTarget))) hideTip();
    });
    tip.addEventListener('wheel', (ev) => {
      sidebar.scrollTop += ev.deltaY;
      hideTip();
    }, { passive: true });
    if (window.matchMedia('(hover: hover)').matches) {
      sidebar.addEventListener('mouseover', (ev) => showTip(ev.target.closest('.tree-item')));
      sidebar.addEventListener('mouseleave', (ev) => { if (!tip.contains(ev.relatedTarget)) hideTip(); });
    }
    sidebar.addEventListener('focusin', (ev) => {
      if (ev.target.matches('.tree-label:focus-visible')) showTip(ev.target.closest('.tree-item'));
      else hideTip();
    });
    sidebar.addEventListener('focusout', hideTip);
    sidebar.addEventListener('scroll', hideTip, { passive: true });

    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* Standard */ }
    apply(saved === null ? DEFAULT : parseInt(saved, 10), false);
    alignGrip();
  })();

  applySettingsFromDocument();
  checkSession();
})();
