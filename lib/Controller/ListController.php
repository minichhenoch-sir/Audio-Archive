<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Controller;

use OCA\AudioArchive\AppInfo\Application;
use OCA\AudioArchive\Service\AccessGuard;
use OCA\AudioArchive\Service\AudioFolder;
use OCA\AudioArchive\Service\ContentScope;
use OCA\AudioArchive\Service\CoverFinder;
use OCA\AudioArchive\Service\MetadataReader;
use OCA\AudioArchive\Service\NameRules;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataResponse;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\IAppConfig;
use OCP\IConfig;
use OCP\IRequest;
use OCP\ITagManager;
use OCP\IUserSession;

/**
 * Liefert den Inhalt EINES Ordners als JSON.
 *
 * Die Ordnerstruktur wird 1:1 so abgebildet, wie sie angelegt ist - beliebig
 * tief verschachtelt, ohne feste Ebenen. Unterordner zuerst, dann Dateien,
 * beides natuerlich sortiert (2 vor 10).
 */
class ListController extends Controller {

    public function __construct(
        string $appName,
        IRequest $request,
        private AccessGuard $guard,
        private AudioFolder $audioFolder,
        private MetadataReader $metadata,
        private IAppConfig $appConfig,
        private ContentScope $scope,
        private CoverFinder $covers,
        private ITagManager $tagManager,
        private IUserSession $userSession,
        private IConfig $config,
        private \OCA\AudioArchive\Service\Transcoder $transcoder,
    ) {
        parent::__construct($appName, $request);
    }

    // ------------------------------------------------------------------
    // Favoriten (ab 0.24.0, Vikunja #3)
    //
    // Angemeldete Nutzer: echte Nextcloud-Favoriten - derselbe Stern wie in
    // "Dateien" (dort sichtbar, soweit die Datei in den eigenen Dateien des
    // Nutzers liegt). Ohne Konto (Links) merkt sich das Geraet die
    // Favoriten selbst, siehe app.js. Abschaltbar in der Verwaltung und je
    // Nutzer.
    // ------------------------------------------------------------------

    /** Sind Favoriten fuer diesen Aufruf eingeschaltet? */
    public function favoritesEnabled(): bool {
        if (!$this->appConfig->getValueBool(Application::APP_ID, Application::SETTING_FEATURE_FAVORITES, true)) {
            return false;
        }
        $user = $this->userSession->getUser();
        return $user === null
            || $this->config->getUserValue($user->getUID(), Application::APP_ID, Application::USER_FAVORITES, '1') !== '0';
    }

    /** @return array<int, true>|null Kennungen der Nextcloud-Favoriten, null = nicht angemeldet */
    private function favoriteIds(string $s): ?array {
        if ($s !== '' || $this->userSession->getUser() === null || !$this->favoritesEnabled()) {
            return null;
        }
        try {
            $tags = $this->tagManager->load('files');
            $ids = $tags !== null ? $tags->getFavorites() : [];
        } catch (\Throwable $e) {
            return [];
        }
        return is_array($ids) ? array_fill_keys(array_map('intval', $ids), true) : [];
    }

