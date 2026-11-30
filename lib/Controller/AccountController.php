<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Controller;

use OCA\AudioArchive\AppInfo\Application;
use OCA\AudioArchive\Service\AccountMailer;
use OCA\AudioArchive\Service\AccountService;
use OCA\AudioArchive\Service\ShareService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\AnonRateLimit;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;

/**
 * Persoenliche Konten eines Links (ab 1.7.0).
 *
 * Fuer den Ersteller (angemeldet, mit Anfrage-Token): Liste, Anlegen/
 * Importieren, Aendern, Loeschen, Einladung bzw. Ruecksetz-Mail senden.
 * Administratoren duerfen wie bei den Freigaben selbst mit verwalten.
 *
 * Oeffentlich: "Passwort vergessen" und die Seite aus der Mail, auf der
 * man sein Passwort festlegt. Beide gedrosselt.
 */
class AccountController extends Controller {

    /** Mindestabstand zwischen zwei Mails an dieselbe Person (oeffentlich angefordert) */
    private const RESET_INTERVAL = 300;

    public function __construct(
        string $appName,
        IRequest $request,
        private ShareService $shares,
        private AccountService $accounts,
        private AccountMailer $mailer,
        private IUserSession $userSession,
        private IGroupManager $groupManager,
        private IURLGenerator $urlGenerator,
    ) {
        parent::__construct($appName, $request);
    }

    // ------------------------------------------------------------------
    // Ersteller
    // ------------------------------------------------------------------

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function index(int $id): DataResponse {
        $share = $this->manageable($id);
        if (!is_array($share)) {
            return $share;
        }
        return $this->listResponse($share);
    }

    /**
     * Personen anlegen oder aktualisieren - einzeln oder als Liste aus
     * CSV/Tabelle. $invite: an neue Personen mit E-Mail und ohne Passwort
     * gleich eine Einladung senden.
     */
    #[NoAdminRequired]
    public function import(int $id, array $rows = [], bool $invite = false): DataResponse {
        $share = $this->manageable($id);
        if (!is_array($share)) {
            return $share;
        }
        if (count($rows) > AccountService::MAX_ACCOUNTS) {
            return new DataResponse(['error' => 'Höchstens ' . AccountService::MAX_ACCOUNTS . ' Zeilen auf einmal.'], Http::STATUS_BAD_REQUEST);
        }
        $result = $this->accounts->import($share['id'], $rows);

        $sent = 0;
        if ($invite) {
            foreach ($result['created'] as $accountId) {
                $account = $this->accounts->find($share['id'], $accountId);
                if ($account === null || $account['email'] === '' || $account['passwordHash'] !== '') {
                    continue;
                }
                $error = $this->mailer->send($share, $account, false);
                if ($error !== '') {
                    $result['errors'][] = $error;
                    // Mailversand kaputt: nicht fuer jede Person erneut versuchen
                    if (str_contains($error, 'Mailversand')) {
                        break;
                    }
                } else {
                    $sent++;
                }
            }
        }

        $response = $this->listResponse($share);
        $data = $response->getData();
        $data['created'] = count($result['created']);
        $data['updated'] = count($result['updated']);
        $data['sent'] = $sent;
        $data['errors'] = $result['errors'];
        $response->setData($data);
        return $response;
    }

