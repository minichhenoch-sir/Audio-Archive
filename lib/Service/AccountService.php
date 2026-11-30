<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\Security\IHasher;
use OCP\Security\ISecureRandom;

/**
 * Persoenliche Zugaenge zu einem Link (ab 1.7.0).
 *
 * Statt eines gemeinsamen Passworts kann der Ersteller eines Links eine
 * Liste von Personen hinterlegen (eintippen oder als CSV/Tabelle laden):
 * Name, E-Mail (optional) und Passwort (optional). Wer eine E-Mail hat,
 * bekommt auf Wunsch eine Einladung und legt sein Passwort selbst fest;
 * "Passwort vergessen" laeuft ebenso per Mail. Der Ersteller kann jedes
 * Passwort auch selbst setzen.
 *
 * Es sind KEINE Nextcloud-Konten: Sie gelten nur fuer diesen einen Link
 * und werden mit ihm geloescht. Passwoerter liegen nur als Hash vor
 * (Nextclouds IHasher), der Schluessel aus der Einladungsmail ebenfalls.
 *
 * Die Statistik bleibt auch hier ohne Personenbezug (StatsService).
 */
class AccountService {

    public const TABLE = 'audioarchive_accounts';
    /** Hoechstzahl Konten je Link */
    public const MAX_ACCOUNTS = 2000;
    public const MIN_PASSWORD = 8;
    /** Gueltigkeit der Links aus den Mails */
    public const INVITE_TTL = 14 * 86400;
    public const RESET_TTL = 86400;

    public function __construct(
        private IDBConnection $db,
        private IHasher $hasher,
        private ISecureRandom $random,
    ) {
    }

    // ------------------------------------------------------------------
    // Lesen
    // ------------------------------------------------------------------

    /** @return list<array> */
    public function list(int $shareId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->orderBy('login', 'ASC');
        return $this->fetchAll($qb);
    }

    public function count(int $shareId): int {
        $qb = $this->db->getQueryBuilder();
        $qb->select($qb->func()->count('id', 'n'))->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        $result = $qb->executeQuery();
        $n = (int)$result->fetchOne();
        $result->closeCursor();
        return $n;
    }

