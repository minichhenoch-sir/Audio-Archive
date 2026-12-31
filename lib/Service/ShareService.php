<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCA\AudioArchive\AppInfo\Application;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\IGroupManager;
use OCP\ISession;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Security\IHasher;
use OCP\Security\ISecureRandom;

/**
 * Freigaben, die Nutzer fuer einzelne Ordner anlegen (ab 0.12).
 *
 * Zwei Arten (Spalte 'kind', ab 0.13):
 *
 *  - link:     ein eigener oeffentlicher Link /s/<token> auf einen Ordner
 *              samt Unterordnern, mit Passwort (optional), Ablaufdatum,
 *              Offline/Download und eigenem Aussehen. Der Token ist
 *              entweder zufaellig oder ein selbst gewaehlter Wunschname.
 *
 *  - internal: nur fuer ausgewaehlte Nextcloud-Nutzer und -Gruppen. Sie
 *              sehen den Ordner in der App unter "Mit mir geteilt" - nicht
 *              in Nextclouds Dateien-App. Kein Link, kein Passwort; der
 *              Token existiert nur, weil die Spalte ihn verlangt, und wird
 *              nie herausgegeben.
 *
 * Den frueheren Administrator-Link (Einstellungen -> Verwaltung) gibt es
 * ab 1.2.0 nicht mehr; er wird beim Update als Freigabe uebernommen
 * (AdminLinkMigration, Einstellung 'fromAdmin').
 *
 * Darstellung einer Freigabe im Code: ein Array (siehe hydrate()).
 */
class ShareService {

    public const TABLE = 'audioarchive_shares';
    private const MEMBERS = 'audioarchive_share_members';
    private const SESSION_KEY = 'audioarchive_share_tokens';
    /** Angemeldete Konten je Link: [token => Kontonummer] (ab 1.7.0) */
    private const ACCOUNT_KEY = 'audioarchive_share_accounts';

    /** Zugangsart "persoenliche Konten" (ab 1.7.0) */
    public const ACCESS_ACCOUNTS = 'accounts';

    /** Wunschname: Kleinbuchstaben, Ziffern, Bindestrich; 3 bis 64 Zeichen. */
    public const SLUG_PATTERN = '/^[a-z0-9](?:[a-z0-9-]{1,62})[a-z0-9]$/';

    /**
     * Einstellungen einer Freigabe mit ihren Standardwerten.
     *
     * Der Beta-Hinweis gehoert seit 0.13 NICHT mehr dazu: Ihn schaltet
     * ausschliesslich der Administrator, und er gilt dann ueberall. Alte
     * Werte in bestehenden Freigaben werden beim Lesen verworfen.
     */
    public const SETTING_DEFAULTS = [
        'title' => '',
        'subtitle' => '',
        // Zusatzzeile auf schmalen Bildschirmen beim Scrollen stehen lassen
        // (ab 1.13.0); sonst scrollt sie mit der Liste weg
        'subtitleFixed' => false,
        // Text ueber den Aufnahmen (ab 0.31.0, Vikunja #39); '' = Text der Verwaltung
        'notice' => '',
        'design' => '',            // '' = Vorgabe (Administrator bzw. Empfaenger)
        'themeAccent' => '',       // '' = Farben der Vorgabe
        'themeBar' => '',
        'themeBase' => '',
        'style' => null,           // Werte fuer 'defined' (ab 0.17), sonst null
        'featureOffline' => true,
        'featureDownload' => false,
        // Unterordner als ZIP herunterladen (ab 0.25.0)
        'featureFolderDownload' => false,
        // Bild im Player fuer Aufnahmen ohne Cover (ab 0.20): '' = Vorgabe
        // (Archiv-Liste mit Lautsprecher), sonst ein Schluessel aus
        // AppIcon::COVER_ICONS oder 'custom' (eigenes hochgeladenes Bild)
        'coverIcon' => '',
        // Interne Freigaben (ab 0.26.0, Vikunja #8): Empfaenger duerfen den
        // Ordner weiterteilen. Wer ueber einen Link zuhoert, hat kein Konto
        // und kann nie weiterteilen.
        'allowReshare' => false,
        // Vorgabe fuer "Wiederholen" auf diesem Link (ab 0.28.0, Vikunja #2):
        // '' = Vorgabe der Verwaltung, sonst 'off', 'next', 'folder', 'one'
        'repeatDefault' => '',
        // Kommentare zu Aufnahmen ueber diese Freigabe (ab 0.29.0, Vikunja #5);
        // gilt nur, wenn die Verwaltung Kommentare eingeschaltet hat
        'featureComments' => false,
        // Weitergeteilt aus dieser internen Freigabe (Kennung), 0 = nein.
        // Wird nur vom Server gesetzt; gilt nur, solange die Ursprungs-
        // freigabe besteht und das Weiterteilen erlaubt.
        'viaShare' => 0,
        // Frueherer Administrator-Link (Einstellungen -> Verwaltung ->
        // "Oeffentlicher Zugang"), ab 1.2.0 als Freigabe uebernommen
        // (Vikunja #68). Nur vom Server gesetzt: Die Seite traegt dann wie
        // frueher Titel und Ordnernamen der Verwaltung, und gemerkte
        // Anmeldungen sowie offline Gespeichertes gelten weiter.
        'fromAdmin' => false,
        // Namensmuster (ab 1.2.0, Vikunja #67): Regeln, wie Datei- und
        // Ordnernamen angezeigt werden; ausgewertet in js/name-rules.js
        'nameRules' => [],
        // Text ueber den Aufnahmen mit X ausblendbar (ab 1.3.0):
        // '' = Vorgabe der Verwaltung, 'yes' oder 'no'
        'noticeClosable' => '',
        // Zugangsart eines Links (ab 1.7.0): '' = offen bzw. gemeinsames
        // Passwort (je nachdem, ob eins gesetzt ist), 'accounts' =
        // persoenliche Konten (AccountService). Das gemeinsame Passwort
        // bleibt dabei gespeichert, gilt aber nicht.
        'access' => '',
        // Statistik (ab 1.8.0): zaehlen an/aus, welche Diagramme die Ansicht
        // in der Freigabeliste zeigt und welche Groesse sie vorauswaehlt
        'stats' => true,
        'statsCharts' => self::STATS_CHARTS_DEFAULT,
        'statsMetric' => 'seconds',
        // Eigene Notiz des Erstellers (ab 1.15.0), z. B. an wen der Link ging.
        // Nur fuer ihn: ShareController::present() leert sie fuer alle anderen.
        'note' => '',
    ];

