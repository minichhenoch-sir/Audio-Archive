<?php
declare(strict_types=1);

namespace OCA\AudioArchive\Service;

use OCA\AudioArchive\AppInfo\Application;
use OCP\Defaults;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\Mail\IMailer;
use OCP\Util;
use Psr\Log\LoggerInterface;

/**
 * Mails fuer persoenliche Zugaenge eines Links (ab 1.7.0): Einladung
 * (Passwort selbst festlegen) und "Passwort vergessen". Verschickt ueber
 * den Mailversand von Nextcloud (Einstellungen -> Verwaltung -> Grundlegende
 * Einstellungen -> E-Mail-Server).
 */
class AccountMailer {

    public function __construct(
        private AccountService $accounts,
        private ShareService $shares,
        private IMailer $mailer,
        private IURLGenerator $urlGenerator,
        private IUserManager $userManager,
        private Defaults $defaults,
        private LoggerInterface $logger,
    ) {
    }

    /** Titel des Links fuer Mails und die Passwort-Seite. */
    public function shareTitle(array $share): string {
        $title = trim((string)($share['settings']['title'] ?? ''));
        if ($title !== '') {
            return $title;
        }
        $folder = $this->shares->rootFolder($share);
        return $folder !== null ? $folder->getName() : $this->defaults->getName();
    }

    public function shareUrl(array $share): string {
        return $this->urlGenerator->linkToRouteAbsolute(
            Application::APP_ID . '.publicPlayer.index', ['token' => $share['token']]
        );
    }

    /**
     * Einladung oder Ruecksetz-Link senden.
     *
     * @param bool $reset true = "Passwort vergessen", false = Einladung
     * @return string Fehlermeldung oder ''
     */
    public function send(array $share, array $account, bool $reset): string {
        if ($account['email'] === '') {
            return 'Für ' . $account['name'] . ' ist keine E-Mail-Adresse hinterlegt.';
        }
        $token = $this->accounts->issueToken($account, $reset ? AccountService::RESET_TTL : AccountService::INVITE_TTL);
        $link = $this->urlGenerator->linkToRouteAbsolute(
            Application::APP_ID . '.account.passwordPage',
            ['token' => $share['token']]
        ) . '?k=' . $account['id'] . '&t=' . $token;

        $title = $this->shareTitle($share);
        $creator = $this->userManager->getDisplayName($share['creator']) ?? $share['creator'];

        $template = $this->mailer->createEMailTemplate('audioarchive.account', [
            'share' => $title,
            'reset' => $reset,
        ]);
        if ($reset) {
            $template->setSubject('Passwort für „' . $title . '“ neu festlegen');
            $template->addHeader();
            $template->addHeading('Neues Passwort festlegen');
            $template->addBodyText('Hallo ' . $account['name'] . ', für deinen Zugang zu „' . $title
                . '“ wurde ein neues Passwort angefordert. Über den Knopf legst du es fest. Der Link gilt 24 Stunden.');
            $template->addBodyButton('Passwort festlegen', $link);
            $template->addBodyText('Wenn du das nicht angefordert hast, kannst du diese Mail einfach ignorieren – dein bisheriges Passwort bleibt gültig.');
        } else {
            $template->setSubject('Dein Zugang zu „' . $title . '“');
            $template->addHeader();
            $template->addHeading('Dein Zugang zu „' . $title . '“');
            $template->addBodyText('Hallo ' . $account['name'] . ', ' . $creator . ' hat dir einen Zugang zu „' . $title
                . '“ eingerichtet. Lege über den Knopf dein Passwort fest. Der Link gilt 14 Tage.');
            $template->addBodyButton('Passwort festlegen', $link);
            $template->addBodyText('Danach meldest du dich mit deinem Namen „' . $account['name']
                . '“ oder deiner E-Mail-Adresse an: ' . $this->shareUrl($share));
        }
        $template->addFooter();

        try {
            $message = $this->mailer->createMessage();
            $message->setFrom([Util::getDefaultEmailAddress('noreply') => $this->defaults->getName()]);
            $message->setTo([$account['email'] => $account['name']]);
            $message->useTemplate($template);
            $failed = $this->mailer->send($message);
            if ($failed !== []) {
                return 'Die Mail an ' . $account['email'] . ' konnte nicht zugestellt werden.';
            }
        } catch (\Throwable $e) {
            $this->logger->warning('Audio Archive: Mail an Konto nicht gesendet: ' . $e->getMessage(), ['app' => Application::APP_ID]);
            return 'Die Mail konnte nicht gesendet werden. Ist der Mailversand in Nextcloud eingerichtet?';
        }
        return '';
    }
}