    public function find(int $shareId, int $id): ?array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        $rows = $this->fetchAll($qb);
        return $rows[0] ?? null;
    }

    /** Konto zu Name oder E-Mail (Gross-/Kleinschreibung egal). */
    public function findByLogin(int $shareId, string $login): ?array {
        $login = self::loginKey($login);
        if ($login === '') {
            return null;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->eq('login', $qb->createNamedParameter($login)),
                $qb->expr()->eq('email', $qb->createNamedParameter($login))
            ))
            ->setMaxResults(2);
        $rows = $this->fetchAll($qb);
        // Ein Name, der zugleich die E-Mail eines anderen ist: der Name gewinnt
        foreach ($rows as $row) {
            if ($row['login'] === $login) {
                return $row;
            }
        }
        return $rows[0] ?? null;
    }

    /** Name und Passwort pruefen. */
    public function verify(int $shareId, string $login, string $password): ?array {
        $account = $this->findByLogin($shareId, $login);
        if ($account === null || $account['passwordHash'] === '' || $password === '') {
            return null;
        }
        $newHash = null;
        if (!$this->hasher->verify($password, $account['passwordHash'], $newHash)) {
            return null;
        }
        if (is_string($newHash) && $newHash !== '') {
            $this->setHash($account['id'], $newHash);
            $account['passwordHash'] = $newHash;
        }
        return $account;
    }

    // ------------------------------------------------------------------
    // Pruefen und Schreiben
    // ------------------------------------------------------------------

    public static function normalizeName(mixed $value): string {
        $name = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string)$value) ?? '';
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
        return mb_substr($name, 0, 190);
    }

    public static function loginKey(string $value): string {
        return mb_strtolower(self::normalizeName($value));
    }

    /** '' = leer, null = ungueltig */
    public static function normalizeEmail(mixed $value): ?string {
        $email = mb_strtolower(trim((string)$value));
        if ($email === '') {
            return '';
        }
        return (strlen($email) <= 254 && filter_var($email, FILTER_VALIDATE_EMAIL) !== false) ? $email : null;
    }

    public static function passwordError(string $password): string {
        if (mb_strlen($password) < self::MIN_PASSWORD) {
            return 'Das Passwort muss mindestens ' . self::MIN_PASSWORD . ' Zeichen lang sein.';
        }
        if (strlen($password) > 200) {
            return 'Das Passwort ist zu lang.';
        }
        return '';
    }

    /**
     * Mehrere Personen auf einmal anlegen oder aktualisieren (Liste, CSV,
     * aus einer Tabelle eingefuegt). Gleicher Name = dieselbe Person:
     * E-Mail und Passwort werden dann nur ueberschrieben, wenn sie in der
     * Zeile stehen.
     *
     * @param list<mixed> $rows je {name, email, password}
     * @return array{created: list<int>, updated: list<int>, errors: list<string>}
     */
    public function import(int $shareId, array $rows): array {
        $out = ['created' => [], 'updated' => [], 'errors' => []];
        $existing = [];
        $emails = [];
        foreach ($this->list($shareId) as $account) {
            $existing[$account['login']] = $account;
            if ($account['email'] !== '') {
                $emails[$account['email']] = $account['login'];
            }
        }

        foreach (array_values($rows) as $i => $row) {
            $line = 'Zeile ' . ($i + 1);
            if (!is_array($row)) {
                continue;
            }
            $name = self::normalizeName($row['name'] ?? '');
            $email = self::normalizeEmail($row['email'] ?? '');
            $password = (string)($row['password'] ?? '');
            if ($name === '' && trim((string)($row['email'] ?? '')) === '' && $password === '') {
                continue; // leere Zeile
            }
            if ($name === '') {
                $out['errors'][] = $line . ': Name fehlt.';
                continue;
            }
            if ($email === null) {
                $out['errors'][] = $line . ' (' . $name . '): E-Mail-Adresse ungültig.';
                continue;
            }
            if ($password !== '' && ($error = self::passwordError($password)) !== '') {
                $out['errors'][] = $line . ' (' . $name . '): ' . $error;
                continue;
            }
            $login = self::loginKey($name);
            if ($email !== '' && isset($emails[$email]) && $emails[$email] !== $login) {
                $out['errors'][] = $line . ' (' . $name . '): Die E-Mail-Adresse gehört schon zu einer anderen Person.';
                continue;
            }
            // Ein Name darf nicht die E-Mail eines anderen sein (Anmeldung waere mehrdeutig)
            if (isset($emails[$login]) && $emails[$login] !== $login) {
                $out['errors'][] = $line . ' (' . $name . '): Der Name ist die E-Mail-Adresse einer anderen Person.';
                continue;
            }

            if (isset($existing[$login])) {
                $account = $existing[$login];
                $this->write($account['id'], $name, $email !== '' ? $email : null, $password !== '' ? $password : null);
                if ($email !== '') {
                    if ($account['email'] !== '' && $account['email'] !== $email) {
                        unset($emails[$account['email']]);
                    }
                    $emails[$email] = $login;
                }
                $out['updated'][] = $account['id'];
                continue;
            }

            if (count($existing) >= self::MAX_ACCOUNTS) {
                $out['errors'][] = 'Höchstens ' . self::MAX_ACCOUNTS . ' Personen je Link – der Rest wurde nicht übernommen.';
                break;
            }
            $qb = $this->db->getQueryBuilder();
            $qb->insert(self::TABLE)->values([
                'share_id' => $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT),
                'name' => $qb->createNamedParameter($name),
                'login' => $qb->createNamedParameter($login),
                'email' => $qb->createNamedParameter($email === '' ? null : $email),
                'password_hash' => $qb->createNamedParameter($password === '' ? null : $this->hasher->hash($password)),
                'mail_sent' => $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT),
                'created' => $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT),
            ]);
            $qb->executeStatement();
            $id = $qb->getLastInsertId();
            $existing[$login] = ['id' => $id, 'login' => $login, 'email' => $email];
            if ($email !== '') {
                $emails[$email] = $login;
            }
            $out['created'][] = $id;
        }
        return $out;
    }

    /**
     * Eine Person aendern. $email/$password null = unveraendert,
     * $email '' = entfernen.
     *
     * @return string Fehlermeldung oder ''
     */
    public function update(array $account, string $name, ?string $email, ?string $password): string {
        $name = self::normalizeName($name);
        if ($name === '') {
            return 'Name fehlt.';
        }
        $login = self::loginKey($name);
        if ($email !== null) {
            $email = self::normalizeEmail($email);
            if ($email === null) {
                return 'E-Mail-Adresse ungültig.';
            }
        }
        if ($password !== null && ($error = self::passwordError($password)) !== '') {
            return $error;
        }
        foreach ($this->list($account['shareId']) as $other) {
            if ($other['id'] === $account['id']) {
                continue;
            }
            if ($other['login'] === $login) {
                return 'Diesen Namen gibt es schon.';
            }
            if ($email !== null && $email !== '' && $other['email'] === $email) {
                return 'Die E-Mail-Adresse gehört schon zu einer anderen Person.';
            }
            if ($other['email'] === $login) {
                return 'Der Name ist die E-Mail-Adresse einer anderen Person.';
            }
        }
        $this->write($account['id'], $name, $email, $password);
        return '';
    }

    private function write(int $id, string $name, ?string $email, ?string $password): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('name', $qb->createNamedParameter($name))
            ->set('login', $qb->createNamedParameter(self::loginKey($name)))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        if ($email !== null) {
            $qb->set('email', $qb->createNamedParameter($email === '' ? null : $email));
        }
        if ($password !== null) {
            // Neues Passwort: offene Einladung/Ruecksetzung verfaellt
            $qb->set('password_hash', $qb->createNamedParameter($this->hasher->hash($password)))
                ->set('token_hash', $qb->createNamedParameter(null))
                ->set('token_expires', $qb->createNamedParameter(null));
        }
        $qb->executeStatement();
    }

    private function setHash(int $id, string $hash): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('password_hash', $qb->createNamedParameter($hash))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    public function delete(array $account): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($account['id'], IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    public function deleteForShare(int $shareId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    // ------------------------------------------------------------------
    // Einladung und Ruecksetzen
    // ------------------------------------------------------------------

    /** Neuer Schluessel fuer die Mail; gespeichert wird nur sein Hash. */
    public function issueToken(array $account, int $ttl): string {
        $token = $this->random->generate(40, ISecureRandom::CHAR_ALPHANUMERIC);
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('token_hash', $qb->createNamedParameter(hash('sha256', $token)))
            ->set('token_expires', $qb->createNamedParameter(time() + $ttl, IQueryBuilder::PARAM_INT))
            ->set('mail_sent', $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($account['id'], IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
        return $token;
    }

    /** Gehoert der Schluessel zu diesem Konto und gilt er noch? */
    public function tokenValid(array $account, string $token): bool {
        return $token !== '' && $account['tokenHash'] !== ''
            && $account['tokenExpires'] >= time()
            && hash_equals($account['tokenHash'], hash('sha256', $token));
    }

    /** Passwort ueber den Schluessel aus der Mail setzen. */
    public function setPasswordWithToken(array $account, string $token, string $password): string {
        if (!$this->tokenValid($account, $token)) {
            return 'Der Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern.';
        }
        $error = self::passwordError($password);
        if ($error !== '') {
            return $error;
        }
        $this->write($account['id'], $account['name'], null, $password);
        return '';
    }

    // ------------------------------------------------------------------

    /** @return list<array> */
    private function fetchAll(IQueryBuilder $qb): array {
        $result = $qb->executeQuery();
        $rows = [];
        while (($row = $result->fetch()) !== false) {
            $rows[] = [
                'id' => (int)$row['id'],
                'shareId' => (int)$row['share_id'],
                'name' => (string)$row['name'],
                'login' => (string)$row['login'],
                'email' => (string)($row['email'] ?? ''),
                'passwordHash' => (string)($row['password_hash'] ?? ''),
                'tokenHash' => (string)($row['token_hash'] ?? ''),
                'tokenExpires' => (int)($row['token_expires'] ?? 0),
                'mailSent' => (int)($row['mail_sent'] ?? 0),
                'created' => (int)($row['created'] ?? 0),
            ];
        }
        $result->closeCursor();
        return $rows;
    }

    /** Darstellung fuer den Ersteller - ohne Hashes. */
    public static function present(array $account): array {
        return [
            'id' => $account['id'],
            'name' => $account['name'],
            'email' => $account['email'],
            'hasPassword' => $account['passwordHash'] !== '',
            'invitePending' => $account['tokenHash'] !== '' && $account['tokenExpires'] >= time(),
            'mailSent' => $account['mailSent'],
        ];
    }
}
