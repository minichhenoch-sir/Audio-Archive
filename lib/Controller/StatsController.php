<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Controller;

use OCA\AudioArchive\Service\AudioFolder;
use OCA\AudioArchive\Service\ContentScope;
use OCA\AudioArchive\Service\MetadataReader;
use OCA\AudioArchive\Service\ShareService;
use OCA\AudioArchive\Service\StatsService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\BruteForceProtection;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\Files\File;
use OCP\Files\Folder;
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
        private AudioFolder $audioFolder,
        private MetadataReader $metadata,
    ) {
        parent::__construct($appName, $request);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    #[BruteForceProtection(action: 'audioarchivePublicPage')]
    public function record(string $s = '', string $source = '', array $items = [], array $times = []): DataResponse {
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
        if (($share['settings']['stats'] ?? true) === false) {
            // Statistik fuer diese Freigabe ausgeschaltet (ab 1.8.0): nichts zaehlen
            return new DataResponse(['success' => true, 'recorded' => 0, 'off' => true]);
        }
        return new DataResponse(['success' => true, 'recorded' => $this->stats->record($share['id'], $items, $times)]);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function index(int $id, string $range = 'all'): DataResponse {
        $share = $this->own($id);
        if (!is_array($share)) {
            return $share;
        }
        if (!in_array($range, ['all', 'w4', 'm3', 'm12'], true) && !preg_match('/^\d{6}$/', $range)) {
            $range = 'all';
        }
        $summary = $this->stats->summary($share['id'], $range);
        $summary['items'] = $this->withDurations($share, $summary['items']);
        return new DataResponse($summary + [
            'enabled' => ($share['settings']['stats'] ?? true) !== false,
            'charts' => $share['settings']['statsCharts'] ?? [],
            'metric' => $share['settings']['statsMetric'] ?? 'seconds',
        ]);
    }

    #[NoAdminRequired]
    public function reset(int $id): DataResponse {
        $share = $this->own($id);
        if (!is_array($share)) {
            return $share;
        }
        $this->stats->deleteForShare($share['id']);
        return new DataResponse(['success' => true]);
    }

    /**
     * Laenge der Aufnahmen ergaenzen (ab 1.16.0) - fuer die relative Hoerzeit.
     * Schonend: Je Ordner eine Abfrage, die Laengen stehen meist schon in der
     * Tabelle; Unbekanntes wird nur kurz nachgelesen, der Rest beim naechsten
     * Oeffnen. null = Laenge unbekannt oder Datei nicht mehr da.
     *
     * @param list<array{path: string, seconds: int, plays: int}> $items
     */
    private function withDurations(array $share, array $items): array {
        $end = microtime(true) + 3.0;
        $files = [];
        $root = $items !== [] ? $this->shares->rootFolder($share) : null;
        if ($root !== null) {
            $byDir = [];
            foreach ($items as $i => $item) {
                $cut = strrpos($item['path'], '/');
                $dir = $cut === false ? '' : substr($item['path'], 0, $cut);
                $byDir[$dir][$cut === false ? $item['path'] : substr($item['path'], $cut + 1)] = $i;
            }
            foreach ($byDir as $dir => $names) {
                if (microtime(true) > $end) {
                    break;
                }
                try {
                    $folder = $this->audioFolder->resolveIn($root, (string)$dir);
                    foreach ($folder instanceof Folder ? $folder->getDirectoryListing() : [] as $node) {
                        if ($node instanceof File && isset($names[$node->getName()])) {
                            $files[$names[$node->getName()]] = $node;
                        }
                    }
                } catch (\Throwable $e) {
                    // Ordner gerade nicht erreichbar: Laenge bleibt unbekannt
                }
            }
        }
        $known = $files !== [] ? $this->metadata->peekMany(array_values($files)) : [];
        foreach ($items as $i => $item) {
            $meta = null;
            if (isset($files[$i])) {
                $meta = $known[$files[$i]->getId()] ?? null;
                if ($meta === null && microtime(true) < $end) {
                    $meta = $this->metadata->read($files[$i]);
                }
            }
            $duration = (float)($meta['duration'] ?? 0);
            $items[$i]['duration'] = $duration > 0 ? round($duration, 1) : null;
        }
        return $items;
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
