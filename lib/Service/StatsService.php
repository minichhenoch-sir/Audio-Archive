<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCP\DB\Exception as DbException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * Statistik je Freigabe (ab 1.7.0): wie lange und wie oft gehoert wurde,
 * je Monat und Aufnahme.
 *
 * Grundsaetze:
 *  - Nur Summen. Es wird nie gespeichert, WER, auf welchem Geraet oder
 *    wann genau gehoert hat - auch nicht bei Links mit Konten.
 *  - Die App sammelt im Browser und schickt gebuendelt (alle paar Minuten,
 *    beim Anhalten, beim Verlassen und nach dem Wiederverbinden). Offline
 *    Gehoertes kommt so beim naechsten Online-Gehen nach, ohne dass der
 *    Hoerer etwas davon sieht.
 *  - Schonend fuer den Server: je Freigabe/Monat/Aufnahme eine Zeile, die
 *    hochgezaehlt wird; je Anfrage hoechstens MAX_ITEMS Eintraege.
 */
class StatsService {

    public const TABLE = 'audioarchive_stats';
    public const MAX_ITEMS = 200;
    /** Obergrenzen je Eintrag und Anfrage (Schutz vor Unsinn, nicht vor Absicht) */
    private const MAX_SECONDS = 86400;
    private const MAX_PLAYS = 100;
    private const MAX_PATH = 1000;
    /** Hoechstzahl Aufnahmen in der Antwort an den Ersteller */
    private const MAX_LIST = 1000;

    public function __construct(
        private IDBConnection $db,
    ) {
    }

    /**
     * Eintraege aus dem Browser uebernehmen.
     *
     * @param list<mixed> $items je {p: Pfad, m: JJJJMM, t: Sekunden, n: Wiedergaben}
     * @return int Zahl der uebernommenen Eintraege
     */
    public function record(int $shareId, array $items): int {
        $now = (int)date('Ym');
        // Gleiche Eintraege einer Anfrage zuerst zusammenfassen
        $sum = [];
        foreach (array_slice($items, 0, self::MAX_ITEMS) as $item) {
            if (!is_array($item)) {
                continue;
            }
            $path = self::normalizePath($item['p'] ?? null);
            $month = is_numeric($item['m'] ?? null) ? (int)$item['m'] : 0;
            $seconds = is_numeric($item['t'] ?? null) ? (int)$item['t'] : 0;
            $plays = is_numeric($item['n'] ?? null) ? (int)$item['n'] : 0;
            $mon = $month % 100;
            if ($path === null || $month < 202001 || $month > $now || $mon < 1 || $mon > 12) {
                continue;
            }
            $seconds = max(0, min(self::MAX_SECONDS, $seconds));
            $plays = max(0, min(self::MAX_PLAYS, $plays));
            if ($seconds === 0 && $plays === 0) {
                continue;
            }
            $key = $month . '|' . $path;
            $sum[$key] ??= ['path' => $path, 'month' => $month, 'seconds' => 0, 'plays' => 0];
            $sum[$key]['seconds'] += $seconds;
            $sum[$key]['plays'] += $plays;
        }

        foreach ($sum as $entry) {
            $this->add($shareId, $entry['month'], $entry['path'], $entry['seconds'], $entry['plays']);
        }
        return count($sum);
    }

    /** Pfad innerhalb der Freigabe pruefen; null = ungueltig. */
    public static function normalizePath(mixed $value): ?string {
        if (!is_string($value)) {
            return null;
        }
        $path = trim(str_replace('\\', '/', $value), '/');
        if ($path === '' || mb_strlen($path) > self::MAX_PATH || str_contains($path, "\0")) {
            return null;
        }
        foreach (explode('/', $path) as $part) {
            if ($part === '' || $part === '.' || $part === '..') {
                return null;
            }
        }
        return $path;
    }

    private function add(int $shareId, int $month, string $path, int $seconds, int $plays): void {
        $hash = sha1($path);
        if ($this->increment($shareId, $month, $hash, $seconds, $plays) > 0) {
            return;
        }
        try {
            $qb = $this->db->getQueryBuilder();
            $qb->insert(self::TABLE)->values([
                'share_id' => $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT),
                'month' => $qb->createNamedParameter($month, IQueryBuilder::PARAM_INT),
                'path_hash' => $qb->createNamedParameter($hash),
                'path' => $qb->createNamedParameter($path),
                'seconds' => $qb->createNamedParameter($seconds, IQueryBuilder::PARAM_INT),
                'plays' => $qb->createNamedParameter($plays, IQueryBuilder::PARAM_INT),
            ]);
            $qb->executeStatement();
        } catch (DbException $e) {
            // Gleichzeitig von einem anderen Geraet angelegt: dann hochzaehlen
            if ($e->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
                throw $e;
            }
            $this->increment($shareId, $month, $hash, $seconds, $plays);
        }
    }

    private function increment(int $shareId, int $month, string $hash, int $seconds, int $plays): int {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TABLE)
            ->set('seconds', $qb->func()->add('seconds', $qb->createNamedParameter($seconds, IQueryBuilder::PARAM_INT)))
            ->set('plays', $qb->func()->add('plays', $qb->createNamedParameter($plays, IQueryBuilder::PARAM_INT)))
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('month', $qb->createNamedParameter($month, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('path_hash', $qb->createNamedParameter($hash)));
        return $qb->executeStatement();
    }

    /**
     * Auswertung fuer den Ersteller.
     *
     * @param int $month 0 = alle Monate, sonst JJJJMM
     * @return array{months: list<array{month: int, seconds: int, plays: int}>,
     *               items: list<array{path: string, seconds: int, plays: int}>,
     *               seconds: int, plays: int, more: bool}
     */
    public function summary(int $shareId, int $month = 0): array {
        // Je Monat
        $qb = $this->db->getQueryBuilder();
        $qb->select('month')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->groupBy('month')
            ->orderBy('month', 'DESC');
        $months = [];
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $months[] = ['month' => (int)$row['month'], 'seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
        }
        $result->closeCursor();

        // Je Aufnahme (im gewaehlten Monat oder insgesamt)
        $qb = $this->db->getQueryBuilder();
        $qb->select('path_hash')
            ->selectAlias($qb->func()->max('path'), 'path')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->groupBy('path_hash');
        if ($month > 0) {
            $qb->andWhere($qb->expr()->eq('month', $qb->createNamedParameter($month, IQueryBuilder::PARAM_INT)));
        }
        $items = [];
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $items[] = ['path' => (string)$row['path'], 'seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
        }
        $result->closeCursor();
        usort($items, static fn ($a, $b) => [$b['seconds'], $b['plays']] <=> [$a['seconds'], $a['plays']]);

        $chosen = $month > 0
            ? array_values(array_filter($months, static fn ($m) => $m['month'] === $month))
            : $months;
        return [
            'months' => $months,
            'items' => array_slice($items, 0, self::MAX_LIST),
            'seconds' => array_sum(array_column($chosen, 'seconds')),
            'plays' => array_sum(array_column($chosen, 'plays')),
            'more' => count($items) > self::MAX_LIST,
        ];
    }

    /** Statistik zuruecksetzen bzw. beim Loeschen der Freigabe entfernen. */
    public function deleteForShare(int $shareId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }
}