    /** Hoechstlaenge der Notiz (ab 1.15.0) */
    public const MAX_NOTE = 2000;

    /** Diagramme der Statistik (ab 1.8.0) */
    public const STATS_CHARTS = ['hours', 'weekdays', 'weeks', 'months', 'items'];
    public const STATS_CHARTS_DEFAULT = ['hours', 'weekdays', 'weeks', 'items'];

    /** Hoechstzahl an Namensmustern je Freigabe. */
    /** Eigene Namen fuer einzelne Ordner/Dateien je Freigabe (ab 1.4.0) */
    private const MAX_NAME_OVERRIDES = 500;
    private const MAX_NAME_RULES = 30;

    /**
     * Empfaenger "alle angemeldeten Nutzer" (ab 1.3.0): ersetzt den
     * gemeinsamen Ordner und die weiteren Quellen der Verwaltung. Nur
     * Administratoren duerfen so teilen.
     */
    public const MEMBER_ALL = 'all';
    public const MEMBER_ALL_ID = '*';

    /** Wie tief Weitergeteiltes hoechstens verkettet sein darf. */
    private const MAX_RESHARE_DEPTH = 5;

    public function __construct(
        private IDBConnection $db,
        private IRootFolder $rootFolder,
        private IAppConfig $appConfig,
        private IUserSession $userSession,
        private ISession $session,
        private IHasher $hasher,
        private ISecureRandom $secureRandom,
        private IUserManager $userManager,
        private IGroupManager $groupManager,
        private RememberLogin $remember,
        private AccountService $accounts,
        private AppKeys $appKeys,
    ) {
    }

    /** Ablauf des zuletzt gemerkten Zugangs (Unix-Zeit), 0 = nicht gemerkt (ab 0.23.0). */
    private int $rememberedUntil = 0;

    public function rememberedUntil(): int {
        return $this->rememberedUntil;
    }

    /** Duerfen angemeldete Nutzer Freigaben anlegen? (Vorgabe: ja) */
    /**
     * Darf der angemeldete Nutzer Freigaben anlegen (auch weiterteilen)?
     * Verwaltung: Teilen an, und - seit 0.32.0 (Vikunja #8) - Mitglied einer
     * der ausgewaehlten Gruppen; keine Gruppe ausgewaehlt = alle.
     */
    public function sharingAllowed(): bool {
        if (!$this->appConfig->getValueBool(Application::APP_ID, Application::SETTING_USER_SHARES, true)) {
            return false;
        }
        $groups = $this->shareGroups();
        if ($groups === []) {
            return true;
        }
        $user = $this->userSession->getUser();
        if ($user === null) {
            return false;
        }
        foreach ($groups as $gid) {
            if ($this->groupManager->isInGroup($user->getUID(), $gid)) {
                return true;
            }
        }
        return false;
    }

    /** @return list<string> Gruppen, die teilen duerfen (leer = alle) */
    public function shareGroups(): array {
        $raw = json_decode($this->appConfig->getValueString(
            Application::APP_ID, Application::SETTING_SHARE_GROUPS, '[]'
        ), true);
        return is_array($raw) ? array_values(array_filter(array_map('strval', $raw), static fn ($g) => $g !== '')) : [];
    }

    // ------------------------------------------------------------------
    // Wunschnamen
    // ------------------------------------------------------------------

    /**
     * Macht aus einer Eingabe einen Wunschnamen: Kleinbuchstaben, Umlaute
     * ausgeschrieben, Leerzeichen und Sonderzeichen als Bindestrich.
     * "Konzert Abend" -> "konzert-abend".
     */
    public static function normalizeSlug(string $input): string {
        $s = mb_strtolower(trim($input), 'UTF-8');
        $s = strtr($s, ['ä' => 'ae', 'ö' => 'oe', 'ü' => 'ue', 'ß' => 'ss']);
        $s = (string)preg_replace('/[^a-z0-9]+/', '-', $s);
        return trim($s, '-');
    }

    /**
     * Prueft einen (bereits normalisierten) Wunschnamen.
     *
     * @param int|null $exceptId Freigabe, die den Namen behalten darf
     * @return string Fehlermeldung, leer wenn in Ordnung
     */
    public function validateSlug(string $slug, ?int $exceptId = null): string {
        if (!preg_match(self::SLUG_PATTERN, $slug)) {
            return 'Der Wunschname braucht 3 bis 64 Zeichen: Buchstaben a–z, Ziffern und Bindestriche.';
        }
        if (!$this->isTokenAvailable($slug, $exceptId)) {
            return 'Dieser Name ist bereits vergeben.';
        }
        return '';
    }

