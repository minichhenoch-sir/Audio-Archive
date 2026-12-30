<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Controller;

use OCA\AudioArchive\AppInfo\Application;
use OCA\AudioArchive\Response\ApkResponse;
use OCA\AudioArchive\Service\ApkSetup;
use OCA\AudioArchive\Service\MobileApp;
use OCA\AudioArchive\Service\PlayerPage;
use OCA\AudioArchive\Service\ShareService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\AnonRateLimit;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\Http\Response;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\ISession;
use OCP\IURLGenerator;
use OCP\IUserSession;

/**
 * Grundwerte fuer die Handy-App (ab 1.10.0).
 *
 * Die Web-Oberflaeche bekommt ihre Werte (Titel, Farben, erlaubte
 * Funktionen, Rechte) als data-Attribute ins Dokument geschrieben. Die
 * Handy-App fragt dieselben Werte hier als JSON ab - so gelten in beiden
 * immer dieselben Einstellungen.
 *
 *   ohne s:  angemeldeter Nutzer (Nextcloud-Konto, App-Passwort)
 *   mit s:   ein Link (Freigabe eines Nutzers)
 */
class AppController extends Controller {

    /** Version dieser Schnittstelle; die App prueft sie beim Verbinden. */
    public const API_VERSION = 1;

    public function __construct(
        string $appName,
        IRequest $request,
        private PlayerPage $playerPage,
        private ShareService $shares,
        private IUserSession $userSession,
        private IGroupManager $groupManager,
        private MobileApp $mobileApp,
        private IURLGenerator $urls,
        private ISession $session,
    ) {
        parent::__construct($appName, $request);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchiveAppConfig')]
    public function config(string $s = ''): DataResponse {
        $share = null;
        if ($s !== '') {
            $share = $this->shares->findActive($s);
            if ($share === null) {
                $response = new DataResponse(['error' => 'Link nicht gefunden oder abgelaufen.'], Http::STATUS_NOT_FOUND);
                $response->throttle(['action' => 'audioarchiveAppConfig']);
                return $response;
            }
        }

        $user = $s === '' ? $this->userSession->getUser() : null;
        $p = $this->playerPage->params($s, false, $share);
        $json = static function ($v, $fallback) {
            $d = is_string($v) ? json_decode($v, true) : null;
            return is_array($d) ? $d : $fallback;
        };
        $flag = static fn ($v): bool => $v === '1';

        $data = [
            'api' => self::API_VERSION,
            'appVersion' => $p['appVersion'],
            'loggedIn' => $flag($p['loggedIn']),
            'user' => $user === null ? null : [
                'id' => $user->getUID(),
                'displayName' => $user->getDisplayName(),
                'isAdmin' => $this->groupManager->isAdmin($user->getUID()),
            ],
            'title' => $p['headerTitle'],
            'subtitle' => $p['headerSubtitle'],
            'design' => $p['design'],
            'themeAccent' => $p['themeAccent'],
            'themeBar' => $p['themeBar'],
            'themeBase' => $p['themeBase'],
            'canShare' => $flag($p['canShare']),
            'shareAll' => $flag($p['shareAll']),
            'hasShared' => $flag($p['hasShared']),
            'sharedLabel' => $p['sharedLabel'],
            'sources' => $json($p['sources'], []),
            'favorites' => $flag($p['favorites']),
            'commentsOffered' => $flag($p['commentsOffered']),
            'sortDefault' => $p['sortDefault'],
            'showFolderCount' => $flag($p['showFolderCount']),
            'listDisplay' => $json($p['listDisplay'], new \stdClass()),
            'starColor' => $p['starColor'],
            'searchScope' => $p['searchScope'],
            'repeatDefault' => $p['repeatDefault'],
            'offlineOpen' => $flag($p['offlineOpen']),
            'helpEmail' => $p['helpEmail'],
            'helpMessage' => $flag($p['helpMessage']),
            'notice' => [
                'html' => $p['noticeText'] ?? '',
                'linkUrl' => $p['noticeLinkUrl'] ?? '',
                'linkLabel' => $p['noticeLinkLabel'] ?? '',
                'closable' => $flag($p['noticeClosable']),
            ],
            'home' => [
                'title' => $p['homeTitle'],
                'subtitle' => $p['homeSubtitle'],
                'notice' => $p['homeNotice'],
            ],
            'manualUrl' => $p['manualUrl'],
            // Gestaltung wie im Web (ab 1.11.0): die App rechnet daraus
            // dieselben Farben wie js/style-tokens.js
            'look' => [
                'design' => $p['design'],
                'flat' => $flag($p['flat']),
                'style' => $json($p['styleJson'], null),
                'themeAccent' => $p['themeAccent'],
                'themeBar' => $p['themeBar'],
                'themeBase' => $p['themeBase'],
                'ncPrimary' => $p['ncPrimary'],
                'iconColor' => $p['iconColor'],
                'backgroundUrl' => (string)($p['backgroundUrl'] ?? ''),
                'coverIcon' => (string)($p['coverIcon'] ?? ''),
                'coverUrl' => (string)($p['coverUrl'] ?? ''),
            ],
            'userSettings' => $flag($p['userSettings']),
            'adminStyleOffered' => $flag($p['adminStyleOffered']),
            // Neueste Android-App (ab 1.17.0): aeltere Fassungen zeigen einen Hinweis
            'mobileApp' => $p['androidAppUrl'] === '' ? null : [
                'version' => Application::ANDROID_APP_VERSION,
                'url' => $p['androidAppUrl'],
                // Ab 1.18.0: die App holt ihr Update von diesem Server (api/app/apk?update=1)
                'hosted' => true,
            ],
            'share' => null,
        ];

        if ($share !== null) {
            $data['share'] = [
                'token' => $share['token'],
                'openAccess' => $flag($p['openAccess']),
                'accountLogin' => $flag($p['accountLogin']),
                'statsOff' => $flag($p['statsOff']),
                'nameRules' => $json($p['nameRules'], []),
                'authenticated' => $this->shares->hasAccess($share),
            ];
        }

        return new DataResponse($data);
    }

    /**
     * Die Android-App (ab 1.18.0), geladen von diesem Server. Mit s traegt
     * sie den Link in sich und - wenn der Aufrufer Zugang hat - einen
     * Einmal-Code; die App ist damit nach dem ersten Oeffnen angemeldet.
     * Mit update=1 (Aufruf aus der App) unveraendert.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    #[AnonRateLimit(limit: 60, period: 3600)]
    #[BruteForceProtection(action: 'audioarchiveAppConfig')]
    public function apk(string $s = '', string $update = ''): Response {
        if (!$this->mobileApp->offered()) {
            return new DataResponse(['error' => 'Die Android-App wird hier nicht angeboten.'], Http::STATUS_NOT_FOUND);
        }
        $share = null;
        if ($s !== '') {
            $share = $this->shares->findActive($s);
            if ($share === null) {
                $response = new DataResponse(['error' => 'Link nicht gefunden oder abgelaufen.'], Http::STATUS_NOT_FOUND);
                $response->throttle(['action' => 'audioarchiveAppConfig']);
                return $response;
            }
        }
        $setup = ['v' => 1, 'url' => $share === null
            ? $this->urls->linkToRouteAbsolute(Application::APP_ID . '.page.standalone')
            : $this->urls->linkToRouteAbsolute(Application::APP_ID . '.publicPlayer.index', ['token' => $share['token']])];

        // Hoechstens der erste Abruf nach einem Update wartet auf GitHub.
        // Sitzung vorher freigeben, sonst haengt solange die ganze Seite.
        $hasAccess = $share !== null && $this->shares->hasAccess($share);
        $this->session->close();
        $path = $this->mobileApp->file();
        $handle = $path === null ? false : @fopen($path, 'rb');
        if ($handle === false) {
            return new DataResponse(['error' => 'Die App ließ sich gerade nicht laden.'], Http::STATUS_SERVICE_UNAVAILABLE);
        }
        $size = (int)fstat($handle)['size'];
        $tail = '';
        if ($update !== '1') {
            if ($hasAccess) {
                $code = $this->shares->createAppCode($share);
                if ($code !== '') {
                    $setup['code'] = $code;
                }
            }
            try {
                [$size, $tail] = ApkSetup::tail($handle, $size,
                    json_encode($setup, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
            } catch (\RuntimeException $e) {
                // Dann eben ohne: installieren laesst sie sich trotzdem
                $size = (int)fstat($handle)['size'];
            }
        }
        return new ApkResponse($handle, $size, $tail, 'Audio-Archive-' . Application::ANDROID_APP_VERSION . '.apk');
    }

    /**
     * Anmeldung der App an einem Link ohne Passworteingabe (ab 1.18.0):
     * mit dem Einmal-Code aus der APK oder spaeter mit dem Geraeteschluessel.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchivePublicLogin')]
    public function login(string $token = '', string $code = '', string $device = ''): DataResponse {
        $share = $this->shares->findActive($token);
        if ($share !== null && $code !== '') {
            $key = $this->shares->redeemAppCode($share, $code);
            if ($key !== null) {
                return new DataResponse(['success' => true, 'device' => $key]);
            }
        } elseif ($share !== null && $device !== '' && $this->shares->tryDeviceLogin($share, $device)) {
            return new DataResponse(['success' => true]);
        }
        $response = new DataResponse(
            ['success' => false, 'error' => 'Bitte mit dem Passwort anmelden.'], Http::STATUS_UNAUTHORIZED
        );
        $response->throttle(['action' => 'audioarchivePublicLogin']);
        return $response;
    }
}
