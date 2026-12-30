<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Anmeldung der Android-App ohne Passworteingabe (ab 1.18.0).
 *
 * Eine neue, eigene Tabelle; bestehende Daten bleiben unveraendert. Sie
 * enthaelt Einmal-Codes (stecken in der geladenen APK) und Geraeteschluessel
 * (bekommt die App beim Einloesen) - beides nur als Hash.
 */
class Version11800Date20261230160000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if ($schema->hasTable('audioarchive_app_keys')) {
            return null;
        }
        $table = $schema->createTable('audioarchive_app_keys');
        $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true, 'unsigned' => true]);
        // 'code' (einmalig) oder 'device'
        $table->addColumn('kind', Types::STRING, ['notnull' => true, 'length' => 8]);
        $table->addColumn('key_hash', Types::STRING, ['notnull' => true, 'length' => 64]);
        $table->addColumn('share_id', Types::BIGINT, ['notnull' => true, 'unsigned' => true]);
        // Persoenliches Konto eines Links, 0 = gemeinsames Passwort
        $table->addColumn('account_id', Types::BIGINT, ['notnull' => true, 'default' => 0, 'unsigned' => true]);
        // Fingerabdruck des Passwort-Hashes: neues Passwort = Schluessel ungueltig
        $table->addColumn('fingerprint', Types::STRING, ['notnull' => true, 'length' => 64]);
        $table->addColumn('expires', Types::BIGINT, ['notnull' => true]);
        $table->setPrimaryKey(['id'], 'audioarchive_akeys_pk');
        $table->addUniqueIndex(['key_hash'], 'audioarchive_akeys_hash');
        $table->addIndex(['share_id'], 'audioarchive_akeys_share');
        $table->addIndex(['expires'], 'audioarchive_akeys_exp');
        return $schema;
    }
}