    /**
     * Ist ein Token noch frei? Geprueft gegen alle Freigaben (auch
     * abgelaufene - deren Link soll nicht unbemerkt auf fremde Inhalte
     * zeigen) und gegen den Administrator-Link. Gross-/Kleinschreibung
     * zaehlt dabei nicht, weil Wunschnamen auch so gefunden werden.
     */
    public function isTokenAvailable(string $token, ?int $exceptId = null): bool {
        $adminToken = $this->appConfig->getValueString(
            Application::APP_ID, Application::SETTING_PUBLIC_TOKEN, ''
        );
        if ($adminToken !== '' && strtolower($adminToken) === strtolower($token)) {
            return false;
        }

        $qb = $this->db->getQueryBuilder();
        $qb->select('id')->from(self::TABLE)
            ->where($qb->expr()->eq(
                $qb->func()->lower('token'),
                $qb->createNamedParameter(strtolower($token))
            ));
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            if ($exceptId === null || (int)$row['id'] !== $exceptId) {
                $result->closeCursor();
                return false;
            }
        }
        $result->closeCursor();
        return true;
    }

    private function randomToken(): string {
        return $this->secureRandom->generate(
            20,
            ISecureRandom::CHAR_LOWER . ISecureRandom::CHAR_UPPER . ISecureRandom::CHAR_DIGITS
        );
    }

    // ------------------------------------------------------------------
    // Lesen
    // ------------------------------------------------------------------

    /**
     * Freigabe zu einem Token. Erst exakt (zufaellige Tokens unterscheiden
     * Gross-/Kleinschreibung), dann als Wunschname in Kleinschreibung - wer
     * /s/Konzert tippt, landet trotzdem bei /s/konzert.
     */
    public function findByToken(string $token): ?array {
        if ($token === '' || strlen($token) > 64) {
            return null;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('token', $qb->createNamedParameter($token)));
        $share = $this->fetchOne($qb);
        if ($share !== null) {
            return $share;
        }

        $lower = strtolower($token);
        if ($lower !== $token && preg_match(self::SLUG_PATTERN, $lower)) {
            $qb = $this->db->getQueryBuilder();
            $qb->select('*')->from(self::TABLE)
                ->where($qb->expr()->eq('token', $qb->createNamedParameter($lower)));
            return $this->fetchOne($qb);
        }
        return null;
    }

    public function findById(int $id): ?array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        return $this->fetchOne($qb);
    }

    /** @return list<array> */
    public function listByCreator(string $uid): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('creator', $qb->createNamedParameter($uid)))
            ->orderBy('created', 'DESC');
        return $this->fetchAll($qb);
    }

    /** @return list<array> Alle Freigaben - nur fuer die Verwaltung */
    public function listAll(): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)->orderBy('created', 'DESC');
        return $this->fetchAll($qb);
    }

    /**
     * Gueltiger LINK zu einem Token: vorhanden, nicht abgelaufen, und der
     * Ordner existiert noch. Sonst null.
     *
     * Interne Freigaben werden hier bewusst nie gefunden - sie duerfen
     * ueber keinen oeffentlichen Weg erreichbar sein, auch nicht, wenn
     * jemand ihren (nie herausgegebenen) Token errate.
     */
    public function findActive(string $token): ?array {
        $share = $this->findByToken($token);
        if ($share === null || $share['kind'] !== Application::SHARE_KIND_LINK
            || $this->isExpired($share) || $this->rootFolder($share) === null) {
            return null;
        }
        return $share;
    }

    public function isExpired(array $share): bool {
        return $share['expires'] !== null && $share['expires'] < time();
    }

    /**
     * Der freigegebene Ordner, oder null wenn er nicht mehr existiert - oder
     * wenn die Freigabe weitergeteilt wurde und die Ursprungsfreigabe das
     * nicht (mehr) erlaubt (ab 0.26.0).
     */
    public function rootFolder(array $share, int $depth = 0): ?Folder {
        if (!$this->resharePermitted($share, $depth)) {
            return null;
        }
        try {
            $userFolder = $this->rootFolder->getUserFolder($share['owner']);
            $nodes = $userFolder->getById($share['fileId']);
        } catch (\Throwable $e) {
            return null;
        }
        $folders = array_values(array_filter($nodes, static fn ($node) => $node instanceof Folder));
        if (count($folders) < 2) {
            return $folders[0] ?? null;
        }
        /*
         * Derselbe Speicherort kann mehrfach eingebunden sein (externer
         * Speicher unter zwei Namen): Dann haben beide Ordner dieselbe
         * Datei-Nummer. Gemeint ist der, der geteilt wurde - vorher kam
         * irgendeiner, und Seite und App trugen den falschen Namen (1.19.1).
         */
        $wanted = '/' . trim($share['path'], '/');
        foreach ($folders as $folder) {
            if ($userFolder->getRelativePath($folder->getPath()) === $wanted) {
                return $folder;
            }
        }
        // Quellen der Verwaltung: Der Pfad gilt erst ab ihrem Ordner
        if ($wanted !== '/') {
            foreach ($folders as $folder) {
                if (str_ends_with($folder->getPath(), $wanted)) {
                    return $folder;
                }
            }
        }
        return $folders[0];
    }

    /**
     * Gilt eine weitergeteilte Freigabe noch? Die Ursprungsfreigabe muss
     * bestehen, gueltig sein, Weiterteilen erlauben, und wer weitergeteilt
     * hat, muss dort noch Empfaenger sein. Freigaben ohne Ursprung: immer.
     */
    private function resharePermitted(array $share, int $depth): bool {
        $parentId = (int)($share['settings']['viaShare'] ?? 0);
        if ($parentId <= 0) {
            return true;
        }
        if ($depth >= self::MAX_RESHARE_DEPTH) {
            return false;
        }
        $parent = $this->findById($parentId);
        if ($parent === null || $parent['kind'] !== Application::SHARE_KIND_INTERNAL
            || $this->isExpired($parent) || !$parent['settings']['allowReshare']) {
            return false;
        }
        if ($parent['creator'] !== $share['creator'] && !$this->isMember($parent, $share['creator'])) {
            return false;
        }
        return $this->rootFolder($parent, $depth + 1) !== null;
    }

    /**
     * Weiterteilen erlaubt? Eine interne Freigabe an diesen Nutzer mit
     * eingeschaltetem Schalter (ab 0.26.0). Sonst null.
     */
    public function findResharable(int $id, string $uid): ?array {
        $share = $this->findIncoming($id, $uid);
        return ($share !== null && $share['settings']['allowReshare']) ? $share : null;
    }

    // ------------------------------------------------------------------
    // Interne Freigaben: Empfaenger
    // ------------------------------------------------------------------

    /** @return list<array{type: string, id: string}> */
    public function getMembers(int $shareId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('member_type', 'member')->from(self::MEMBERS)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->orderBy('member_type')->addOrderBy('member');
        $result = $qb->executeQuery();
        $members = [];
        while (($row = $result->fetch()) !== false) {
            $members[] = ['type' => (string)$row['member_type'], 'id' => (string)$row['member']];
        }
        $result->closeCursor();
        return $members;
    }

    /**
     * Prueft und bereinigt eine Empfaengerliste aus der Oberflaeche. Nur
     * existierende Nutzer und Gruppen, keine Doppelten, nicht man selbst.
     *
     * @param mixed $input Liste aus {type, id}
     * @return list<array{type: string, id: string}>
     */
    public function normalizeMembers(mixed $input, string $creator, bool $allowAll = false): array {
        if (!is_array($input)) {
            return [];
        }
        $out = [];
        foreach ($input as $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $type = (string)($entry['type'] ?? '');
            $id = trim((string)($entry['id'] ?? ''));
            if ($type === self::MEMBER_ALL) {
                if ($allowAll) {
                    $out[self::MEMBER_ALL] = ['type' => self::MEMBER_ALL, 'id' => self::MEMBER_ALL_ID];
                }
                continue;
            }
            if ($id === '' || strlen($id) > 64) {
                continue;
            }
            if ($type === 'user') {
                if ($id === $creator || !$this->userManager->userExists($id)) {
                    continue;
                }
            } elseif ($type === 'group') {
                if (!$this->groupManager->groupExists($id)) {
                    continue;
                }
            } else {
                continue;
            }
            $out[$type . '|' . $id] = ['type' => $type, 'id' => $id];
        }
        return array_values($out);
    }

    /**
     * Darf der Text ueber den Aufnahmen dieser Freigabe mit X ausgeblendet
     * werden? Eigene Wahl der Freigabe, sonst Vorgabe der Verwaltung (ab 1.3.0).
     */
    public function noticeClosable(array $settings): bool {
        $own = (string)($settings['noticeClosable'] ?? '');
        if ($own === 'yes' || $own === 'no') {
            return $own === 'yes';
        }
        return $this->appConfig->getValueBool(Application::APP_ID, Application::SETTING_NOTICE_CLOSABLE, true);
    }

    /** Ist die Freigabe an alle angemeldeten Nutzer geteilt? (ab 1.3.0) */
    public function isForAll(int $shareId): bool {
        foreach ($this->getMembers($shareId) as $member) {
            if ($member['type'] === self::MEMBER_ALL) {
                return true;
            }
        }
        return false;
    }

    /** Ersetzt die Empfaenger einer Freigabe. */
    public function setMembers(int $shareId, array $members): void {
        $this->db->beginTransaction();
        try {
            $qb = $this->db->getQueryBuilder();
            $qb->delete(self::MEMBERS)
                ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
            $qb->executeStatement();

            foreach ($members as $member) {
                $qb = $this->db->getQueryBuilder();
                $qb->insert(self::MEMBERS)->values([
                    'share_id' => $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT),
                    'member_type' => $qb->createNamedParameter($member['type']),
                    'member' => $qb->createNamedParameter($member['id']),
                ]);
                $qb->executeStatement();
            }
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * Ist dieser Nutzer Empfaenger der Freigabe - direkt oder ueber eine
     * seiner Gruppen?
     */
    public function isMember(array $share, string $uid): bool {
        $user = $this->userManager->get($uid);
        if ($user === null) {
            return false;
        }
        foreach ($this->getMembers($share['id']) as $member) {
            if ($member['type'] === self::MEMBER_ALL) {
                return true;
            }
            if ($member['type'] === 'user' && $member['id'] === $uid) {
                return true;
            }
            if ($member['type'] === 'group' && $this->groupManager->isInGroup($uid, $member['id'])) {
                return true;
            }
        }
        return false;
    }

    /**
     * Interne Freigabe, die dieser Nutzer oeffnen darf: vorhanden, nicht
     * abgelaufen, Ordner existiert, und er ist Empfaenger (oder hat sie
     * selbst angelegt). Sonst null.
     */
    public function findIncoming(int $id, string $uid): ?array {
        $share = $this->findById($id);
        if ($share === null || $share['kind'] !== Application::SHARE_KIND_INTERNAL
            || $this->isExpired($share) || $this->rootFolder($share) === null) {
            return null;
        }
        if ($share['creator'] !== $uid && !$this->isMember($share, $uid)) {
            return null;
        }
        return $share;
    }

    /**
     * Alle gueltigen internen Freigaben, die mit diesem Nutzer geteilt sind
     * (ohne die eigenen).
     *
     * @return list<array>
     */
    public function listIncoming(string $uid): array {
        $user = $this->userManager->get($uid);
        if ($user === null) {
            return [];
        }
        $groups = $this->groupManager->getUserGroupIds($user);

        $qb = $this->db->getQueryBuilder();
        $conditions = [
            $qb->expr()->eq('m.member_type', $qb->createNamedParameter(self::MEMBER_ALL)),
            $qb->expr()->andX(
                $qb->expr()->eq('m.member_type', $qb->createNamedParameter('user')),
                $qb->expr()->eq('m.member', $qb->createNamedParameter($uid))
            ),
        ];
        if ($groups !== []) {
            $conditions[] = $qb->expr()->andX(
                $qb->expr()->eq('m.member_type', $qb->createNamedParameter('group')),
                $qb->expr()->in('m.member', $qb->createNamedParameter($groups, IQueryBuilder::PARAM_STR_ARRAY))
            );
        }
        $who = $qb->expr()->orX(...$conditions);

        $qb->selectDistinct('m.share_id')->from(self::MEMBERS, 'm')->where($who);
        $result = $qb->executeQuery();
        $ids = [];
        while (($row = $result->fetch()) !== false) {
            $ids[] = (int)$row['share_id'];
        }
        $result->closeCursor();

        $shares = [];
        foreach ($ids as $id) {
            $share = $this->findById($id);
            if ($share === null || $share['kind'] !== Application::SHARE_KIND_INTERNAL
                || $share['creator'] === $uid || $this->isExpired($share)
                || $this->rootFolder($share) === null) {
                continue;
            }
            $shares[] = $share;
        }
        usort($shares, static fn ($a, $b) => $b['created'] <=> $a['created']);
        return $shares;
    }

    // ------------------------------------------------------------------
    // Zugang (nur Links)
    // ------------------------------------------------------------------

    /**
     * Darf der Aufrufer diesen Link nutzen?
     *   - ohne Passwort: jeder mit dem Link
     *   - der Ersteller selbst, wenn angemeldet
     *   - sonst nach richtiger Passworteingabe in dieser Sitzung
     */
    public function hasAccess(array $share): bool {
        if ($share['accounts']) {
            return $this->hasAccountAccess($share);
        }
        if (!$share['hasPassword']) {
            return true;
        }
        $user = $this->userSession->getUser();
        if ($user !== null && $user->getUID() === $share['creator']) {
            return true;
        }
        if ($this->passwordSessionValid($share)) {
            return true;
        }
        // Gemerkter Zugang aus einer frueheren Sitzung (ab 0.23.0); beim
        // uebernommenen Administrator-Link (ab 1.2.0) auch dessen alte
        // Eintraege - gleicher Token, gleicher Passwort-Hash
        if ($this->remember->isRemembered('share', $share['token'], (string)$share['passwordHash'])
            || (($share['settings']['fromAdmin'] ?? false) === true
                && $this->remember->isRemembered('admin', $share['token'], (string)$share['passwordHash']))) {
            $this->setPasswordSession($share);
            return true;
        }
        return false;
    }

    /**
     * Passworteingabe dieser Sitzung (ab 1.16.1 mit Fingerabdruck des
     * Passwort-Hashes): Aendert der Ersteller das Passwort, muss es neu
     * eingegeben werden. Vorher blieb eine offene Sitzung angemeldet.
     */
    private function passwordSessionValid(array $share): bool {
        $map = $this->session->get(self::SESSION_KEY);
        $print = is_array($map) ? ($map['t:' . $share['token']] ?? '') : '';
        return is_string($print) && $print !== ''
            && hash_equals(hash('sha256', (string)$share['passwordHash']), $print);
    }

    private function setPasswordSession(array $share): void {
        $map = $this->session->get(self::SESSION_KEY);
        $map = is_array($map) ? $map : [];
        $map['t:' . $share['token']] = hash('sha256', (string)$share['passwordHash']);
        $this->session->set(self::SESSION_KEY, $map);
    }

    /**
     * Zugang mit persoenlichem Konto (ab 1.7.0): angemeldet in dieser
     * Sitzung, gemerkt im Cookie oder der Ersteller selbst. Ein geloeschtes
     * Konto bzw. ein geaendertes Passwort beendet den Zugang sofort.
     */
    private function hasAccountAccess(array $share): bool {
        $user = $this->userSession->getUser();
        if ($user !== null && $user->getUID() === $share['creator']) {
            return true;
        }
        $map = $this->session->get(self::ACCOUNT_KEY);
        $map = is_array($map) ? $map : [];
        $id = (int)($map[$share['token']] ?? 0);
        if ($id > 0) {
            $account = $this->accounts->find($share['id'], $id);
            $hash = $account['passwordHash'] ?? '';
            if ($account !== null && $hash !== ''
                && hash_equals((string)($map[$share['token'] . '#h'] ?? ''), hash('sha256', $hash))) {
                return true;
            }
            unset($map[$share['token']], $map[$share['token'] . '#h']);
            $this->session->set(self::ACCOUNT_KEY, $map);
        }
        foreach ($this->remember->rememberedTokens('acct') as $entry) {
            if (!preg_match('/^a(\d{1,18})$/', $entry, $m)) {
                continue;
            }
            $account = $this->accounts->find($share['id'], (int)$m[1]);
            if ($account === null || $account['passwordHash'] === '') {
                continue;
            }
            if ($this->remember->isRemembered('acct', $entry, $share['token'] . '|' . $account['passwordHash'])) {
                $this->setAccountSession($share, $account);
                return true;
            }
        }
        return false;
    }

    private function setAccountSession(array $share, array $account): void {
        $map = $this->session->get(self::ACCOUNT_KEY);
        $map = is_array($map) ? $map : [];
        $map[$share['token']] = $account['id'];
        // Fingerabdruck des Hashes: neues Passwort = Sitzung ungueltig
        $map[$share['token'] . '#h'] = hash('sha256', $account['passwordHash']);
        $this->session->set(self::ACCOUNT_KEY, $map);
    }

    /** Anmeldung mit Name/E-Mail und Passwort an einem Link mit Konten. */
    public function tryAccountLogin(array $share, string $login, string $password): bool {
        if (!$share['accounts']) {
            return false;
        }
        $account = $this->accounts->verify($share['id'], $login, $password);
        if ($account === null) {
            return false;
        }
        $this->setAccountSession($share, $account);
        $this->rememberedUntil = $this->remember->remember('acct', 'a' . $account['id'],
            $share['token'] . '|' . $account['passwordHash']);
        return true;
    }

    /** Nach dem Setzen des Passworts aus der Mail gleich angemeldet sein. */
    public function loginAccount(array $share, array $account): void {
        $this->setAccountSession($share, $account);
        $this->remember->remember('acct', 'a' . $account['id'], $share['token'] . '|' . $account['passwordHash']);
    }

    public function tryLogin(array $share, string $password): bool {
        if ($share['accounts']) {
            return false;
        }
        if (!$share['hasPassword']) {
            return true;
        }
        if (!$this->hasher->verify($password, (string)$share['passwordHash'])) {
            return false;
        }
        $this->setPasswordSession($share);
        $this->rememberedUntil = $this->remember->remember('share', $share['token'], (string)$share['passwordHash']);
        return true;
    }

    // ------------------------------------------------------------------
    // Android-App (ab 1.18.0, siehe AppKeys)
    // ------------------------------------------------------------------

    /**
     * Einmal-Code fuer die App. Leer, wenn der Aufrufer selbst keinen Zugang
     * hat, keiner noetig ist (Link ohne Passwort) oder - bei Links mit
     * Konten - der Ersteller zusieht, der kein eigenes Konto hat.
     */
    public function createAppCode(array $share): string {
        if ((!$share['accounts'] && !$share['hasPassword']) || !$this->hasAccess($share)) {
            return '';
        }
        $accountId = 0;
        if ($share['accounts']) {
            $map = $this->session->get(self::ACCOUNT_KEY);
            $accountId = (int)(is_array($map) ? ($map[$share['token']] ?? 0) : 0);
        }
        $hash = $this->appKeyHash($share, $accountId);
        return $hash === '' ? '' : $this->appKeys->createCode($share['id'], $accountId, $hash);
    }

    /** Code einloesen: meldet an und liefert den Geraeteschluessel, sonst null. */
    public function redeemAppCode(array $share, string $code): ?string {
        $key = $this->appKeys->takeCode($share['id'], $code);
        if ($key === null || !$this->loginAppKey($share, $key)) {
            return null;
        }
        return $this->appKeys->createDevice($share['id'], $key['accountId'],
            $this->appKeyHash($share, $key['accountId']));
    }

    /** Neuanmeldung der App mit ihrem Geraeteschluessel. */
    public function tryDeviceLogin(array $share, string $device): bool {
        $key = $this->appKeys->useDevice($share['id'], $device);
        return $key !== null && $this->loginAppKey($share, $key);
    }

    private function loginAppKey(array $share, array $key): bool {
        $hash = $this->appKeyHash($share, $key['accountId']);
        if ($hash === '' || !hash_equals(AppKeys::fingerprint($hash), $key['fingerprint'])) {
            return false;
        }
        if ($share['accounts']) {
            $this->setAccountSession($share, $this->accounts->find($share['id'], $key['accountId']));
        } else {
            $this->setPasswordSession($share);
        }
        return true;
    }

    /** Passwort-Hash, an dem ein Schluessel haengt; leer = gilt hier nicht. */
    private function appKeyHash(array $share, int $accountId): string {
        if (!$share['accounts']) {
            return $accountId === 0 ? (string)$share['passwordHash'] : '';
        }
        return $accountId > 0 ? (string)($this->accounts->find($share['id'], $accountId)['passwordHash'] ?? '') : '';
    }

    public function logout(array $share): void {
        $this->remember->forget('share', $share['token']);
        $map = $this->session->get(self::ACCOUNT_KEY);
        if (is_array($map) && isset($map[$share['token']])) {
            $this->remember->forget('acct', 'a' . (int)$map[$share['token']]);
            unset($map[$share['token']], $map[$share['token'] . '#h']);
            $this->session->set(self::ACCOUNT_KEY, $map);
        }
        $tokens = $this->session->get(self::SESSION_KEY);
        if (!is_array($tokens)) {
            return;
        }
        unset($tokens['t:' . $share['token']]);
        $this->session->set(self::SESSION_KEY, $tokens);
    }

    // ------------------------------------------------------------------
    // Schreiben
    // ------------------------------------------------------------------

    /**
     * Legt eine Freigabe an.
     *
     * @param string $kind   Application::SHARE_KIND_LINK oder _INTERNAL
     * @param string $owner  Ueber wessen Dateien der Ordner aufgeloest wird
     * @param array $settings siehe SETTING_DEFAULTS
     * @param string $password leer = ohne Passwort (nur Links)
     * @param int|null $expires Unix-Zeitstempel oder null
     * @param string $slug   Wunschname (bereits geprueft), leer = zufaellig
     */
    public function create(string $kind, string $creator, string $owner, Folder $folder, string $source,
        string $path, array $settings, string $password, ?int $expires, string $slug = ''): array {
        $token = $slug !== '' ? $slug : $this->randomToken();
        $isLink = $kind === Application::SHARE_KIND_LINK;

        $qb = $this->db->getQueryBuilder();
        $qb->insert(self::TABLE)->values([
            'token' => $qb->createNamedParameter($token),
            'kind' => $qb->createNamedParameter($isLink ? Application::SHARE_KIND_LINK : Application::SHARE_KIND_INTERNAL),
            'creator' => $qb->createNamedParameter($creator),
            'owner' => $qb->createNamedParameter($owner),
            'file_id' => $qb->createNamedParameter($folder->getId(), IQueryBuilder::PARAM_INT),
            'source' => $qb->createNamedParameter($source),
            'path' => $qb->createNamedParameter($path),
            'password_hash' => $qb->createNamedParameter(
                ($password === '' || !$isLink) ? null : $this->hasher->hash($password)
            ),
            'expires' => $qb->createNamedParameter($expires, $expires === null ? IQueryBuilder::PARAM_NULL : IQueryBuilder::PARAM_INT),
            'settings' => $qb->createNamedParameter(json_encode($this->normalizeSettings($settings))),
            'created' => $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT),
        ]);
        $qb->executeStatement();

        return $this->findById($qb->getLastInsertId()) ?? throw new \RuntimeException('Freigabe nicht gespeichert');
    }

    /**
     * Aendert eine Freigabe.
     *
     * @param string|null $password null = unveraendert, '' = entfernen
     * @param int|null|false $expires false = unveraendert
     * @param string|null $token neuer Token (geprueft), null = unveraendert
     */
    public function update(array $share, array $settings, ?string $password, int|null|false $expires,
        ?string $token = null): array {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('settings', $qb->createNamedParameter(json_encode($this->normalizeSettings($settings))))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($share['id'], IQueryBuilder::PARAM_INT)));

        if ($password !== null && $share['kind'] === Application::SHARE_KIND_LINK) {
            $qb->set('password_hash', $qb->createNamedParameter($password === '' ? null : $this->hasher->hash($password)));
        }
        if ($expires !== false) {
            $qb->set('expires', $qb->createNamedParameter($expires, $expires === null ? IQueryBuilder::PARAM_NULL : IQueryBuilder::PARAM_INT));
        }
        if ($token !== null && $token !== '' && $token !== $share['token']) {
            $qb->set('token', $qb->createNamedParameter($token));
        }
        $qb->executeStatement();

        return $this->findById($share['id']) ?? $share;
    }

    /**
     * Name, unter dem ein Link erscheint: oben auf der Seite und beim
     * Installieren als App (ab 1.19.1 gemeinsam - vorher stand beim
     * Installieren der Ordnername ohne Namensregeln).
     *
     * @param string $adminTitle Titel der Verwaltung, gilt nur fuer den
     *                           uebernommenen Administrator-Link ohne eigenen
     */
    public function pageTitle(array $share, string $adminTitle): string {
        $settings = $share['settings'];
        if ($settings['title'] !== '') {
            return $settings['title'];
        }
        if (($settings['fromAdmin'] ?? false) === true) {
            return $adminTitle;
        }
        $folder = $this->rootFolder($share);
        if ($folder === null || $folder->getName() === '') {
            return 'Aufnahmen';
        }
        return NameRules::showFolder($settings['nameRules'] ?? [], $folder);
    }

    /** Nur die Notiz aendern (ab 1.15.0) - geht auch bei abgelaufenen Freigaben. */
    public function setNote(array $share, string $note): array {
        return $this->update($share, ['note' => $note] + $share['settings'], null, false);
    }

    /**
     * Setzt den Passwort-Hash unveraendert (Uebernahme des frueheren
     * Administrator-Links, ab 1.2.0): Beide verwenden Nextclouds IHasher,
     * das bisherige Passwort gilt damit weiter.
     */
    public function setPasswordHash(int $id, ?string $hash): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('password_hash', $qb->createNamedParameter($hash === '' ? null : $hash))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    /** Neuer zufaelliger Token (Wunschname wieder entfernen). */
    public function newRandomToken(): string {
        do {
            $token = $this->randomToken();
        } while (!$this->isTokenAvailable($token));
        return $token;
    }

    public function delete(array $share): void {
        // Konten und Statistik gehoeren zur Freigabe (ab 1.7.0)
        $this->accounts->deleteForShare($share['id']);
        // Beide Statistik-Tabellen (ab 1.16.1), Schluessel der App (ab 1.18.0) - die nach Tag und Stunde blieb vorher stehen
        foreach ([StatsService::TABLE, StatsService::TIME_TABLE, AppKeys::TABLE] as $table) {
            $qb = $this->db->getQueryBuilder();
            $qb->delete($table)
                ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($share['id'], IQueryBuilder::PARAM_INT)));
            $qb->executeStatement();
        }

        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::MEMBERS)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($share['id'], IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();

        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($share['id'], IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    /**
     * Uebernimmt nur bekannte Schluessel mit passendem Typ. Farben muessen
     * gueltige Hex-Werte sein.
     */
    public function normalizeSettings(array $input): array {
        $out = self::SETTING_DEFAULTS;
        foreach (self::SETTING_DEFAULTS as $key => $default) {
            if (!array_key_exists($key, $input)) {
                continue;
            }
            $value = $input[$key];
            if ($key === 'style') {
                $out[$key] = is_array($value) ? StyleTokens::normalize($value) : null;
            } elseif ($key === 'nameRules') {
                $out[$key] = self::normalizeNameRules($value);
            } elseif ($key === 'statsCharts') {
                $out[$key] = is_array($value)
                    ? array_values(array_intersect(self::STATS_CHARTS, array_map('strval', $value)))
                    : self::STATS_CHARTS_DEFAULT;
            } elseif (is_int($default)) {
                $out[$key] = max(0, (int)$value);
            } elseif (is_bool($default)) {
                $out[$key] = (bool)$value;
            } else {
                $out[$key] = trim((string)$value);
            }
        }

        if ($out['design'] !== '' && !in_array($out['design'], Application::DESIGNS, true)) {
            $out['design'] = '';
        }
        // Benutzerdefiniert ohne Werte: mit der Vorgabe beginnen
        if ($out['design'] === Application::DESIGN_DEFINED && $out['style'] === null) {
            $out['style'] = StyleTokens::normalize([]);
        }
        foreach (['themeAccent', 'themeBar', 'themeBase'] as $color) {
            $out[$color] = self::normalizeColor($out[$color]);
        }
        if ($out['coverIcon'] !== AppIcon::COVER_CUSTOM && !in_array($out['coverIcon'], AppIcon::COVER_ICONS, true)) {
            $out['coverIcon'] = '';
        }
        if (!in_array($out['noticeClosable'], ['', 'yes', 'no'], true)) {
            $out['noticeClosable'] = '';
        }
        if (!in_array($out['statsMetric'], ['seconds', 'plays'], true)) {
            $out['statsMetric'] = 'seconds';
        }
        if ($out['access'] !== self::ACCESS_ACCOUNTS) {
            $out['access'] = '';
        }
        if ($out['repeatDefault'] !== '' && !in_array($out['repeatDefault'], Application::REPEAT_MODES, true)) {
            $out['repeatDefault'] = '';
        }
        $out['title'] = mb_substr($out['title'], 0, 200);
        $out['subtitle'] = mb_substr($out['subtitle'], 0, 500);
        $out['note'] = mb_substr($out['note'], 0, self::MAX_NOTE);
        // Formatierter Text (ab 0.37.0, Vikunja #49) - bereinigt statt nur gekuerzt
        $out['notice'] = RichText::forStorage((string)$out['notice']);

        return $out;
    }

    /**
     * Namensmuster bereinigen (ab 1.2.0): nur bekannte Felder, Laengen
     * begrenzt, leere Regeln weg. Gepruefte Syntax: im Browser.
     *
     * @return list<array{pattern: string, display: string, map: string, applies: string, spaces: bool}>
     */
    public static function normalizeNameRules(mixed $value): array {
        if (!is_array($value)) {
            return [];
        }
        $out = [];
        $rules = 0;
        $names = 0;
        $path = static fn (mixed $p): string => mb_substr(NameRules::cleanPath((string)$p), 0, 1000);
        foreach ($value as $rule) {
            if (!is_array($rule)) {
                continue;
            }
            // Eigener Name fuer genau einen Ordner bzw. eine Datei (ab 1.4.0)
            if (($rule['kind'] ?? '') === 'name') {
                $p = $path($rule['path'] ?? '');
                $name = mb_substr(trim((string)($rule['name'] ?? '')), 0, 300);
                if ($p === '' || $name === '' || $names >= self::MAX_NAME_OVERRIDES) {
                    continue;
                }
                $out[] = ['kind' => 'name', 'target' => ($rule['target'] ?? '') === 'file' ? 'file' : 'dir',
                    'path' => $p, 'name' => $name];
                $names++;
                continue;
            }
            $pattern = mb_substr(trim((string)($rule['pattern'] ?? '')), 0, 300);
            $display = mb_substr(trim((string)($rule['display'] ?? '')), 0, 300);
            if ($pattern === '' || $display === '' || $rules >= self::MAX_NAME_RULES) {
                continue;
            }
            $applies = (string)($rule['applies'] ?? 'both');
            $clean = [
                'pattern' => $pattern,
                'display' => $display,
                'map' => mb_substr(str_replace("\r\n", "\n", (string)($rule['map'] ?? '')), 0, 8000),
                'applies' => in_array($applies, ['files', 'folders'], true) ? $applies : 'both',
                'spaces' => ($rule['spaces'] ?? true) !== false,
            ];
            // Ab 1.4.0: Sprache, Bereich, Ebene, Ausnahmen, Baukasten - nur
            // wenn gesetzt, damit alte Regeln unveraendert bleiben (ohne lang = Deutsch)
            if (array_key_exists('lang', $rule)) {
                $lang = (string)$rule['lang'];
                $clean['lang'] = preg_match('/^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})?$/', $lang) ? $lang : '';
            }
            if (is_array($rule['where'] ?? null) && $path($rule['where']['path'] ?? '') !== '') {
                $clean['where'] = ['path' => $path($rule['where']['path']), 'sub' => ($rule['where']['sub'] ?? true) !== false];
            }
            $level = (int)($rule['level'] ?? 0);
            if ($level > 0) {
                $clean['level'] = min($level, 20);
            }
            // Ab 1.6.0: nur unterhalb von Ordnern, deren Name zum Muster passt
            if (is_array($rule['when'] ?? null) && trim((string)($rule['when']['pattern'] ?? '')) !== '') {
                $clean['when'] = [
                    'level' => max(1, min(20, (int)($rule['when']['level'] ?? 1))),
                    'pattern' => mb_substr(trim((string)$rule['when']['pattern']), 0, 300),
                ];
            }
            if (is_array($rule['except'] ?? null)) {
                $except = array_values(array_filter(array_map($path, $rule['except']), static fn ($p) => $p !== ''));
                if ($except !== []) {
                    $clean['except'] = array_slice(array_values(array_unique($except)), 0, 100);
                }
            }
            if (is_array($rule['builder'] ?? null)) {
                $json = json_encode($rule['builder'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if (is_string($json) && strlen($json) <= 20000) {
                    $builder = json_decode($json, true);
                    // Werte je Teil (ab 1.5.2): nur Text -> Text, leere weg. Ein
                    // leeres {} wurde sonst als [] gespeichert, und der Browser
                    // verlor spaeter dort eingetragene Werte.
                    if (array_key_exists('values', $builder)) {
                        $values = [];
                        foreach (is_array($builder['values']) ? $builder['values'] : [] as $id => $map) {
                            if (!is_array($map)) {
                                continue;
                            }
                            $pairs = [];
                            foreach ($map as $from => $to) {
                                if (trim((string)$from) !== '' && is_scalar($to)) {
                                    $pairs[(string)$from] = (string)$to;
                                }
                            }
                            if ($pairs !== []) {
                                $values[(string)$id] = $pairs;
                            }
                        }
                        if ($values === []) {
                            unset($builder['values']);
                        } else {
                            $builder['values'] = $values;
                        }
                    }
                    $clean['builder'] = $builder;
                }
            }
            $out[] = $clean;
            $rules++;
        }
        return $out;
    }

    /** Hex-Farbe in Kleinschreibung, oder '' wenn ungueltig/leer. */
    public static function normalizeColor(string $value): string {
        $value = trim($value);
        if ($value === '' || !preg_match('/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/', $value)) {
            return '';
        }
        return strtolower($value);
    }

    // ------------------------------------------------------------------

    private function fetchOne(IQueryBuilder $qb): ?array {
        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();
        return $row === false ? null : $this->hydrate($row);
    }

    /** @return list<array> */
    private function fetchAll(IQueryBuilder $qb): array {
        $result = $qb->executeQuery();
        $rows = [];
        while (($row = $result->fetch()) !== false) {
            $rows[] = $this->hydrate($row);
        }
        $result->closeCursor();
        return $rows;
    }

    private function hydrate(array $row): array {
        $settings = json_decode((string)($row['settings'] ?? ''), true);
        $hash = (string)($row['password_hash'] ?? '');
        $kind = (string)($row['kind'] ?? Application::SHARE_KIND_LINK);
        $settings = $this->normalizeSettings(is_array($settings) ? $settings : []);
        return [
            'id' => (int)$row['id'],
            'token' => (string)$row['token'],
            // Persoenliche Konten statt gemeinsamem Passwort (ab 1.7.0), nur bei Links
            'accounts' => $kind !== Application::SHARE_KIND_INTERNAL
                && $settings['access'] === self::ACCESS_ACCOUNTS,
            'kind' => $kind === Application::SHARE_KIND_INTERNAL
                ? Application::SHARE_KIND_INTERNAL
                : Application::SHARE_KIND_LINK,
            'creator' => (string)$row['creator'],
            'owner' => (string)$row['owner'],
            'fileId' => (int)$row['file_id'],
            'source' => (string)$row['source'],
            'path' => (string)($row['path'] ?? ''),
            'passwordHash' => $hash,
            'hasPassword' => $hash !== '',
            'expires' => $row['expires'] === null ? null : (int)$row['expires'],
            'settings' => $settings,
            'created' => (int)$row['created'],
        ];
    }
}
