<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

/**
 * Schreibt Einrichtungsdaten in eine signierte APK, ohne die Signatur zu
 * brechen (ab 1.18.0).
 *
 * Aufbau einer APK: Dateien | Signaturblock | Verzeichnis | Schluss (EOCD).
 * Der Signaturblock ist eine Liste aus Kennung und Wert. Android prueft die
 * Bereiche AUSSERHALB des Blocks und uebergeht Kennungen, die es nicht
 * kennt. Dort hinein kommt ein eigener Eintrag; die App liest ihn beim
 * ersten Start aus ihrer eigenen APK. Im Schluss steht, wo das Verzeichnis
 * beginnt - dieser eine Wert wird angepasst (die Pruefung rechnet dort
 * ohnehin mit dem Anfang des Signaturblocks).
 */
class ApkSetup {

    /** Kennung unseres Eintrags - dieselbe Zahl steht in MainActivity.kt */
    public const BLOCK_ID = 0x41415331;
    /** Fuellt den Block auf ein Vielfaches von 4096 Byte auf */
    private const PADDING_ID = 0x42726577;
    private const MAGIC = 'APK Sig Block 42';
    private const EOCD = "PK\x05\x06";

    /**
     * @param resource $apk
     * @return array{0: int, 1: string} so viele Bytes vom Anfang der Datei
     *         uebernehmen, danach diesen Rest ausgeben
     */
    public static function tail($apk, int $size, string $payload): array {
        // Flutter-APKs haben keinen Kommentar: der Schluss ist genau 22 Byte lang
        $eocd = self::read($apk, $size - 22, 22);
        if (!str_starts_with($eocd, self::EOCD) || substr($eocd, 20, 2) !== "\0\0") {
            throw new \RuntimeException('APK: Schluss nicht gefunden');
        }
        $cd = unpack('V', $eocd, 16)[1];
        $footer = self::read($apk, $cd - 24, 24);
        if (substr($footer, 8) !== self::MAGIC) {
            throw new \RuntimeException('APK: kein Signaturblock');
        }
        $length = unpack('P', $footer)[1];
        $start = $cd - $length - 8;
        if ($length < 24 || $length > 16 * 1024 * 1024 || $start < 0) {
            throw new \RuntimeException('APK: Signaturblock ungueltig');
        }
        $pairs = self::read($apk, $start + 8, $length - 24);

        $out = '';
        for ($at = 0; $at < strlen($pairs);) {
            $len = unpack('P', $pairs, $at)[1];
            if ($len < 4 || $at + 8 + $len > strlen($pairs)) {
                throw new \RuntimeException('APK: Signaturblock ungueltig');
            }
            $id = unpack('V', $pairs, $at + 8)[1];
            if ($id !== self::PADDING_ID && $id !== self::BLOCK_ID) {
                $out .= substr($pairs, $at, 8 + $len);
            }
            $at += 8 + $len;
        }
        $out .= pack('PV', 4 + strlen($payload), self::BLOCK_ID) . $payload;
        // 32 = beide Laengenangaben und das Kennwort; 12 = Kopf der Fuellung
        $fill = 4096 - (32 + strlen($out) + 12) % 4096;
        $out .= pack('PV', 4 + $fill, self::PADDING_ID) . str_repeat("\0", $fill);

        $blockLength = strlen($out) + 24;
        $block = pack('P', $blockLength) . $out . pack('P', $blockLength) . self::MAGIC;
        $directory = self::read($apk, $cd, $size - 22 - $cd);
        return [$start, $block . $directory . substr_replace($eocd, pack('V', $start + strlen($block)), 16, 4)];
    }

    /** @param resource $file */
    private static function read($file, int $at, int $length): string {
        if ($at < 0 || $length < 0 || fseek($file, $at) !== 0) {
            throw new \RuntimeException('APK: unlesbar');
        }
        $data = $length === 0 ? '' : stream_get_contents($file, $length);
        if ($data === false || strlen($data) !== $length) {
            throw new \RuntimeException('APK: unvollstaendig');
        }
        return $data;
    }
}
