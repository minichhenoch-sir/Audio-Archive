<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Controller;

use OCA\AudioArchive\Service\ContentScope;
use OCA\AudioArchive\Service\ShareService;
use OCA\AudioArchive\Service\StatsService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\IRequest;
use OCP\IUserSession;

/**
 * Statistik je Freigabe (ab 1.7.0), siehe StatsService.
 *
 *  - record: Die App meldet still, was gehoert wurde (auch nachtraeglich,
 *    was offline gehoert wurde). Gezaehlt wird nur bei Freigaben - Links
 *    und "Mit mir geteilt" -, nicht in den eigenen Dateien. Ohne
 *    Anfrage-Token, weil die App beim Verlassen der Seite per keepalive
 *    sendet; Zugang wird wie beim Abspielen geprueft.
 *  - index/reset: nur fuer den Ersteller der Freigabe (ausdruecklich auch
 *    nicht fuer Administratoren).
 */
class StatsController extends Controller {

    public function __construct(
        string $appName,
        IRequest $request,
        private StatsService $stats,
        private ShareService $shares,
        private ContentScope $scope,
        private IUserSession $userSession,
    ) {
        parent::__construct($appName, $request);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchivePublicPage')]
    public function record(string $s = '', string $source = '', array $items = []): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            $response = new DataResponse(['success' => false], $scope);
            if ($scope === Http::STATUS_NOT_FOUND && $s !== '') {
                // Unbekannter Link: wie beim Aufruf der Seite gedrosselt
                $response->throttle(['action' => 'audioarchivePublicPage']);
            }
            return $response;
        }
        $share = $scope['share'] ?? null;
        if (!is_array($share)) {
            // Eigene Dateien bzw. gemeinsamer Ordner: wird nicht gezaehlt
            return new DataResponse(['success' => true, 'recorded' => 0]);
        }
        return new DataResponse(['success' => true, 'recorded' => $this->stats->record($share['id'], $items)]);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function index(int $id, int $month = 0): DataResponse {
        $share = $this->own($id);
        if (!is_array($share)) {
            return $share;
        }
        return new DataResponse($this->stats->summary($share['id'], $month));
    }

    #[NoAdminRequired]
    public function reset(int $id): DataResponse {
        $share = $this->own($id);
        if (!is_array($share)) {
            return $share;
        }
        $this->stats->deleteForShare($share['id']);
        return new DataResponse($this->stats->summary($share['id']));
    }

    private function own(int $id): array|DataResponse {
        $uid = $this->userSession->getUser()?->getUID();
        if ($uid === null) {
            return new DataResponse(['error' => 'not_authenticated'], Http::STATUS_UNAUTHORIZED);
        }
        $share = $this->shares->findById($id);
        if ($share === null || $share['creator'] !== $uid) {
            return new DataResponse(['error' => 'Freigabe nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }
        return $share;
    }
}
