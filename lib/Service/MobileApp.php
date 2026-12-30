<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCA\AudioArchive\AppInfo\Application;
use OCP\Http\Client\IClientService;
use OCP\IAppConfig;
use OCP\IConfig;
use OCP\ITempManager;
use Psr\Log\LoggerInterface;

/**
 * Haelt die APK der Android-App auf diesem Server bereit (ab 1.18.0).
 *
 * Geladen wird sie einmal je Version von GitHub und liegt dann im
 * Temp-Verzeichnis. Nur vom eigenen Server geladen kann die Seite den
 * Fortschritt anzeigen und die Freigabe mitgeben. Ausgegeben wird sie nur,
 * wenn die Pruefsumme stimmt.
 */
class MobileApp {

    public function __construct(
        private IAppConfig $appConfig,
        private IConfig $config,
        private ITempManager $tempManager,
        private IClientService $clients,
        private LoggerInterface $logger,
    ) {
    }

    public function offered(): bool {
        return $this->appConfig->getValueBool(Application::APP_ID, Application::SETTING_OFFER_ANDROID_APP, true);
    }

    /** Pfad der geprueften APK, null wenn sie sich nicht laden laesst. */
    public function file(): ?string {
        $dir = $this->dir();
        if ($dir === null) {
            return null;
        }
        $path = $dir . '/' . Application::ANDROID_APP_VERSION . '.apk';
        if ($this->valid($path)) {
            return $path;
        }
        // Nur einer laedt, die anderen warten und nehmen dann dessen Datei
        $lock = @fopen($dir . '/lock', 'c');
        if ($lock === false) {
            return null;
        }
        try {
            @set_time_limit(0);
            flock($lock, LOCK_EX);
            clearstatcache();
            return $this->valid($path) || $this->download($path) ? $path : null;
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function valid(string $path): bool {
        return is_file($path) && hash_equals(Application::ANDROID_APP_SHA256, (string)@hash_file('sha256', $path));
    }

    private function download(string $path): bool {
        $part = $path . '.part';
        try {
            $this->clients->newClient()->get(Application::ANDROID_APP_URL, ['sink' => $part, 'timeout' => 600]);
            if (!$this->valid($part)) {
                throw new \RuntimeException('Pruefsumme stimmt nicht');
            }
            // Fruehere Versionen werden nicht mehr gebraucht
            foreach ((array)glob(dirname($path) . '/*.apk') as $old) {
                @unlink($old);
            }
            return rename($part, $path);
        } catch (\Throwable $e) {
            @unlink($part);
            $this->logger->warning('Audio Archive: Android-App liess sich nicht laden', ['app' => Application::APP_ID, 'exception' => $e]);
            return false;
        }
    }

    private function dir(): ?string {
        $dir = rtrim($this->tempManager->getTempBaseDir(), '/') . '/audioarchive-apk-'
            . preg_replace('/[^a-z0-9]/i', '', (string)$this->config->getSystemValue('instanceid', 'x'));
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
            return null;
        }
        return is_writable($dir) ? $dir : null;
    }
}
