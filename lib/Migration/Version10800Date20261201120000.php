<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Statistik nach Tag und Stunde (ab 1.8.0) fuer die Diagramme "Tageszeit",
 * "Wochentage" und "Wochen".
 *
 * Neue, eigene Tabelle; bestehende Daten werden nicht veraendert. Wieder
 * nur Summen ohne Personenbezug: je Freigabe, Tag (JJJJMMTT, Ortszeit des
 * Hoerers) und Stunde (0-23) eine Zeile, die hochgezaehlt wird - hoechstens
 * 24 Zeilen je Freigabe und Tag.
 */
class Version10800Date20261201120000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if ($schema->hasTable('audioarchive_stats_time')) {
            return null;
        }
        $table = $schema->createTable('audioarchive_stats_time');
        $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
        $table->addColumn('share_id', Types::BIGINT, ['notnull' => true, 'unsigned' => true]);
        $table->addColumn('day', Types::INTEGER, ['notnull' => true, 'unsigned' => true]);
        $table->addColumn('hour', Types::SMALLINT, ['notnull' => true, 'unsigned' => true]);
        $table->addColumn('seconds', Types::BIGINT, ['notnull' => true, 'default' => 0, 'unsigned' => true]);
        $table->addColumn('plays', Types::INTEGER, ['notnull' => true, 'default' => 0, 'unsigned' => true]);
        $table->setPrimaryKey(['id'], 'audioarchive_stime_pk');
        $table->addUniqueIndex(['share_id', 'day', 'hour'], 'audioarchive_stime_key');
        return $schema;
    }
}
