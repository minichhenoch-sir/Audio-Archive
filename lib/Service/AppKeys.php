<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\Security\ISecureRandom;

/**
 * Schluessel der Android-App fuer Links mit Passwort (ab 1.18.0).
 *
 *  - Einmal-Code: steckt in der APK, die jemand MIT Zugang zum Link laedt.
 *    Gilt 24 Stunden und fuer genau eine Anmeldung. Wer die Datei spaeter
 *    weitergibt, gibt damit keinen Zugang weiter.
 *  - Geraeteschluessel: bekommt die App beim Einloesen und meldet sich damit
 *    neu an, wenn die Sitzung ablaeuft (sie kennt das Passwort ja nicht).
 *    Verfaellt, wenn er ein Jahr lang nicht benutzt wurde.
 *
 * Beide gelten nur, solange sich das Passwort nicht aendert, und stehen nur
 * als Hash in der Datenbank.
 */
class AppKeys {

    public const TABLE = 'audioarchive_app_keys';
    private const CODE_SECONDS = 24 * 3600;
    private const DEVICE_SECONDS = 365 * 24 * 3600;

    public function __construct(
        private IDBConnection $db,
        private ISecureRandom $random,
    ) {
    }

    public function createCode(int $shareId, int $accountId, string $passwordHash): string {
        $this->prune();
        return $this->create('code', $shareId, $accountId, $passwordHash, self::CODE_SECONDS);
    }

    public function createDevice(int $shareId, int $accountId, string $passwordHash): string {
        return $this->create('device', $shareId, $accountId, $passwordHash, self::DEVICE_SECONDS);
    }

    /**
     * Code einloesen. Geloescht wird VOR der Pruefung und nur eine Anfrage
     * bekommt die Zeile - zwei gleichzeitige koennen ihn nicht beide nutzen.
     *
     * @return array{accountId: int, fingerprint: string}|null
     */
    public function takeCode(int $shareId, string $code): ?array {
        $row = $this->find('code', $shareId, $code);
        if ($row === null) {
            return null;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($row['id'], IQueryBuilder::PARAM_INT)));
        return $qb->executeStatement() === 1 ? $row : null;
    }

    /** @return array{accountId: int, fingerprint: string}|null */
    public function useDevice(int $shareId, string $key): ?array {
        $row = $this->find('device', $shareId, $key);
        if ($row === null) {
            return null;
        }
        // Ablauf verschieben, hoechstens einmal am Tag
        $until = time() + self::DEVICE_SECONDS;
        if ($until - $row['expires'] > 86400) {
            $qb = $this->db->getQueryBuilder();
            $qb->update(self::TABLE)
                ->set('expires', $qb->createNamedParameter($until, IQueryBuilder::PARAM_INT))
                ->where($qb->expr()->eq('id', $qb->createNamedParameter($row['id'], IQueryBuilder::PARAM_INT)));
            $qb->executeStatement();
        }
        return $row;
    }

    public static function fingerprint(string $passwordHash): string {
        return hash('sha256', 'app|' . $passwordHash);
    }

    private function create(string $kind, int $shareId, int $accountId, string $passwordHash, int $seconds): string {
        $key = $this->random->generate(48, ISecureRandom::CHAR_ALPHANUMERIC);
        $qb = $this->db->getQueryBuilder();
        $qb->insert(self::TABLE)->values([
            'kind' => $qb->createNamedParameter($kind),
            'key_hash' => $qb->createNamedParameter(hash('sha256', $key)),
            'share_id' => $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT),
            'account_id' => $qb->createNamedParameter($accountId, IQueryBuilder::PARAM_INT),
            'fingerprint' => $qb->createNamedParameter(self::fingerprint($passwordHash)),
            'expires' => $qb->createNamedParameter(time() + $seconds, IQueryBuilder::PARAM_INT),
        ]);
        $qb->executeStatement();
        return $key;
    }

    /** @return array{id: int, accountId: int, fingerprint: string, expires: int}|null */
    private function find(string $kind, int $shareId, string $key): ?array {
        if (!preg_match('/^[A-Za-z0-9]{48}$/', $key)) {
            return null;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'account_id', 'fingerprint', 'expires')->from(self::TABLE)
            ->where($qb->expr()->eq('key_hash', $qb->createNamedParameter(hash('sha256', $key))))
            ->andWhere($qb->expr()->eq('kind', $qb->createNamedParameter($kind)))
            ->andWhere($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->gt('expires', $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT)));
        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();
        return $row === false ? null : [
            'id' => (int)$row['id'],
            'accountId' => (int)$row['account_id'],
            'fingerprint' => (string)$row['fingerprint'],
            'expires' => (int)$row['expires'],
        ];
    }

    private function prune(): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->lt('expires', $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }
}
