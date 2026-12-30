<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCA\AudioArchive\AppInfo\Application;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\App\IAppManager;
use OCP\IUserSession;
use OCP\IAppConfig;
use OCP\IURLGenerator;

/**
 * Baut die Player-Seite - fuer alle Eingaenge mit demselben Inhalt.
 *
 * Zwei Darstellungen:
 *
 * - eingebettet (RENDER_AS_USER): innerhalb von Nextcloud mit dessen
 *   Kopfleiste. Nur fuer angemeldete Nutzer ueber den Menue-Eintrag.
 *
 * - eigenstaendig (RENDER_AS_BLANK): OHNE Nextclouds Seitengeruest. Fuer
 *   die oeffentliche Seite und die installierte App. Grund: Nextcloud
 *   bindet auf seinen eigenen Seiten ein Manifest ein, und der Browser
 *   wertet nur das erste aus. Nur mit eigenem Markup greift unser Manifest,
 *   und die App laesst sich als eigene Kachel installieren.
 *
 * Der eigentliche Inhalt steckt in templates/parts/player-body.php und wird
 * von beiden Seitenvorlagen eingebunden.
 */
class PlayerPage {

    public function __construct(
        private IAppConfig $appConfig,
        private IURLGenerator $urlGenerator,
        private Appearance $appearance,
        private IUserSession $userSession,
        private AudioFolder $audioFolder,
        private ShareService $shares,
        private IAppManager $appManager,
        private AppIcon $appIcon,
        private \OCP\IConfig $config,
    ) {
    }