    /**
     * Favoriten der Quelle (angemeldet): Ordner und Aufnahmen, die als
     * Favorit markiert sind und in dieser Quelle liegen.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function favorites(string $source = AudioFolder::SOURCE_SHARED): DataResponse {
        $scope = $this->scope->resolve($source, '');
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Nicht gefunden.'], $scope);
        }
        $ids = $this->favoriteIds('');
        if ($ids === null) {
            return new DataResponse(['error' => 'not_authenticated'], Http::STATUS_UNAUTHORIZED);
        }
        $root = $scope['root'];
        $dirs = [];
        $files = [];
        $covers = [];
        foreach (array_keys($ids) as $id) {
            if (count($dirs) + count($files) >= 500) {
                break;
            }
            try {
                $node = method_exists($root, 'getFirstNodeById') ? $root->getFirstNodeById($id) : ($root->getById($id)[0] ?? null);
            } catch (\Throwable $e) {
                $node = null;
            }
            if ($node === null || $node->getPath() === $root->getPath()) {
                continue;
            }
            $relative = $this->audioFolder->relativePath($root, $node);
            if ($relative === '' || str_starts_with($node->getName(), '.')) {
                continue;
            }
            if ($node instanceof Folder) {
                // Nur Ordner mit Aufnahmen - sonst stuenden hier alle
                // Nextcloud-Favoriten wie "Dokumente"
                $budget = 300;
                if ($this->firstWithAudio([$node], $budget) === null) {
                    continue;
                }
                $dirs[] = ['type' => 'dir', 'name' => $node->getName(), 'path' => $relative,
                    'count' => null, 'added' => self::folderAdded($node), 'fav' => true, 'id' => $node->getId()];
            } elseif ($node instanceof File && $this->audioFolder->isAllowedFile($node)) {
                $parent = $node->getParent();
                $pid = $parent->getId();
                $covers[$pid] ??= false;
                $entry = $this->fileEntry($node, $parent, $root, $relative, $covers[$pid]);
                $entry['fav'] = true;
                // Kennung: dieselbe Datei kann ueber zwei Quellen erreichbar sein
                $entry['id'] = $node->getId();
                $files[] = $entry;
            }
        }
        usort($dirs, static fn ($a, $b) => strnatcasecmp($a['path'], $b['path']));
        usort($files, static fn ($a, $b) => strnatcasecmp($a['path'], $b['path']));
        return new DataResponse(['results' => array_merge($dirs, $files)]);
    }

    /** Stern setzen oder entfernen (angemeldet). */
    #[NoAdminRequired]
    public function setFavorite(string $path = '', string $source = AudioFolder::SOURCE_SHARED, bool $on = true): DataResponse {
        if ($this->userSession->getUser() === null) {
            return new DataResponse(['error' => 'not_authenticated'], Http::STATUS_UNAUTHORIZED);
        }
        if (!$this->favoritesEnabled()) {
            return new DataResponse(['error' => 'Favoriten sind abgeschaltet.'], Http::STATUS_FORBIDDEN);
        }
        $scope = $this->scope->resolve($source, '');
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Nicht gefunden.'], $scope);
        }
        $node = $this->audioFolder->resolveIn($scope['root'], $path);
        if ($node === null || trim($path, '/') === ''
            || !($node instanceof Folder || $this->audioFolder->isAllowedFile($node))) {
            return new DataResponse(['error' => 'Nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }
        try {
            $tags = $this->tagManager->load('files');
            if ($tags === null) {
                throw new \RuntimeException('Favoriten sind auf diesem Server nicht verfügbar.');
            }
            $ok = $on ? $tags->addToFavorites($node->getId()) : $tags->removeFromFavorites($node->getId());
        } catch (\Throwable $e) {
            return new DataResponse(['error' => 'Favorit konnte nicht gespeichert werden.'], Http::STATUS_INTERNAL_SERVER_ERROR);
        }
        return new DataResponse(['fav' => $on, 'ok' => (bool)$ok]);
    }

    /**
     * @param string $source 'shared' (gemeinsamer Ordner, Vorgabe) oder
     *                       'home' (eigene Dateien, nur angemeldet)
     * @param string $s      Token einer Freigabe (oeffentliche Seite einer
     *                       Nutzer-Freigabe); hat Vorrang vor $source
     */
    #[PublicPage]
    #[NoCSRFRequired]
    public function index(string $path = '', string $source = AudioFolder::SOURCE_SHARED, string $s = ''): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            return new DataResponse(
                ['error' => $scope === Http::STATUS_UNAUTHORIZED ? 'not_authenticated' : 'Ordner nicht gefunden.'],
                $scope
            );
        }
        $root = $scope['root'];
        $source = $s !== '' ? AudioFolder::SOURCE_SHARED : ContentScope::canonicalSource($source);

        $node = $this->audioFolder->resolveIn($root, $path);
        if (!$node instanceof Folder) {
            return new DataResponse(['error' => 'Ordner nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }

        $relative = $this->audioFolder->relativePath($root, $node);
        // Nextcloud-Favoriten des Nutzers (ab 0.24.0), null = keine
        $favIds = $this->favoriteIds($s);

        $dirs = [];
        $files = [];
        // Ordnerbild (beliebiger Name, nur dieser Ordner) - erst suchen, wenn eine Aufnahme
        // kein eingebettetes Cover hat, und dann nur einmal je Ordner
        $folderCover = false;

        /*
         * Schneller (ab 0.34.0, Vikunja #43):
         *  - Die Anzahl der Aufnahmen je Unterordner wird nur noch gezaehlt,
         *    wenn die Verwaltung sie anzeigen laesst. Das Zaehlen geht durch
         *    alle Unterordner und war ganz oben die teuerste Arbeit.
         *  - Bekannte Angaben aller Aufnahmen kommen mit EINER Abfrage.
         *  - Noch nie gelesene Dateien werden nur eine kurze Zeit lang
         *    gelesen; den Rest liefert die naechste Anfrage nach
         *    ('pending' => true, die Oberflaeche fragt dann selbst nach).
         *    Vorher wartete man beim ersten Oeffnen, bis alle gelesen waren.
         */
        $countFolders = $scope['countFolders'] && $this->appConfig->getValueBool(
            Application::APP_ID, Application::SETTING_SHOW_FOLDER_COUNT, false
        );
        $listing = $node->getDirectoryListing();
        $known = $this->metadata->peekMany(array_values(array_filter(
            $listing,
            fn ($c) => !($c instanceof Folder) && !str_starts_with($c->getName(), '.') && $this->audioFolder->isAllowedFile($c)
        )));
        $deadline = microtime(true) + self::LIST_READ_BUDGET;
        $pending = false;

        foreach ($listing as $child) {
            $name = $child->getName();
            if (str_starts_with($name, '.')) {
                continue;
            }

            $childRelative = ltrim($relative . '/' . $name, '/');

            if ($child instanceof Folder) {
                $dirs[] = [
                    'type' => 'dir',
                    'name' => $name,
                    'path' => $childRelative,
                    // null = nicht gezaehlt (eigene Dateien, siehe ContentScope)
                    'count' => $countFolders ? $this->audioFolder->countRecursive($child) : null,
                    // Datum fuer Anzeige und Sortierung (ab 0.22.0, Vikunja #30)
                    'added' => self::folderAdded($child),
                    'fav' => $favIds !== null && isset($favIds[$child->getId()]),
                ];
                continue;
            }

            if (!$this->audioFolder->isAllowedFile($child)) {
                continue;
            }

            /** @var File $child */
            $meta = $known[(int)$child->getId()] ?? null;
            if ($meta === null && microtime(true) > $deadline) {
                $pending = true;
                $meta = MetadataReader::EMPTY; // kommt mit der naechsten Anfrage
            }
            $entry = $this->fileEntry($child, $node, $root, $childRelative, $folderCover, $meta);
            $entry['fav'] = $favIds !== null && isset($favIds[$child->getId()]);
            $files[] = $entry;
        }

        usort($dirs, static fn ($a, $b) => strnatcasecmp($a['name'], $b['name']));
        usort($files, static fn ($a, $b) => strnatcasecmp($a['name'], $b['name']));

        /*
         * Angezeigte Namen nach den Namensmustern der Freigabe (ab 1.10.0):
         * Die Web-Oberflaeche rechnet sie selbst aus (js/name-rules.js),
         * die Handy-App nimmt sie von hier. Nur mit Mustern vorhanden.
         */
        $rules = is_array($scope['share'] ?? null) ? ($scope['share']['settings']['nameRules'] ?? []) : [];
        if (is_array($rules) && $rules !== []) {
            $shownDirs = $dirs !== [] ? NameRules::applyAll($rules, array_column($dirs, 'name'), 'dir', $relative) : [];
            $shownFiles = $files !== [] ? NameRules::applyAll($rules, array_column($files, 'name'), 'file', $relative,
                array_column($files, 'file')) : [];
            foreach ($dirs as &$d) {
                $d['shown'] = $shownDirs[$d['name']] ?? null;
            }
            unset($d);
            foreach ($files as &$f) {
                $f['shown'] = $shownFiles[$f['name']] ?? null;
            }
            unset($f);
        }

        $parent = null;
        if ($relative !== '') {
            $pos = strrpos($relative, '/');
            $parent = ($pos === false) ? '' : substr($relative, 0, $pos);
        }

        return new DataResponse([
            'source' => $source,
            'path' => $relative,
            'parent' => $parent,
            'entries' => array_merge($dirs, $files),
            // ab 0.34.0: true = Angaben einzelner Aufnahmen werden noch gelesen
            'pending' => $pending,
            'features' => [
                'offline' => $scope['offline'],
                'download' => $scope['download'],
                'folderDownload' => $scope['folderDownload'] ?? false,
                // Umwandlung in MP3 fuer nicht abspielbare Formate (ab 0.27.0)
                'transcode' => $this->transcoder->enabled(),
                // Kommentare und Bewertung (ab 0.29.0, Vikunja #5)
                'comments' => $scope['comments'] ?? false,
                'rating' => $scope['rating'] ?? false,
            ],
        ]);
    }

    /**
     * Nur die Unterordner eines Ordners - fuer den Ordnerbaum in der
     * Seitenleiste. hasChildren steuert, ob der Eintrag aufklappbar ist.
     * Nur fuer angemeldete Nutzer; die oeffentliche Seite hat keinen Baum.
     */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function tree(string $path = '', string $source = AudioFolder::SOURCE_SHARED): DataResponse {
        if (!$this->guard->isLoggedInUser()) {
            return new DataResponse(['error' => 'not_authenticated'], Http::STATUS_UNAUTHORIZED);
        }

        // Gleiche Pruefung wie bei der Ordnerliste - gilt auch fuer
        // Freigaben, die mit dem Nutzer geteilt sind ('in:<id>')
        $scope = $this->scope->resolve($source, '');
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Ordner nicht gefunden.'], $scope);
        }
        $source = ContentScope::canonicalSource($source);
        $root = $scope['root'];
        $node = $this->audioFolder->resolveIn($root, $path);
        if (!$node instanceof Folder) {
            return new DataResponse(['error' => 'Ordner nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }

        $relative = $this->audioFolder->relativePath($root, $node);
        $dirs = [];

        foreach ($node->getDirectoryListing() as $child) {
            if (!$child instanceof Folder || str_starts_with($child->getName(), '.')) {
                continue;
            }

            $hasChildren = false;
            try {
                foreach ($child->getDirectoryListing() as $grandChild) {
                    if ($grandChild instanceof Folder && !str_starts_with($grandChild->getName(), '.')) {
                        $hasChildren = true;
                        break;
                    }
                }
            } catch (\Throwable $e) {
                // Nicht lesbar (z.B. externer Speicher offline) - dann eben nicht aufklappbar
            }

            $dirs[] = [
                'name' => $child->getName(),
                'path' => ltrim($relative . '/' . $child->getName(), '/'),
                'hasChildren' => $hasChildren,
            ];
        }

        usort($dirs, static fn ($a, $b) => strnatcasecmp($a['name'], $b['name']));

        return new DataResponse(['source' => $source, 'path' => $relative, 'dirs' => $dirs]);
    }

    /**
     * Ausfuehrliche Angaben zu EINER Aufnahme fuer die Info-Ansicht im
     * Vollbild-Player (ab 0.15). Gleiche Zugangspruefung wie die Liste.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    public function info(string $path = '', string $source = AudioFolder::SOURCE_SHARED, string $s = ''): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Aufnahme nicht gefunden.'], $scope);
        }
        $node = $this->audioFolder->resolveIn($scope['root'], $path);
        if (!$node instanceof File || !$this->audioFolder->isAllowedFile($node)) {
            return new DataResponse(['error' => 'Aufnahme nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }

        $relative = $this->audioFolder->relativePath($scope['root'], $node);
        $folder = str_contains($relative, '/') ? substr($relative, 0, (int)strrpos($relative, '/')) : '';

        return new DataResponse([
            'tags' => $this->metadata->readDetails($node),
            'file' => [
                'name' => $node->getName(),
                'folder' => $folder,
                'size' => $node->getSize(),
                'mtime' => $node->getMTime(),
            ],
        ]);
    }

    /** Hoechstens so viele Ordner werden bei der Suche angesehen. */
    private const NEXT_FOLDER_LIMIT = 3000;

    /**
     * Der naechste Ordner mit Aufnahmen in Baum-Reihenfolge (ab 0.15) - fuer
     * "danach mit dem naechsten Ordner weiter".
     *
     * Reihenfolge wie ein Inhaltsverzeichnis: zuerst die Unterordner des
     * gerade gehoerten Ordners, dann der naechste Ordner daneben, und am
     * Ende einer Ebene geht es eine Ebene hoeher weiter. Ordner ohne
     * Aufnahmen werden uebersprungen, ihre Unterordner aber durchsucht. Nie
     * ausserhalb der Wurzel der Quelle.
     *
     * Antwort: {path} oder {path: null}, wenn danach nichts mehr kommt.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    public function next(string $path = '', string $source = AudioFolder::SOURCE_SHARED, string $s = ''): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Ordner nicht gefunden.'], $scope);
        }
        $root = $scope['root'];
        $node = $this->audioFolder->resolveIn($root, $path);
        if (!$node instanceof Folder) {
            return new DataResponse(['error' => 'Ordner nicht gefunden.'], Http::STATUS_NOT_FOUND);
        }

        $budget = self::NEXT_FOLDER_LIMIT;

        // 1. Unterordner des aktuellen Ordners
        $found = $this->firstWithAudio($this->subfolders($node), $budget);

        // 2. Danach Geschwister, von innen nach aussen
        $current = $node;
        $rootPath = rtrim($root->getPath(), '/');
        while ($found === null && $budget > 0 && rtrim($current->getPath(), '/') !== $rootPath) {
            try {
                $parent = $current->getParent();
            } catch (\Throwable $e) {
                break;
            }
            $siblings = $this->subfolders($parent);
            $after = [];
            $seen = false;
            foreach ($siblings as $sibling) {
                if ($seen) {
                    $after[] = $sibling;
                } elseif ($sibling->getId() === $current->getId()) {
                    $seen = true;
                }
            }
            $found = $this->firstWithAudio($after, $budget);
            $current = $parent;
        }

        return new DataResponse([
            'path' => $found !== null ? $this->audioFolder->relativePath($root, $found) : null,
        ]);
    }

    /**
     * Eintrag einer Aufnahme fuer Liste und Suche.
     *
     * @param File|false|null $folderCover Ordnerbild des Ordners, einmal je
     *                                     Ordner gesucht (false = noch nicht)
     */
    private function fileEntry(File $file, Folder $parent, Folder $root, string $relative, mixed &$folderCover, ?array $meta = null): array {
        // Schon bekannte Angaben werden mitgegeben (ab 0.34.0) - sonst lesen
        $meta ??= $this->metadata->read($file);

        // Cover: 'v' ist die Versionskennung fuer die Adresse, damit ein
        // geaendertes Bild nicht aus dem Browser-Speicher kommt
        $coverVersion = null;
        if ($meta['cover'] ?? false) {
            $coverVersion = 'e' . $file->getMTime();
        } else {
            if ($folderCover === false) {
                $folderCover = $this->covers->imageFor($parent, $root);
            }
            if ($folderCover !== null) {
                $coverVersion = 'f' . $folderCover->getId() . '-' . $folderCover->getMTime();
            }
        }

        $name = $file->getName();
        return [
            'type' => 'file',
            'cover' => $coverVersion,
            'name' => pathinfo($name, PATHINFO_FILENAME),
            'file' => $name,
            'path' => $relative,
            'size' => $file->getSize(),
            'duration' => $meta['duration'],
            'artist' => $meta['artist'],
            'album' => $meta['album'],
            'title' => $meta['title'],
            // Zuletzt geaendert - Anzeige und Sortierung (ab 0.22.0)
            'mtime' => (int)$file->getMTime(),
        ];
    }

    /**
     * "Hinzugefuegt" eines Ordners (ab 0.22.0, Vikunja #30): Erstellzeit,
     * sonst Zeitpunkt des Hochladens, sonst Aenderungszeit. Die ersten
     * beiden kennt Nextcloud nur, wenn der Ordner ueber Nextcloud angelegt
     * wurde; die Aenderungszeit eines Ordners steigt, sobald darin etwas
     * hinzukommt.
     */
    private static function folderAdded(Folder $folder): int {
        try {
            $created = (int)$folder->getCreationTime();
            if ($created > 0) {
                return $created;
            }
            $uploaded = (int)$folder->getUploadTime();
            if ($uploaded > 0) {
                return $uploaded;
            }
        } catch (\Throwable $e) {
            // aeltere Speicher ohne diese Angaben
        }
        return (int)$folder->getMTime();
    }

    // ------------------------------------------------------------------
    // Suche (ab 0.22.0, Vikunja #32)
    // ------------------------------------------------------------------

    private const SEARCH_MAX_FOLDERS = 4000;
    private const SEARCH_MAX_FILES = 40000;
    private const SEARCH_MAX_RESULTS = 150;
    /** Sekunden, die das Oeffnen eines Ordners noch nie gelesene Dateien liest (ab 0.34.0). */
    private const LIST_READ_BUDGET = 1.5;
    /** Sekunden, in denen noch nicht zwischengespeicherte Angaben gelesen werden. */
    private const SEARCH_READ_BUDGET = 4.0;

    /**
     * Sucht in der Quelle (gemeinsamer Ordner, eigene Dateien bzw.
     * Freigabe) - mit $path nur im geoeffneten Ordner samt Unterordnern
     * (ab 0.28.0, Vikunja #32; Vorgabe der Verwaltung "Suchbereich"):
     * Ordner nach Namen, Aufnahmen nach Datei- und Ordnername
     * sowie Titel, Kuenstler und Album. Mehrere Woerter muessen alle
     * vorkommen ("vortrag 2024"), Gross-/Kleinschreibung egal.
     *
     * Die Angaben aus den Dateien kommen aus dem Zwischenspeicher; noch
     * nicht gelesene Dateien werden nur innerhalb eines Zeitbudgets gelesen.
     * Reicht es nicht, meldet die Antwort complete=false.
     */
    /**
     * Namen fuer die Vorschau der Namensmuster (ab 1.2.4): Ordner und
     * Aufnahmen des geoeffneten Ordners UND seiner Unterordner, je Ordner
     * gruppiert (fuer {x:mehrere} zaehlen nur Nachbarn im selben Ordner).
     * Nur Namen aus dem Dateisystem, keine Angaben aus den Dateien - schnell.
     */
    #[PublicPage]
    #[NoCSRFRequired]
    public function names(string $path = '', string $source = AudioFolder::SOURCE_SHARED, string $s = ''): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Nicht gefunden.'], $scope);
        }
        $root = $scope['root'];
        $start = $root;
        if (trim($path, '/') !== '') {
            $node = $this->audioFolder->resolveIn($root, $path);
            if (!$node instanceof Folder) {
                return new DataResponse(['error' => 'Ordner nicht gefunden.'], Http::STATUS_NOT_FOUND);
            }
            $start = $node;
        }
        $groups = [];
        $total = 0;
        $complete = true;
        $queue = [[$start, '', 0]];
        while ($queue !== []) {
            [$folder, $rel, $depth] = array_shift($queue);
            if (count($groups) >= 400 || $total >= 4000) {
                $complete = false;
                break;
            }
            try {
                $listing = $folder->getDirectoryListing();
            } catch (\Throwable $e) {
                continue;
            }
            $dirs = [];
            $files = [];
            $sub = [];
            foreach ($listing as $child) {
                $name = $child->getName();
                if (str_starts_with($name, '.')) {
                    continue;
                }
                if ($child instanceof Folder) {
                    $dirs[] = $name;
                    if ($depth < 8) {
                        $sub[] = [$child, ltrim($rel . '/' . $name, '/'), $depth + 1];
                    } else {
                        $complete = false;
                    }
                } elseif ($this->audioFolder->isAllowedFile($child)) {
                    $files[] = NameRules::withoutExtension($name);
                }
            }
            if ($dirs !== [] || $files !== []) {
                natcasesort($dirs);
                natcasesort($files);
                $groups[] = ['path' => $rel, 'dirs' => array_values($dirs), 'files' => array_values($files)];
                $total += count($dirs) + count($files);
            }
            usort($sub, static fn ($a, $b) => strnatcasecmp($a[1], $b[1]));
            foreach ($sub as $item) {
                $queue[] = $item;
            }
        }
        return new DataResponse(['groups' => $groups, 'complete' => $complete]);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    public function search(string $q = '', string $source = AudioFolder::SOURCE_SHARED, string $s = '', string $path = ''): DataResponse {
        $scope = $this->scope->resolve($source, $s);
        if (is_int($scope)) {
            return new DataResponse(['error' => 'Nicht gefunden.'], $scope);
        }
        $terms = self::searchTerms($q);
        if ($terms === []) {
            return new DataResponse(['results' => [], 'complete' => true]);
        }
        $root = $scope['root'];
        $deadline = microtime(true) + self::SEARCH_READ_BUDGET;

        // Startordner (ab 0.28.0): geoeffneter Ordner, sonst die ganze Quelle.
        // Verglichen wird nur der Pfad unterhalb des Startordners - sonst
        // passte der Name des Startordners selbst auf jede Aufnahme darin.
        $start = $root;
        $base = '';
        if (trim($path, '/') !== '') {
            $node = $this->audioFolder->resolveIn($root, $path);
            if (!$node instanceof Folder) {
                return new DataResponse(['error' => 'Ordner nicht gefunden.'], Http::STATUS_NOT_FOUND);
            }
            $start = $node;
            $base = $this->audioFolder->relativePath($root, $node);
        }
        $below = static fn (string $rel): string => $base === '' ? $rel : substr($rel, strlen($base) + 1);
        /*
         * Namensmuster der Freigabe (ab 1.2.1, Vikunja #67): Gesucht wird in
         * den ANGEZEIGTEN Namen von Ordnern und Aufnahmen, nicht in den
         * Dateinamen. Titel, Kuenstler und Album aus der Datei zaehlen weiter.
         */
        $rules = is_array($scope['share'] ?? null) ? ($scope['share']['settings']['nameRules'] ?? []) : [];

        $dirs = [];
        $files = [];
        $complete = true;
        // Angaben noch nicht gelesener Dateien fehlen nur wegen des Zeitbudgets;
        // die naechste Anfrage liest weiter (die Oberflaeche fragt dann selbst nach)
        $pending = false;
        // Wie viele Aufnahmen wegen des Zeitbudgets noch ungelesen blieben (ab 0.38.0)
        $unread = 0;
        $folders = 0;
        $seenFiles = 0;
        // Dritter Wert: angezeigter Pfad unterhalb des Startordners (Muster)
        $queue = [[$start, $base, '']];

        while ($queue !== []) {
            [$folder, $relative, $shownRelative] = array_shift($queue);
            if (++$folders > self::SEARCH_MAX_FOLDERS) {
                $complete = false;
                break;
            }
            try {
                $listing = $folder->getDirectoryListing();
            } catch (\Throwable $e) {
                continue;
            }
            $folderCover = false;
            $subfolders = [];
            // Bekannte Angaben aller Aufnahmen dieses Ordners mit einer Abfrage (ab 0.25.1)
            $known = $this->metadata->peekMany(array_values(array_filter(
                $listing,
                fn ($c) => !($c instanceof Folder) && $this->audioFolder->isAllowedFile($c)
            )));
            // Angezeigte Namen dieses Ordners mit Blick auf die Nachbarn
            // ({x:mehrere}, ab 1.2.3) - je Ordner einmal
            $shownDirs = [];
            $shownFiles = [];
            if ($rules !== []) {
                $dirNames = [];
                $fileNames = [];
                $realNames = [];
                foreach ($listing as $c) {
                    if (str_starts_with($c->getName(), '.')) {
                        continue;
                    }
                    if ($c instanceof Folder) {
                        $dirNames[] = $c->getName();
                    } else {
                        $fileNames[] = NameRules::withoutExtension($c->getName());
                        $realNames[] = $c->getName();
                    }
                }
                // Mit dem Pfad des Ordners (ab 1.4.0): Regeln koennen nur fuer
                // bestimmte Ordner gelten, eigene Namen fuer einzelne Eintraege
                $shownDirs = NameRules::applyAll($rules, $dirNames, 'dir', $relative);
                $shownFiles = NameRules::applyAll($rules, $fileNames, 'file', $relative, $realNames);
            }
            foreach ($listing as $child) {
                $name = $child->getName();
                if (str_starts_with($name, '.')) {
                    continue;
                }
                $childRelative = ltrim($relative . '/' . $name, '/');
                if ($child instanceof Folder) {
                    $shownName = $rules === [] ? null : ($shownDirs[$name] ?? null);
                    $shownChild = ltrim($shownRelative . '/' . ($shownName ?? $name), '/');
                    $subfolders[] = [$child, $childRelative, $shownChild];
                    $dirHay = $rules === [] ? $below($childRelative) : $shownChild;
                    if (count($dirs) < self::SEARCH_MAX_RESULTS && self::matches($terms, $dirHay)) {
                        $dirs[] = [
                            'type' => 'dir',
                            'name' => $name,
                            'path' => $childRelative,
                            'count' => null,
                            'added' => self::folderAdded($child),
                            // Angezeigter Name (Namensmuster, ab 1.2.3)
                            ...($rules !== [] ? ['shown' => $shownName] : []),
                        ];
                    }
                    continue;
                }
                if (!$this->audioFolder->isAllowedFile($child) || count($files) >= self::SEARCH_MAX_RESULTS) {
                    continue;
                }
                if (++$seenFiles > self::SEARCH_MAX_FILES) {
                    $complete = false;
                    break 2;
                }
                /** @var File $child */
                $shownFile = $rules === [] ? null : ($shownFiles[NameRules::withoutExtension($name)] ?? null);
                $haystack = $rules === [] ? $below($childRelative)
                    : ltrim($shownRelative . '/' . ($shownFile ?? $name), '/');
                if (!self::matches($terms, $haystack)) {
                    // Angaben aus der Datei: zwischengespeichert, sonst nur mit Zeit
                    $meta = $known[(int)$child->getId()] ?? null;
                    if ($meta === null) {
                        if (microtime(true) > $deadline) {
                            $complete = false;
                            $pending = true;
                            $unread++;
                            continue;
                        }
                        $meta = $this->metadata->read($child);
                        $known[(int)$child->getId()] = $meta;
                    }
                    $haystack .= ' ' . ($meta['title'] ?? '') . ' ' . ($meta['artist'] ?? '') . ' ' . ($meta['album'] ?? '');
                    if (!self::matches($terms, $haystack)) {
                        continue;
                    }
                }
                // Bekannte Angaben weitergeben statt erneut nachzuschlagen (ab 0.34.0)
                $entry = $this->fileEntry($child, $folder, $root, $childRelative, $folderCover, $known[(int)$child->getId()] ?? null);
                if ($rules !== []) {
                    $entry['shown'] = $shownFile;
                }
                $files[] = $entry;
            }
            usort($subfolders, static fn ($a, $b) => strnatcasecmp($a[1], $b[1]));
            foreach ($subfolders as $sub) {
                $queue[] = $sub;
            }
        }

        usort($dirs, static fn ($a, $b) => strnatcasecmp($a['path'], $b['path']));
        usort($files, static fn ($a, $b) => strnatcasecmp($a['path'], $b['path']));

        $limited = count($files) >= self::SEARCH_MAX_RESULTS || count($dirs) >= self::SEARCH_MAX_RESULTS
            || $folders > self::SEARCH_MAX_FOLDERS || $seenFiles > self::SEARCH_MAX_FILES;
        return new DataResponse([
            'results' => array_merge($dirs, $files),
            'complete' => $complete && !$limited,
            // ab 0.25.1: true = erneut fragen lohnt sich (Angaben werden noch gelesen)
            'pending' => $pending && count($files) < self::SEARCH_MAX_RESULTS,
            // ab 0.38.0 (Vikunja #52): Grund fuer "nicht vollstaendig" getrennt
            // melden - zu viele Treffer (genauer suchen) oder noch ungelesene
            // Angaben (Anzahl, damit die Oberflaeche den Fortschritt zeigt)
            'limited' => $limited,
            'unread' => $unread,
        ]);
    }

    /** @return list<string> */
    private static function searchTerms(string $q): array {
        $q = self::fold(trim(substr($q, 0, 200)));
        $terms = array_values(array_filter(preg_split('/\s+/u', $q) ?: [], static fn ($t) => $t !== ''));
        return strlen(implode('', $terms)) < 2 ? [] : $terms;
    }

    private static function matches(array $terms, string $haystack): bool {
        $h = self::fold($haystack);
        foreach ($terms as $t) {
            if (!str_contains($h, $t)) {
                return false;
            }
        }
        return true;
    }

    /** Kleinschreibung ohne Akzente ("Über" -> "uber", "é" -> "e"), ohne mbstring-Pflicht. */
    private static function fold(string $s): string {
        $map = [
            'Ä' => 'a', 'ä' => 'a', 'Ö' => 'o', 'ö' => 'o', 'Ü' => 'u', 'ü' => 'u', 'ß' => 'ss',
            'À' => 'a', 'Á' => 'a', 'Â' => 'a', 'à' => 'a', 'á' => 'a', 'â' => 'a',
            'È' => 'e', 'É' => 'e', 'Ê' => 'e', 'Ë' => 'e', 'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e',
            'Ì' => 'i', 'Í' => 'i', 'Î' => 'i', 'Ï' => 'i', 'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i',
            'Ò' => 'o', 'Ó' => 'o', 'Ô' => 'o', 'ò' => 'o', 'ó' => 'o', 'ô' => 'o',
            'Ù' => 'u', 'Ú' => 'u', 'Û' => 'u', 'ù' => 'u', 'ú' => 'u', 'û' => 'u',
            'Ç' => 'c', 'ç' => 'c', 'Ñ' => 'n', 'ñ' => 'n', '´' => "'", '`' => "'", '’' => "'",
        ];
        // Zerlegte Umlaute (a + Punkte, typisch fuer Dateien vom Mac auf einem
        // Netzlaufwerk und fuer manche ID3-Angaben) wie ganze behandeln (ab 1.16.1)
        $s = preg_replace('/[\x{0300}-\x{036F}]+/u', '', $s) ?? $s;
        $s = strtr($s, $map);
        return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
    }

    /** @return list<Folder> sichtbare Unterordner, natuerlich sortiert */
    private function subfolders(Folder $folder): array {
        $dirs = [];
        try {
            foreach ($folder->getDirectoryListing() as $child) {
                if ($child instanceof Folder && !str_starts_with($child->getName(), '.')) {
                    $dirs[] = $child;
                }
            }
        } catch (\Throwable $e) {
            return [];
        }
        usort($dirs, static fn ($a, $b) => strnatcasecmp($a->getName(), $b->getName()));
        return $dirs;
    }

    /**
     * Erster Ordner mit Aufnahmen in Vorwaerts-Tiefensuche ueber die
     * uebergebenen Ordner (jeweils erst der Ordner selbst, dann seine
     * Unterordner).
     *
     * @param list<Folder> $folders
     */
    private function firstWithAudio(array $folders, int &$budget): ?Folder {
        foreach ($folders as $folder) {
            if (--$budget < 0) {
                return null;
            }
            $hasAudio = false;
            try {
                foreach ($folder->getDirectoryListing() as $child) {
                    if (!str_starts_with($child->getName(), '.') && $this->audioFolder->isAllowedFile($child)) {
                        $hasAudio = true;
                        break;
                    }
                }
            } catch (\Throwable $e) {
                continue;
            }
            if ($hasAudio) {
                return $folder;
            }
            $deeper = $this->firstWithAudio($this->subfolders($folder), $budget);
            if ($deeper !== null) {
                return $deeper;
            }
        }
        return null;
    }
}
