<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Statistik und Konten je Freigabe (ab 1.7.0).
 *
 * Zwei neue, eigene Tabellen; bestehende Daten werden nicht veraendert.
 *
 * - audioarchive_stats: Hoerzeit und Wiedergaben je Freigabe, Monat und
 *   Aufnahme. Bewusst OHNE jeden Bezug zu Personen, Geraeten oder
 *   Uhrzeiten - nur Summen. Je Freigabe/Monat/Aufnahme genau eine Zeile,
 *   die hochgezaehlt wird; die Tabelle waechst also nicht mit jedem
 *   Abspielen, sondern hoechstens um eine Zeile je Aufnahme und Monat.
 *
 * - audioarchive_accounts: persoenliche Zugaenge (Name, E-Mail optional,
 *   Passwort-Hash) fuer Links mit der Zugangsart "Konten". Keine
 *   Nextcloud-Konten - sie gelten nur fuer den einen Link.
 *
 * Kurze eigene Namen fuer Primaerschluessel und Indizes (Grenze bis
 * Nextcloud 32, siehe Version1300).
 */
class Version10700Date20261130120000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        $changed = false;

        if (!$schema->hasTable('audioarchive_stats')) {
            $table = $schema->createTable('audioarchive_stats');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
            $table->addColumn('share_id', Types::BIGINT, ['notnull' => true, 'unsigned' => true]);
            // Monat als Zahl JJJJMM
            $table->addColumn('month', Types::INTEGER, ['notnull' => true, 'unsigned' => true]);
            // Pfad der Aufnahme innerhalb der Freigabe; der Hash dient dem
            // Index (Pfade koennen laenger sein, als ein Index erlaubt)
            $table->addColumn('path_hash', Types::STRING, ['notnull' => true, 'length' => 40]);
            $table->addColumn('path', Types::STRING, ['notnull' => false, 'length' => 4000]);
            $table->addColumn('seconds', Types::BIGINT, ['notnull' => true, 'default' => 0, 'unsigned' => true]);
            $table->addColumn('plays', Types::INTEGER, ['notnull' => true, 'default' => 0, 'unsigned' => true]);
            $table->setPrimaryKey(['id'], 'audioarchive_stats_pk');
            $table->addUniqueIndex(['share_id', 'month', 'path_hash'], 'audioarchive_stats_key');
            $changed = true;
        }

        if (!$schema->hasTable('audioarchive_accounts')) {
            $table = $schema->createTable('audioarchive_accounts');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
            $table->addColumn('share_id', Types::BIGINT, ['notnull' => true, 'unsigned' => true]);
            // Anzeigename und dessen Kleinschreibung zum Anmelden
            $table->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 190]);
            $table->addColumn('login', Types::STRING, ['notnull' => true, 'length' => 190]);
            // Kleingeschrieben; leer = keine E-Mail (Ruecksetzen nur durch den Ersteller)
            $table->addColumn('email', Types::STRING, ['notnull' => false, 'length' => 254]);
            $table->addColumn('password_hash', Types::STRING, ['notnull' => false, 'length' => 255]);
            // Einladung/Ruecksetzen: nur der Hash des Schluessels aus der Mail
            $table->addColumn('token_hash', Types::STRING, ['notnull' => false, 'length' => 64]);
            $table->addColumn('token_expires', Types::BIGINT, ['notnull' => false]);
            // Zeitpunkt der letzten Mail (gegen Mail-Fluten)
            $table->addColumn('mail_sent', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $table->addColumn('created', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $table->setPrimaryKey(['id'], 'audioarchive_accounts_pk');
            $table->addIndex(['share_id', 'login'], 'audioarchive_accounts_login');
            $changed = true;
        }

        return $changed ? $schema : null;
    }
}
