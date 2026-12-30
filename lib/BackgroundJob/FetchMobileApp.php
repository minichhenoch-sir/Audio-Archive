<?php
declare(strict_types=1);

namespace OCA\AudioArchive\BackgroundJob;

use OCA\AudioArchive\Service\MobileApp;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;

/** Legt die Android-App vorab bereit, damit niemand darauf warten muss (ab 1.18.0). */
class FetchMobileApp extends TimedJob {

    public function __construct(ITimeFactory $time, private MobileApp $app) {
        parent::__construct($time);
        $this->setInterval(3600);
    }

    protected function run($argument): void {
        if ($this->app->offered()) {
            $this->app->file();
        }
    }
}
