<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Migration;

use Closure;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Aufraeumen (ab 1.16.1): Beim Loeschen einer Freigabe blieben ihre Zeilen
 * der Statistik nach Tag und Stunde stehen. Entfernt nur Zeilen, zu denen
 * es keine Freigabe mehr gibt; die Tabellen selbst bleiben unveraendert.
 */
class Version11601Date20261229160000 extends SimpleMigrationStep {

    public function __construct(
        private IDBConnection $db,
    ) {
    }

    public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id')->from('audioarchive_shares');
        $result = $qb->executeQuery();
        $known = [];
        while (($row = $result->fetch()) !== false) {
            $known[(int)$row['id']] = true;
        }
        $result->closeCursor();

        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('share_id')->from('audioarchive_stats_time');
        $result = $qb->executeQuery();
        $orphans = [];
        while (($row = $result->fetch()) !== false) {
            if (!isset($known[(int)$row['share_id']])) {
                $orphans[] = (int)$row['share_id'];
            }
        }
        $result->closeCursor();

        foreach ($orphans as $id) {
            $qb = $this->db->getQueryBuilder();
            $qb->delete('audioarchive_stats_time')
                ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($id, \OCP\DB\QueryBuilder\IQueryBuilder::PARAM_INT)));
            $qb->executeStatement();
        }
    }
}