    /** Eine Person aendern; leere Felder fuer E-Mail/Passwort = unveraendert, ausser removeEmail. */
    #[NoAdminRequired]
    public function update(int $id, int $accountId, string $name = '', ?string $email = null,
        ?string $password = null): DataResponse {
        $share = $this->manageable($id);
        if (!is_array($share)) {
            return $share;
        }
        $account = $this->accounts->find($share['id'], $accountId);
        if ($account === null) {
            return new DataResponse(['error' => 'Person nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }
        $error = $this->accounts->update($account, $name, $email, ($password === null || $password === '') ? null : $password);
        if ($error !== '') {
            return new DataResponse(['error' => $error], Http::STATUS_BAD_REQUEST);
        }
        return $this->listResponse($share);
    }

    #[NoAdminRequired]
    public function delete(int $id, int $accountId): DataResponse {
        $share = $this->manageable($id);
        if (!is_array($share)) {
            return $share;
        }
        $account = $this->accounts->find($share['id'], $accountId);
        if ($account !== null) {
            $this->accounts->delete($account);
        }
        return $this->listResponse($share);
    }

    /** Einladung (noch kein Passwort) bzw. Link zum Zuruecksetzen senden. */
    #[NoAdminRequired]
    public function mail(int $id, int $accountId): DataResponse {
        $share = $this->manageable($id);
        if (!is_array($share)) {
            return $share;
        }
        $account = $this->accounts->find($share['id'], $accountId);
        if ($account === null) {
            return new DataResponse(['error' => 'Person nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }
        $error = $this->mailer->send($share, $account, $account['passwordHash'] !== '');
        if ($error !== '') {
            return new DataResponse(['error' => $error], Http::STATUS_BAD_REQUEST);
        }
        return $this->listResponse($share);
    }

    // ------------------------------------------------------------------
    // Oeffentlich
    // ------------------------------------------------------------------

    /**
     * "Passwort vergessen". Antwortet immer gleich, damit sich nicht
     * herausfinden laesst, welche Namen oder Adressen es gibt.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    #[AnonRateLimit(limit: 10, period: 600)]
    #[BruteForceProtection(action: 'audioarchivePublicLogin')]
    public function forgot(string $token = '', string $user = ''): DataResponse {
        $answer = new DataResponse([
            'success' => true,
            'message' => 'Wenn für diesen Namen eine E-Mail-Adresse hinterlegt ist, kommt gleich eine Mail mit einem Link zum Festlegen des Passworts. Sonst hilft die Person, die den Link geteilt hat.',
        ]);
        $share = $this->shares->findActive($token);
        $account = ($share !== null && $share['accounts']) ? $this->accounts->findByLogin($share['id'], $user) : null;
        if ($account === null) {
            $answer->throttle(['action' => 'audioarchivePublicLogin']);
            return $answer;
        }
        if ($account['email'] !== '' && $account['mailSent'] < time() - self::RESET_INTERVAL) {
            // Hat die Person noch kein Passwort, ist es eine erneute Einladung
            $this->mailer->send($share, $account, $account['passwordHash'] !== '');
        }
        return $answer;
    }

    /** Seite aus der Mail: Passwort festlegen. */
    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchiveAccountToken')]
    public function passwordPage(string $token, int $k = 0, string $t = ''): Response {
        [$share, $account] = $this->tokenTarget($token, $k, $t);
        if ($share === null || $account === null) {
            $response = $this->page(null, null, '', 'Der Link ist abgelaufen oder wurde schon benutzt. Auf der Anmeldeseite kannst du über „Passwort vergessen?“ einen neuen anfordern.');
            $response->throttle(['action' => 'audioarchiveAccountToken']);
            return $response;
        }
        return $this->page($share, $account, $t, '');
    }

    /** Formular der Seite aus der Mail (ohne JavaScript, der Schluessel ist das Geheimnis). */
    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchiveAccountToken')]
    public function passwordSet(string $token, int $k = 0, string $t = '', string $password = '',
        string $password2 = ''): Response {
        [$share, $account] = $this->tokenTarget($token, $k, $t);
        if ($share === null || $account === null) {
            $response = $this->page(null, null, '', 'Der Link ist abgelaufen oder wurde schon benutzt. Auf der Anmeldeseite kannst du über „Passwort vergessen?“ einen neuen anfordern.');
            $response->throttle(['action' => 'audioarchiveAccountToken']);
            return $response;
        }
        if ($password !== $password2) {
            return $this->page($share, $account, $t, 'Die beiden Passwörter stimmen nicht überein.');
        }
        $error = $this->accounts->setPasswordWithToken($account, $t, $password);
        if ($error !== '') {
            return $this->page($share, $account, $t, $error);
        }
        $account = $this->accounts->find($share['id'], $account['id']);
        if ($account !== null) {
            $this->shares->loginAccount($share, $account);
        }
        return new RedirectResponse($this->mailer->shareUrl($share));
    }

    // ------------------------------------------------------------------

    /** @return array{0: ?array, 1: ?array} */
    private function tokenTarget(string $token, int $k, string $t): array {
        $share = $this->shares->findActive($token);
        if ($share === null || !$share['accounts'] || $k <= 0 || $t === '' || strlen($t) > 100) {
            return [null, null];
        }
        $account = $this->accounts->find($share['id'], $k);
        if ($account === null || !$this->accounts->tokenValid($account, $t)) {
            return [null, null];
        }
        return [$share, $account];
    }

    private function page(?array $share, ?array $account, string $t, string $error): TemplateResponse {
        return new TemplateResponse(Application::APP_ID, 'account-password', [
            'title' => $share !== null ? $this->mailer->shareTitle($share) : '',
            'name' => $account['name'] ?? '',
            'token' => $share['token'] ?? '',
            'k' => $account['id'] ?? 0,
            't' => $t,
            'error' => $error,
            'valid' => $share !== null && $account !== null,
            'minLength' => AccountService::MIN_PASSWORD,
            'action' => $share !== null ? $this->urlGenerator->linkToRoute(
                Application::APP_ID . '.account.passwordSet', ['token' => $share['token']]
            ) : '',
            'shareUrl' => $share !== null ? $this->mailer->shareUrl($share) : '',
        ], TemplateResponse::RENDER_AS_GUEST);
    }

    private function listResponse(array $share): DataResponse {
        return new DataResponse([
            'accounts' => array_map([AccountService::class, 'present'], $this->accounts->list($share['id'])),
            'max' => AccountService::MAX_ACCOUNTS,
            'minPassword' => AccountService::MIN_PASSWORD,
        ]);
    }

    /**
     * Link laden und pruefen, ob der Aufrufer die Konten verwalten darf
     * (Ersteller oder Administrator, wie beim Bearbeiten der Freigabe).
     */
    private function manageable(int $id): array|DataResponse {
        $uid = $this->userSession->getUser()?->getUID();
        if ($uid === null) {
            return new DataResponse(['error' => 'not_authenticated'], Http::STATUS_UNAUTHORIZED);
        }
        $share = $this->shares->findById($id);
        if ($share === null || $share['kind'] !== Application::SHARE_KIND_LINK
            || ($share['creator'] !== $uid && !$this->groupManager->isAdmin($uid))) {
            return new DataResponse(['error' => 'Freigabe nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }
        return $share;
    }
}