    /** Favoriten fuer diese Seite? Verwaltung ein und - angemeldet - nicht selbst abgeschaltet. */
    /** Gibt es die Gruppe fuer Hilfe-Nachrichten (ab 0.37.0, Vikunja #27)? */
    private function helpGroupExists(): bool {
        $gid = $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_HELP_GROUP, '');
        return $gid !== '' && \OCP\Server::get(\OCP\IGroupManager::class)->groupExists($gid);
    }

    /**
     * Text ueber den Aufnahmen (ab 0.31.0, Vikunja #39), spezifischste Ebene:
     *   Link-Seite: Text der Freigabe, angemeldet: eigener Text,
     *   sonst (und beim Administrator-Link) der Text des Administrators,
     *   sofern er ihn eingeschaltet hat. Ein Link (Adresse) gibt es nur beim
     *   Text des Administrators.
     *
     * Seit 0.37.0 (Vikunja #49) ist der Text formatiertes HTML; es wird hier
     * bereinigt (RichText) und in der Seite per innerHTML eingesetzt.
     *
     * @return array{noticeText: string, noticeLinkUrl: string, noticeLinkLabel: string}
     */
    private function notice(?string $uid, ?array $shareSettings): array {
        $own = '';
        if ($shareSettings !== null) {
            $own = trim((string)($shareSettings['notice'] ?? ''));
        }
        /*
         * Ab 1.0.5: Der eigene Text eines angemeldeten Nutzers gilt nur noch
         * fuer "Meine Dateien" (homeNotice, siehe build()). Ueber den
         * gemeinsamen Aufnahmen steht der Text der Verwaltung.
         */
        if ($own !== '') {
            return ['noticeText' => RichText::toHtml($own), 'noticeLinkUrl' => '', 'noticeLinkLabel' => ''];
        }
        if (!Application::noticeEnabled($this->appConfig)) {
            return ['noticeText' => '', 'noticeLinkUrl' => '', 'noticeLinkLabel' => ''];
        }
        return [
            'noticeText' => RichText::toHtml($this->appConfig->getValueString(Application::APP_ID, Application::SETTING_BETA_TEXT, '')),
            'noticeLinkUrl' => $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_BETA_LINK_URL, ''),
            'noticeLinkLabel' => $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_BETA_LINK_LABEL, ''),
        ];
    }

    /** @return list<array{id: string, name: string}> Weitere Quellen, deren Ordner es gibt */
    private function extraSourcesFor(): array {
        $out = [];
        foreach ($this->audioFolder->extraSources() as $extra) {
            if ($this->audioFolder->folderOf($extra['owner'], $extra['path']) !== null) {
                $out[] = ['id' => AudioFolder::SOURCE_EXTRA_PREFIX . $extra['id'], 'name' => $extra['name']];
            }
        }
        return $out;
    }

    private function favoritesOn(?string $uid): bool {
        if (!$this->appConfig->getValueBool(Application::APP_ID, Application::SETTING_FEATURE_FAVORITES, true)) {
            return false;
        }
        return $uid === null
            || $this->config->getUserValue($uid, Application::APP_ID, Application::USER_FAVORITES, '1') !== '0';
    }

    /**
     * Vorgabe fuer "Wiederholen" (ab 0.28.0, Vikunja #2): Link-Seite -> Wert
     * der Freigabe, angemeldet -> persoenlicher Wert, sonst Verwaltung.
     */
    private function repeatDefault(?string $uid, ?array $share): string {
        $mode = '';
        if ($share !== null) {
            $mode = (string)($share['settings']['repeatDefault'] ?? '');
        } elseif ($uid !== null) {
            $mode = $this->config->getUserValue($uid, Application::APP_ID, Application::USER_REPEAT_DEFAULT, '');
        }
        if (!in_array($mode, Application::REPEAT_MODES, true)) {
            $mode = $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_REPEAT_DEFAULT, 'next');
        }
        return in_array($mode, Application::REPEAT_MODES, true) ? $mode : 'next';
    }

    /** Name des freigegebenen Ordners - Titel, wenn keiner gesetzt ist. */
    private function shareFolderName(array $share): string {
        $folder = $this->shares->rootFolder($share);
        if ($folder === null || $folder->getName() === '') {
            return 'Aufnahmen';
        }
        // Namensmuster der Freigabe gelten auch fuer ihren Ordner (ab 1.2.1)
        return NameRules::showFolder($share['settings']['nameRules'] ?? [], $folder);
    }

    /**
     * Stylesheets mit Nextclouds Gestaltungs-Variablen fuer die Seiten
     * OHNE Nextcloud-Rahmen.
     *
     * Innerhalb von Nextcloud bindet das Seitengeruest diese Variablen
     * selbst ein - und zwar passend zum Design, das der Nutzer gewaehlt hat.
     * Die eigenstaendigen Seiten (geteilter Link, installierte App) liefern
     * ihr Markup selbst und muessen sie deshalb selbst einbinden. Das geht
     * ueber denselben oeffentlichen Endpunkt der Theming-App, den Nextcloud
     * auch auf seinen Anmeldeseiten nutzt:
     *   - 'default' immer (hell),
     *   - 'dark' zusaetzlich, wenn das Geraet auf dunkel steht.
     * Mit plain=1 liefert der Endpunkt die Variablen direkt auf :root.
     *
     * Ist die Theming-App abgeschaltet, gibt es die Route nicht - dann
     * greifen die Ersatzwerte in style.css.
     *
     * @return list<array{href: string, media: string}>
     */
    private function themeStylesheets(): array {
        try {
            $cacheBuster = $this->appConfig->getValueString('theming', 'cachebuster', '0');
        } catch (\Throwable $e) {
            $cacheBuster = '0';
        }

        $links = [];
        foreach (['default' => 'all', 'dark' => '(prefers-color-scheme: dark)'] as $themeId => $media) {
            try {
                $href = $this->urlGenerator->linkToRoute('theming.Theming.getThemeStylesheet', [
                    'themeId' => $themeId,
                    'plain' => 1,
                    'v' => $cacheBuster,
                ]);
            } catch (\Throwable $e) {
                return [];
            }
            if ($href === '') {
                return [];
            }
            $links[] = ['href' => $href, 'media' => $media];
        }
        return $links;
    }

    /**
     * @param string $publicToken Token des Links ('' = angemeldete Ansicht)
     * @param array|null $share   Freigabe eines Nutzers (siehe ShareService),
     *                            null beim Administrator-Link
     */
    public function build(string $publicToken, bool $embedded = false, ?array $share = null): TemplateResponse {
        // Die oeffentliche Seite ist nie eingebettet - Gaeste haben keine
        // Nextcloud-Leiste.
        $embedded = $embedded && $publicToken === '';
        $params = $this->params($publicToken, $embedded, $share);
        return $this->respond($params, $embedded);
    }

    /**
     * Alle Werte der Seite (ab 1.10.0 getrennt von build()): Die Handy-App
     * holt dieselben Werte als JSON ueber AppController::config().
     *
     * @return array<string, mixed>
     */
    public function params(string $publicToken, bool $embedded = false, ?array $share = null): array {

        // Angemeldeter Nutzer - nur ausserhalb der oeffentlichen Seite
        // relevant: Dort gilt, was fuer den Link eingestellt ist.
        $user = $publicToken === '' ? $this->userSession->getUser() : null;
        $uid = $user?->getUID();

        $look = $share !== null ? $this->appearance->resolveShare($share) : $this->appearance->resolve($uid);
        $design = $look['design'];
        // Vollstaendige Werte bei 'admin'/'defined' (ab 0.17), sonst null
        $style = $look['style'];
        $shareSettings = $share['settings'] ?? null;

        /*
         * Titel, Zusatzzeile und Farben, jeweils die spezifischste Ebene:
         *   Link-Seite:   Wert der Freigabe, sonst Administrator
         *   angemeldet:   persoenlicher Wert (ab 0.13), sonst Administrator
         *   Admin-Link:   Administrator
         */
        $values = $share !== null ? $this->appearance->adminValues() : $this->appearance->effectiveLook($uid);
        /*
         * Ab 1.0.5: Titel und Zusatzzeile gehoeren zum Bereich. Die Seite
         * (und damit die installierte App) traegt die Texte der Verwaltung -
         * sie gehoeren zu den gemeinsamen Aufnahmen. Die eigenen Texte eines
         * Nutzers gelten nur fuer "Meine Dateien" (homeTitle/-Subtitle).
         */
        $homeTexts = ['title' => '', 'subtitle' => '', 'notice' => ''];
        if ($share === null && $uid !== null) {
            $admin = $this->appearance->adminValues();
            $values['title'] = $admin['title'];
            $values['subtitle'] = $admin['subtitle'];
            $ownNotice = trim($this->config->getUserValue($uid, Application::APP_ID, Application::USER_NOTICE, ''));
            $homeTexts = [
                'title' => $this->appearance->userValues($uid)['title'] ?? '',
                'subtitle' => $this->appearance->userValues($uid)['subtitle'] ?? '',
                'notice' => $ownNotice !== '' ? RichText::toHtml($ownNotice) : '',
            ];
        }
        if ($shareSettings !== null) {
            foreach (['subtitle', 'themeAccent', 'themeBar', 'themeBase'] as $key) {
                if ($shareSettings[$key] !== '') {
                    $values[$key] = $shareSettings[$key];
                }
            }
            // Uebernommener Administrator-Link (ab 1.2.0): ohne eigene Texte
            // wie frueher Titel und Zusatzzeile der Verwaltung
            $fromAdmin = ($shareSettings['fromAdmin'] ?? false) === true;
            if ($shareSettings['title'] !== '') {
                $values['title'] = $shareSettings['title'];
            } elseif (!$fromAdmin) {
                $values['title'] = $this->shareFolderName($share);
            }
            // Ohne eigene Zusatzzeile keine des Administrators - der Link
            // zeigt einen anderen Ordner als dessen Seite
            if ($shareSettings['subtitle'] === '' && !$fromAdmin) {
                $values['subtitle'] = '';
            }
        }

        // Stylesheets mit Nextclouds Variablen - eigenstaendig bei
        // Nextcloud-Gestaltung sofort, angemeldet zusaetzlich zum Nachladen,
        // falls ein mit dem Nutzer geteilter Ordner diese Gestaltung hat
        $themeStylesheets = !$embedded ? $this->themeStylesheets() : [];
        $barColor = $this->appearance->barColor($design, $values['themeBar'], $style);

        $params = [
            'publicToken' => $publicToken,
            'embedded' => $embedded ? '1' : '',
            'design' => $design,
            // Flacher Aufbau wie Nextcloud: "Klassisch" oder Grundstil flach
            'flat' => Appearance::isFlat($design, $style) ? '1' : '',
            'styleJson' => $style !== null ? StyleTokens::toJson($style) : '',
            // Nur eigenstaendig noetig, siehe themeStylesheets()
            'themeStylesheets' => $design === Application::DESIGN_NEXTCLOUD ? $themeStylesheets : [],
            'themeStylesheetsJson' => ($uid !== null && $design !== Application::DESIGN_NEXTCLOUD)
                ? (string)json_encode($themeStylesheets, JSON_UNESCAPED_SLASHES)
                : '[]',
            'themeColor' => $barColor,
            // App-Symbol in der Leistenfarbe (ab 0.16): Farbe fuer die
            // Skripte, dazu Browser-Tab und Apple-Startbildschirm
            'iconColor' => (string)AppIcon::normalizeColor($barColor),
            'ncPrimary' => (string)AppIcon::normalizeColor($this->appearance->barColor(Application::DESIGN_NEXTCLOUD)),
            'faviconUrl' => $this->appIcon->url(
                $barColor, 'any-192', false,
                (string)$this->appManager->getAppVersion(Application::APP_ID)
            ),
            // Bild fuer Aufnahmen ohne Cover (ab 0.20): Auswahl der Freigabe,
            // sonst die Vorgabe (Archiv-Liste mit Lautsprecher)
            // Administrator-Link: eigene Wahl in der Verwaltung (ab 0.21.1)
            ...(($share === null && $publicToken !== '')
                ? $this->appearance->adminCover()
                : $this->appearance->shareCover($share)),
            'appleIconUrl' => $this->appIcon->url(
                $barColor, 'apple-180', false,
                (string)$this->appManager->getAppVersion(Application::APP_ID)
            ),
            // Darf der Nutzer in der App seine Darstellung selbst waehlen?
            'userSettings' => ($uid !== null && $this->appearance->userCustomizationAllowed()) ? '1' : '',
            // "Vom Administrator bereitgestellt" waehlbar? (ab 0.17)
            'adminStyleOffered' => $this->appearance->adminStyleOffered() ? '1' : '',
            // Im Ordnerbaum ausgeblendete Ordner (ab 1.16.0)
            'hiddenFolders' => (string)json_encode($uid !== null ? Application::normalizeHiddenFolders(json_decode(
                $this->config->getUserValue($uid, Application::APP_ID, Application::USER_HIDDEN_FOLDERS, '[]'), true)) : [],
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            // Fuer Schreibzugriffe der App (persoenliche Einstellungen):
            // Nextcloud verlangt dafuer das Anfrage-Token. Die eigenstaendige
            // Seite hat kein OC.requestToken, deshalb steht es im Dokument.
            'requestToken' => $uid !== null ? $this->requestToken() : '',
            // Ordnerbaum: nur angemeldet; der gemeinsame Ordner nur, wenn
            // der Administrator einen eingerichtet hat
            'loggedIn' => $uid !== null ? '1' : '',
            'hasShared' => $this->audioFolder->hasSharedRoot() ? '1' : '',
            // Weitere Quellen des Administrators, nur angemeldet (ab 0.32.0, Vikunja #8)
            'sources' => json_encode($uid !== null ? $this->extraSourcesFor() : []),
            // Frueher Quellen der Verwaltung, jetzt Freigaben (ab 1.3.0):
            // Offline Gespeichertes und Hoerstellen im Browser uebernehmen
            'sourceMoves' => $uid !== null ? $this->sourceMovesFor($uid) : '{}',
            // Freigaben anlegen: angemeldet und vom Administrator erlaubt
            'canShare' => ($uid !== null && $this->shares->sharingAllowed()) ? '1' : '',
            // An "alle angemeldeten Nutzer" teilen nur Administratoren (ab 1.3.0)
            'shareAll' => ($uid !== null && \OCP\Server::get(\OCP\IGroupManager::class)->isAdmin($uid)) ? '1' : '',
            // Adresse der eigenstaendigen Fassung, fuer den Knopf
            // "App installieren" auf der eingebetteten Seite
            'standaloneUrl' => $this->urlGenerator->linkToRoute(
                Application::APP_ID . '.page.standalone'
            ),
            // Startseite der Nextcloud fuer den Knopf "Zu Nextcloud" in der
            // Seitenleiste (ab 0.21.1, Vikunja #26)
            'nextcloudUrl' => $this->urlGenerator->linkToDefaultPageUrl(),
            // Favoriten (ab 0.24.0, Vikunja #3): Verwaltung und persoenlich
            'favorites' => $this->favoritesOn($uid) ? '1' : '',
            // Name des gemeinsamen Ordners (ab 0.23.0, Vikunja #37); leer = Vorgabe
            'sharedLabel' => $this->appConfig->getValueString(
                Application::APP_ID, Application::SETTING_SHARED_LABEL, ''
            ),
            // Suchbereich und Wiederholen-Vorgabe (ab 0.28.0, Vikunja #32/#2)
            'searchScope' => $this->appConfig->getValueString(
                Application::APP_ID, Application::SETTING_SEARCH_SCOPE, 'folder'
            ) === 'all' ? 'all' : 'folder',
            'repeatDefault' => $this->repeatDefault($uid, $share),
            // Kommentare von der Verwaltung angeboten? (ab 0.29.0) - fuer Link-Formular und Zahnrad
            'commentsOffered' => $this->appConfig->getValueBool(
                Application::APP_ID, Application::SETTING_FEATURE_COMMENTS, false
            ) ? '1' : '',
            // Fuer die Auswahl "Vorgabe der Verwaltung (…)" in Link-Formular und Zahnrad
            'adminRepeatDefault' => $this->appConfig->getValueString(
                Application::APP_ID, Application::SETTING_REPEAT_DEFAULT, 'next'
            ),
            // Vorgabe fuer die Sortierung der Liste (ab 0.22.0, Vikunja #30)
            // ab 0.38.0 auch "random" (Vikunja #30)
            'sortDefault' => (static fn (string $v): string => in_array($v, ['newest', 'random'], true) ? $v : 'name')(
                $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_SORT_DEFAULT, 'name')
            ),
            // Anzahl der Aufnahmen neben Ordnern (ab 0.30.0, Vikunja #42)
            'showFolderCount' => $this->appConfig->getValueBool(
                Application::APP_ID, Application::SETTING_SHOW_FOLDER_COUNT, false
            ) ? '1' : '',
            // Anzeige in der Liste, Namen und Sternfarbe (ab 0.33.0, Vikunja #50, #44, #3)
            'listDisplay' => json_encode([
                'folderDate' => $this->appConfig->getValueBool(
                    Application::APP_ID, Application::SETTING_SHOW_FOLDER_DATE, true
                ),
                'trackDuration' => $this->appConfig->getValueBool(
                    Application::APP_ID, Application::SETTING_SHOW_TRACK_DURATION, true
                ),
                'trackDate' => $this->appConfig->getValueBool(
                    Application::APP_ID, Application::SETTING_SHOW_TRACK_DATE, true
                ),
                'prettyFolderNames' => $this->appConfig->getValueBool(
                    Application::APP_ID, Application::SETTING_PRETTY_FOLDER_NAMES, false
                ),
                'titleFromTags' => $this->appConfig->getValueBool(
                    Application::APP_ID, Application::SETTING_TITLE_FROM_TAGS, true
                ),
            ]),
            'starColor' => Application::starColor($this->appConfig),
            'headerTitle' => $values['title'],
            'headerSubtitle' => $values['subtitle'],
            // Zusatzzeile bleibt beim Scrollen stehen (ab 1.13.0), Wahl der Freigabe
            'subtitleFixed' => ($shareSettings['subtitleFixed'] ?? false) === true ? '1' : '',
            'themeBar' => $values['themeBar'],
            'themeAccent' => $values['themeAccent'],
            'themeBase' => $values['themeBase'],
            // Freigabe eines Nutzers: Die App haengt diesen Token an alle
            // Abrufe (s=...). Beim Administrator-Link bleibt er leer, damit
            // dessen Adressen - und damit offline Gespeichertes - gleich
            // bleiben.
            'apiToken' => $share !== null ? $share['token'] : '',
            // Uebernommener Administrator-Link (ab 1.2.0): Die App uebernimmt
            // einmalig das offline Gespeicherte von der alten Adresse
            'fromAdmin' => ($share !== null && ($share['settings']['fromAdmin'] ?? false) === true) ? '1' : '',
            // Namensmuster des Links (ab 1.2.0, Vikunja #67), siehe js/name-rules.js
            'nameRules' => (string)json_encode($share['settings']['nameRules'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            // Freigabe ohne Passwort: kein Anmelde-Bildschirm, auch offline
            'openAccess' => ($share !== null && !$share['hasPassword'] && !$share['accounts']) ? '1' : '',
            // Link mit persoenlichen Konten (ab 1.7.0): Anmeldung mit Name/E-Mail
            'accountLogin' => ($share !== null && $share['accounts']) ? '1' : '',
            // Statistik fuer diesen Link ausgeschaltet (ab 1.8.0): nichts sammeln
            'statsOff' => ($share !== null && ($share['settings']['stats'] ?? true) === false) ? '1' : '',
            // Offline Gespeichertes ohne Passwort/PIN oeffnen (ab 0.39.0, Vikunja #53)
            'offlineOpen' => $this->appConfig->getValueBool(
                Application::APP_ID, Application::SETTING_OFFLINE_OPEN, true
            ) ? '1' : '',
            // Android-App (ab 1.17.0): Adresse bei GitHub, leer = nicht anbieten
            'androidAppUrl' => $this->appConfig->getValueBool(
                Application::APP_ID, Application::SETTING_OFFER_ANDROID_APP, true
            ) ? Application::ANDROID_APP_URL : '',
            'manifestUrl' => $this->urlGenerator->linkToRoute(
                Application::APP_ID . '.asset.manifest'
            ) . ($publicToken !== '' ? '?s=' . urlencode($share !== null ? $share['token'] : $publicToken) : ''),
            'serviceWorkerUrl' => $this->urlGenerator->linkToRoute(
                Application::APP_ID . '.asset.serviceWorker'
            ),
            'scopeUrl' => $this->urlGenerator->linkToRoute(
                Application::APP_ID . '.page.index'
            ),
            'assetBase' => $this->urlGenerator->linkTo(Application::APP_ID, ''),
            'assetVersion' => $this->assetVersion(),
            'cspNonce' => self::cspNonce(),
            // Hilfe und Kontakt (ab 0.37.0, Vikunja #27)
            'helpEmail' => $this->appConfig->getValueString(Application::APP_ID, Application::SETTING_HELP_EMAIL, ''),
            'helpMessage' => $this->helpGroupExists() ? '1' : '',
            // Anleitung fuer Hoerer und Nutzer (ab 1.0.2), ueber den Knopf (i)
            'manualUrl' => $this->urlGenerator->linkToRoute(Application::APP_ID . '.manual.user'),
            // PDF-Datei oder - wenn sie nicht mehr zum Stand passt - Druckfassung (ab 1.0.3)
            'manualPdf' => ManualContent::pdfLink($this->urlGenerator, 'user'),
            // Text ueber den Aufnahmen (ab 0.31.0, Vikunja #39), siehe notice()
            ...$this->notice($uid, $shareSettings),
            // Texte fuer "Meine Dateien" (ab 1.0.5) und ob der Text mit ✕ weg darf
            'homeTitle' => $homeTexts['title'],
            'homeSubtitle' => $homeTexts['subtitle'],
            'homeNotice' => $homeTexts['notice'],
            // Auf der Seite einer Freigabe deren eigene Wahl (ab 1.3.0)
            'noticeClosable' => $this->shares->noticeClosable($shareSettings ?? []) ? '1' : '',
            'noticeClosableDefault' => $this->appConfig->getValueBool(
                Application::APP_ID, Application::SETTING_NOTICE_CLOSABLE, true
            ) ? '1' : '',
            // Leer, wenn kein Bild gilt - dann zeigt die App den Verlauf aus
            // dem Grundton bzw. Nextclouds Hintergrund (siehe Appearance).
            'backgroundUrl' => $look['backgroundUrl'],
            // Installierte Fassung der App (ab 0.15.2), unten in der Liste
            // und in der Darstellung angezeigt
            'appVersion' => $this->appManager->getAppVersion(Application::APP_ID),
        ];
        return $params;
    }

    /** Seite aus den Werten von params() */
    private function respond(array $params, bool $embedded): TemplateResponse {
        $response = new TemplateResponse(
            Application::APP_ID,
            $embedded ? 'player-embedded' : 'player',
            $params,
            $embedded ? TemplateResponse::RENDER_AS_USER : TemplateResponse::RENDER_AS_BLANK
        );

        // Audio wird ueber einen eigenen Endpunkt derselben Herkunft
        // ausgeliefert; mehr Freiheiten braucht die Seite nicht.
        $csp = new ContentSecurityPolicy();
        $csp->addAllowedMediaDomain("'self'");
        $csp->addAllowedImageDomain("'self'");
        $csp->addAllowedImageDomain('data:');

        /*
         * Service Worker ausdruecklich erlauben. Ohne worker-src greift der
         * Browser auf script-src zurueck - und dort steht seit Nextcloud 34
         * nur noch das Nonce, kein 'self'. Die Registrierung scheiterte dann
         * still: keine Offline-Wiedergabe, kein Vorausladen, und die App war
         * nicht installierbar. (Gefunden 0.10.0 an einer echten
         * Nextcloud 34.0.3.)
         */
        $csp->addAllowedWorkerSrcDomain("'self'");

        /*
         * Hinweis zu 'strict-dynamic':
         * Nextcloud setzt fuer Skripte 'strict-dynamic'. Der Browser ignoriert
         * dann Pfadfreigaben wie 'self' vollstaendig - es zaehlt nur noch ein
         * passendes Nonce. Es waere naheliegend, das ueber
         * useStrictDynamicOnScripts(false) fuer diese Seite abzuschalten; das
         * greift aber nicht, weil beim Zusammenfuehren mit der
         * Standardrichtlinie der jeweils strengere Wert gewinnt. Der einzige
         * gangbare Weg ist deshalb, das Nonce selbst an das <script>-Tag zu
         * schreiben (siehe cspNonce()).
         */
        $response->setContentSecurityPolicy($csp);

        return $response;
    }

    /**
     * Kennung zum Anhaengen an Stylesheet- und Skript-Adressen.
     *
     * Ohne sie behaelt der Browser einmal geladene Dateien beliebig lange -
     * nach einem App-Update laeuft dann weiter die alte Fassung, und zwar
     * ohne jeden Hinweis. Nextcloud haengt bei Util::addScript von sich aus
     * eine Kennung an; weil diese Seite ihr Markup selbst liefert, muss das
     * hier von Hand geschehen.
     *
     * Verwendet wird der juengste Aenderungszeitpunkt der ausgelieferten
     * Dateien - damit aendert sich die Kennung bei jedem Einspielen,
     * unabhaengig davon, ob die Versionsnummer erhoeht wurde.
     */
    private function assetVersion(): string {
        $newest = 0;

        $files = [
            '/../../css/style.css',
            '/../../css/style-editor.css',
            '/../../css/rich-text.css',
            '/../../js/config.js',
            '/../../js/style-tokens.js',
            '/../../js/player.js',
            '/../../js/rich-text.js',
            '/../../js/name-rules.js',
            '/../../js/app.js',
        ];

        foreach ($files as $relative) {
            $mtime = @filemtime(__DIR__ . $relative);
            if ($mtime !== false && $mtime > $newest) {
                $newest = $mtime;
            }
        }

        return (string)$newest;
    }

    /**
     * Liefert das Nonce, mit dem Nextcloud Skripte auf dieser Anfrage erlaubt.
     *
     * Der Anfrage-Token hat die Form "base64(wert XOR geheimnis):base64(geheimnis)".
     * Als Nonce verwendet Nextcloud ausschliesslich den hinteren Teil, also das
     * Geheimnis - der vordere Teil traegt keine zusaetzliche Zufaelligkeit bei.
     * Deshalb wird hier am Doppelpunkt zerlegt und das letzte Stueck genommen.
     */
    private function requestToken(): string {
        try {
            return \OCP\Util::callRegister();
        } catch (\Throwable $e) {
            return '';
        }
    }

    /**
     * Nonce for the script tags, computed the same way as Nextcloud's nonce
     * manager: a CSP_NONCE given by the web server wins; otherwise Nextcloud
     * 30+ uses the secret part of the request token, Nextcloud 29 the whole
     * token, base64-encoded.
     */
    public static function cspNonce(): string {
        if (!empty($_SERVER['CSP_NONCE'])) {
            return (string)$_SERVER['CSP_NONCE'];
        }
        try {
            $token = \OCP\Util::callRegister();
        } catch (\Throwable $e) {
            return '';
        }

        if ((int)(\OCP\Util::getVersion()[0] ?? 0) < 30) {
            return base64_encode($token);
        }
        $parts = explode(':', $token);
        return (string)end($parts);
    }

    /**
     * Fruehere Quellen der Verwaltung fuer diesen Nutzer (ab 1.3.0):
     * {"shared": 5} = jetzt Freigabe in:5; beim Besitzer des Ordners
     * {"shared": "home:Gemeinsam"} = jetzt in seinen eigenen Dateien.
     */
    private function sourceMovesFor(string $uid): string {
        $moves = json_decode($this->appConfig->getValueString(
            Application::APP_ID, AdminSettingsMigration::MOVES_KEY, '{}'), true);
        if (!is_array($moves) || $moves === []) {
            return '{}';
        }
        $owners = json_decode($this->appConfig->getValueString(
            Application::APP_ID, AdminSettingsMigration::MOVE_OWNERS_KEY, '{}'), true);
        $out = [];
        foreach ($moves as $from => $id) {
            $owner = is_array($owners) ? ($owners[$from] ?? null) : null;
            $out[$from] = (is_array($owner) && ($owner['owner'] ?? '') === $uid)
                ? 'home:' . (string)($owner['base'] ?? '')
                : (int)$id;
        }
        return (string)json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
