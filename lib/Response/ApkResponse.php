<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Response;

use OCP\AppFramework\Http\ICallbackResponse;
use OCP\AppFramework\Http\IOutput;
use OCP\AppFramework\Http\Response;

/** Anfang einer Datei und danach ein eigener Rest (ab 1.18.0, siehe ApkSetup). */
class ApkResponse extends Response implements ICallbackResponse {

    /** @param resource $handle */
    public function __construct(
        private $handle,
        private int $length,
        private string $tail,
        string $name,
    ) {
        parent::__construct();
        $this->addHeader('Content-Type', 'application/vnd.android.package-archive');
        $this->addHeader('Content-Length', (string)($length + strlen($tail)));
        $this->addHeader('Content-Disposition', 'attachment; filename="' . $name . '"');
        // Enthaelt einen Einmal-Code: nirgends zwischenspeichern
        $this->addHeader('Cache-Control', 'private, no-store, no-transform');
        $this->addHeader('X-Accel-Buffering', 'no');
    }

    public function callback(IOutput $output): void {
        @set_time_limit(0);
        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        rewind($this->handle);
        for ($left = $this->length; $left > 0 && !connection_aborted();) {
            $chunk = fread($this->handle, min(256 * 1024, $left));
            if ($chunk === false || $chunk === '') {
                fclose($this->handle);
                return;
            }
            $output->setOutput($chunk);
            @flush();
            $left -= strlen($chunk);
        }
        fclose($this->handle);
        $output->setOutput($this->tail);
    }
}
