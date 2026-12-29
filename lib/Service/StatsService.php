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
    /** Je Tag und Stunde (ab 1.8.0) */
    public const TIME_TABLE = 'audioarchive_stats_time';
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
    public function record(int $shareId, array $items, array $times = []): int {
        return $this->recordItems($shareId, $items) + $this->recordTimes($shareId, $times);
    }

    /**
     * Tag und Stunde (ab 1.8.0), Ortszeit des Hoerers.
     *
     * @param list<mixed> $times je {d: JJJJMMTT, h: 0-23, t: Sekunden, n: Wiedergaben}
     */
    private function recordTimes(int $shareId, array $times): int {
        $max = (int)(new \DateTimeImmutable('tomorrow'))->format('Ymd');
        $sum = [];
        foreach (array_slice($times, 0, self::MAX_ITEMS) as $item) {
            if (!is_array($item)) {
                continue;
            }
            $day = is_numeric($item['d'] ?? null) ? (int)$item['d'] : 0;
            $hour = is_numeric($item['h'] ?? null) ? (int)$item['h'] : -1;
            $seconds = is_numeric($item['t'] ?? null) ? max(0, min(3600, (int)$item['t'])) : 0;
            $plays = is_numeric($item['n'] ?? null) ? max(0, min(self::MAX_PLAYS, (int)$item['n'])) : 0;
            $date = $day >= 20200101 && $day <= $max ? \DateTimeImmutable::createFromFormat('!Ymd', (string)$day) : false;
            if ($date === false || $date->format('Ymd') !== (string)$day || $hour < 0 || $hour > 23
                || ($seconds === 0 && $plays === 0)) {
                continue;
            }
            $key = $day . '|' . $hour;
            $sum[$key] ??= ['day' => $day, 'hour' => $hour, 'seconds' => 0, 'plays' => 0];
            $sum[$key]['seconds'] = min(3600, $sum[$key]['seconds'] + $seconds);
            $sum[$key]['plays'] += $plays;
        }
        foreach ($sum as $e) {
            if ($this->incrementTime($shareId, $e) > 0) {
                continue;
            }
            try {
                $qb = $this->db->getQueryBuilder();
                $qb->insert(self::TIME_TABLE)->values([
                    'share_id' => $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT),
                    'day' => $qb->createNamedParameter($e['day'], IQueryBuilder::PARAM_INT),
                    'hour' => $qb->createNamedParameter($e['hour'], IQueryBuilder::PARAM_INT),
                    'seconds' => $qb->createNamedParameter($e['seconds'], IQueryBuilder::PARAM_INT),
                    'plays' => $qb->createNamedParameter($e['plays'], IQueryBuilder::PARAM_INT),
                ]);
                $qb->executeStatement();
            } catch (DbException $ex) {
                if ($ex->getReason() !== DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
                    throw $ex;
                }
                $this->incrementTime($shareId, $e);
            }
        }
        return count($sum);
    }

    private function incrementTime(int $shareId, array $e): int {
        $qb = $this->db->getQueryBuilder();
        $qb->update(self::TIME_TABLE)
            ->set('seconds', $qb->func()->add('seconds', $qb->createNamedParameter($e['seconds'], IQueryBuilder::PARAM_INT)))
            ->set('plays', $qb->func()->add('plays', $qb->createNamedParameter($e['plays'], IQueryBuilder::PARAM_INT)))
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('day', $qb->createNamedParameter($e['day'], IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('hour', $qb->createNamedParameter($e['hour'], IQueryBuilder::PARAM_INT)));
        return $qb->executeStatement();
    }

    /** @param list<mixed> $items */
    private function recordItems(int $shareId, array $items): int {
        // Ortszeit des Hoerers: In der Neujahrsnacht (und an jedem Monatsersten)
        // ist sein Monat schon weiter als der des Servers in UTC (ab 1.16.1)
        $now = (int)(new \DateTimeImmutable('tomorrow'))->format('Ym');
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
     * Auswertung fuer den Ersteller (ab 1.8.0 mit Zeitraum und Diagrammen).
     *
     * @param string $range 'all', 'w4' (letzte 4 Wochen), 'm3', 'm12'
     *                      (laufender Monat und die davor) oder 'JJJJMM'
     */
    public function summary(int $shareId, string $range = 'all'): array {
        [$fromDay, $toDay] = self::rangeDays($range);
        $fromMonth = $fromDay > 0 ? intdiv($fromDay, 100) : 0;
        $toMonth = $toDay > 0 ? intdiv($toDay, 100) : 0;

        // Je Monat (alle, fuer die Auswahl und den Monatsverlauf)
        $qb = $this->db->getQueryBuilder();
        $qb->select('month')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->groupBy('month')
            ->orderBy('month', 'ASC');
        $months = [];
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $months[] = ['month' => (int)$row['month'], 'seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
        }
        $result->closeCursor();

        // Je Aufnahme (ganze Monate des Zeitraums)
        $qb = $this->db->getQueryBuilder();
        $qb->select('path_hash')
            ->selectAlias($qb->func()->max('path'), 'path')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->from(self::TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)))
            ->groupBy('path_hash');
        if ($fromMonth > 0) {
            $qb->andWhere($qb->expr()->gte('month', $qb->createNamedParameter($fromMonth, IQueryBuilder::PARAM_INT)))
                ->andWhere($qb->expr()->lte('month', $qb->createNamedParameter($toMonth, IQueryBuilder::PARAM_INT)));
        }
        $items = [];
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $items[] = ['path' => (string)$row['path'], 'seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
        }
        $result->closeCursor();
        usort($items, static fn ($a, $b) => [$b['seconds'], $b['plays']] <=> [$a['seconds'], $a['plays']]);

        // Tageszeit und Tage (ab 1.8.0)
        $hours = array_fill(0, 24, ['seconds' => 0, 'plays' => 0]);
        $qb = $this->timeQuery($shareId, $fromDay, $toDay);
        $qb->select('hour')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->groupBy('hour');
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $h = (int)$row['hour'];
            if ($h >= 0 && $h < 24) {
                $hours[$h] = ['seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
            }
        }
        $result->closeCursor();

        $days = [];
        $qb = $this->timeQuery($shareId, $fromDay, $toDay);
        $qb->select('day')
            ->selectAlias($qb->func()->sum('seconds'), 'seconds')
            ->selectAlias($qb->func()->sum('plays'), 'plays')
            ->groupBy('day');
        $result = $qb->executeQuery();
        while (($row = $result->fetch()) !== false) {
            $days[(int)$row['day']] = ['seconds' => (int)$row['seconds'], 'plays' => (int)$row['plays']];
        }
        $result->closeCursor();
        ksort($days);

        // Wochentage (Mo = 0) und Wochen (ISO), luckenlos aufgefuellt
        $weekdays = array_fill(0, 7, ['seconds' => 0, 'plays' => 0]);
        $weeks = [];
        foreach ($days as $day => $sum) {
            $date = \DateTimeImmutable::createFromFormat('!Ymd', (string)$day);
            if ($date === false) {
                continue;
            }
            $wd = (int)$date->format('N') - 1;
            $weekdays[$wd]['seconds'] += $sum['seconds'];
            $weekdays[$wd]['plays'] += $sum['plays'];
            $monday = $date->modify('-' . $wd . ' days')->format('Ymd');
            $weeks[$monday] ??= ['seconds' => 0, 'plays' => 0];
            $weeks[$monday]['seconds'] += $sum['seconds'];
            $weeks[$monday]['plays'] += $sum['plays'];
        }
        $weekList = [];
        $firstDay = $fromDay > 0 ? $fromDay : (array_key_first($days) ?? 0);
        $lastDay = $toDay > 0 ? min($toDay, (int)date('Ymd')) : (int)date('Ymd');
        if ($firstDay > 0 && $days !== []) {
            $cur = \DateTimeImmutable::createFromFormat('!Ymd', (string)$firstDay);
            $end = \DateTimeImmutable::createFromFormat('!Ymd', (string)$lastDay);
            if ($cur !== false && $end !== false) {
                $cur = $cur->modify('-' . ((int)$cur->format('N') - 1) . ' days');
                for ($i = 0; $cur <= $end && $i < 600; $i++, $cur = $cur->modify('+7 days')) {
                    $key = $cur->format('Ymd');
                    $weekList[] = ['start' => (int)$key, 'week' => $cur->format('o-\WW')] + ($weeks[$key] ?? ['seconds' => 0, 'plays' => 0]);
                }
            }
        }

        // Summen: ganze Monate aus der Monatstabelle, sonst aus den Tagen
        if ($range === 'all' || preg_match('/^\d{6}$/', $range)) {
            $chosen = $range === 'all' ? $months
                : array_values(array_filter($months, static fn ($m) => $m['month'] === (int)$range));
            $seconds = array_sum(array_column($chosen, 'seconds'));
            $plays = array_sum(array_column($chosen, 'plays'));
        } else {
            $seconds = array_sum(array_column($days, 'seconds'));
            $plays = array_sum(array_column($days, 'plays'));
        }

        return [
            'range' => $range,
            'from' => $fromDay,
            'to' => $toDay,
            'months' => $months,
            'items' => array_slice($items, 0, self::MAX_LIST),
            'more' => count($items) > self::MAX_LIST,
            // Aufnahmen werden je Monat gezaehlt: bei Wochen-Zeitraeumen ganze Monate
            'itemsWholeMonths' => in_array($range, ['w4', 'm3', 'm12'], true),
            'hours' => $hours,
            'weekdays' => $weekdays,
            'weeks' => $weekList,
            'timeSince' => $this->firstTimeDay($shareId),
            'seconds' => $seconds,
            'plays' => $plays,
        ];
    }

    /** Erster Tag mit Tageszeit-Daten (0 = keine) - die gibt es erst ab 1.8.0. */
    private function firstTimeDay(int $shareId): int {
        $qb = $this->db->getQueryBuilder();
        $qb->select($qb->func()->min('day'))->from(self::TIME_TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        $result = $qb->executeQuery();
        $day = (int)$result->fetchOne();
        $result->closeCursor();
        return $day;
    }

    private function timeQuery(int $shareId, int $fromDay, int $toDay): IQueryBuilder {
        $qb = $this->db->getQueryBuilder();
        $qb->from(self::TIME_TABLE)
            ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
        if ($fromDay > 0) {
            $qb->andWhere($qb->expr()->gte('day', $qb->createNamedParameter($fromDay, IQueryBuilder::PARAM_INT)))
                ->andWhere($qb->expr()->lte('day', $qb->createNamedParameter($toDay, IQueryBuilder::PARAM_INT)));
        }
        return $qb;
    }

    /** @return array{0: int, 1: int} erster und letzter Tag JJJJMMTT, [0, 0] = alles */
    public static function rangeDays(string $range): array {
        $today = new \DateTimeImmutable('today');
        if ($range === 'w4') {
            return [(int)$today->modify('-27 days')->format('Ymd'), (int)$today->format('Ymd')];
        }
        if ($range === 'm3' || $range === 'm12') {
            $back = $range === 'm3' ? 2 : 11;
            return [(int)$today->modify('first day of this month')->modify('-' . $back . ' months')->format('Ymd'),
                (int)$today->format('Ymd')];
        }
        if (preg_match('/^(\d{4})(\d{2})$/', $range, $m) && (int)$m[2] >= 1 && (int)$m[2] <= 12) {
            $first = \DateTimeImmutable::createFromFormat('!Ymd', $m[1] . $m[2] . '01');
            if ($first !== false) {
                return [(int)$first->format('Ymd'), (int)$first->modify('last day of this month')->format('Ymd')];
            }
        }
        return [0, 0];
    }

    /** Statistik zuruecksetzen bzw. beim Loeschen der Freigabe entfernen. */
    public function deleteForShare(int $shareId): void {
        foreach ([self::TABLE, self::TIME_TABLE] as $table) {
            $qb = $this->db->getQueryBuilder();
            $qb->delete($table)
                ->where($qb->expr()->eq('share_id', $qb->createNamedParameter($shareId, IQueryBuilder::PARAM_INT)));
            $qb->executeStatement();
        }
    }
}
