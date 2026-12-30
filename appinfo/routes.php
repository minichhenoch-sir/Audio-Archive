<?php
declare(strict_types=1);

return [
    'routes' => [
        // Oberflaeche fuer angemeldete Nextcloud-Nutzer, eingebettet in
        // Nextclouds Seitengeruest (mit Kopfleiste). Ziel des Menue-Eintrags.
        ['name' => 'page#index', 'url' => '/', 'verb' => 'GET'],

        // Dieselbe Oberflaeche OHNE Nextcloud-Rahmen. Startadresse der
        // installierten App - nur hier kann das eigene Manifest greifen.
        ['name' => 'page#standalone', 'url' => '/app', 'verb' => 'GET'],

        // Oeffentlicher Zugang ohne Konto. Der Token stammt aus den
        // Admin-Einstellungen und wirkt wie der Link einer Dateifreigabe.
        ['name' => 'publicPlayer#index', 'url' => '/s/{token}', 'verb' => 'GET'],

        // Anleitung als Seite und als PDF (ab 1.0.2): fuer Hoerer und Nutzer
        // oeffentlich, die fuer Administratoren nur fuer Administratoren
        ['name' => 'manual#user', 'url' => '/anleitung', 'verb' => 'GET'],
        ['name' => 'manual#userPdf', 'url' => '/anleitung/pdf', 'verb' => 'GET'],
        ['name' => 'manual#admin', 'url' => '/anleitung/admin', 'verb' => 'GET'],
        ['name' => 'manual#adminPdf', 'url' => '/anleitung/admin/pdf', 'verb' => 'GET'],

        // Grundwerte fuer die Handy-App (ab 1.10.0)
        ['name' => 'app#config', 'url' => '/api/app/config', 'verb' => 'GET'],
        // Android-App vom eigenen Server, mit Freigabe und Einmal-Code (ab 1.18.0)
        ['name' => 'app#apk', 'url' => '/api/app/apk', 'verb' => 'GET'],
        ['name' => 'app#login', 'url' => '/api/app/login', 'verb' => 'POST'],

        // Aufnahmen: Ordnerliste und Ausgabe der Audiodateien.
        // Beide sind oeffentlich erreichbar, pruefen den Zugang aber selbst
        // (angemeldeter Nutzer ODER freigeschaltete oeffentliche Sitzung).
        ['name' => 'list#index', 'url' => '/api/list', 'verb' => 'GET'],
        ['name' => 'stream#index', 'url' => '/api/stream', 'verb' => 'GET'],
        // Ordner als ZIP (ab 0.25.0)
        ['name' => 'stream#zip', 'url' => '/api/zip', 'verb' => 'GET'],
        // Umwandlung in MP3 vorbereiten/abfragen (ab 0.27.0)
        ['name' => 'stream#transcode', 'url' => '/api/transcode', 'verb' => 'GET'],
        // Cover einer Aufnahme (ab 0.14): eingebettet oder cover.jpg im Ordner
        ['name' => 'cover#index', 'url' => '/api/cover', 'verb' => 'GET'],
        // Ausfuehrliche Angaben zu einer Aufnahme (Info-Ansicht, ab 0.15)
        ['name' => 'list#info', 'url' => '/api/info', 'verb' => 'GET'],
        // Naechster Ordner mit Aufnahmen in Baum-Reihenfolge (ab 0.15)
        ['name' => 'list#next', 'url' => '/api/next', 'verb' => 'GET'],
        // Nur Unterordner, fuer den Ordnerbaum (angemeldet)
        ['name' => 'list#tree', 'url' => '/api/tree', 'verb' => 'GET'],
        // Suche in der ganzen Quelle (ab 0.22.0)
        ['name' => 'list#search', 'url' => '/api/search', 'verb' => 'GET'],
        // Namen fuer die Vorschau der Namensmuster (ab 1.2.4)
        ['name' => 'list#names', 'url' => '/api/names', 'verb' => 'GET'],
        // Kommentare zu Aufnahmen (ab 0.29.0, Vikunja #5)
        ['name' => 'comment#index', 'url' => '/api/comments', 'verb' => 'GET'],
        ['name' => 'comment#create', 'url' => '/api/comments', 'verb' => 'POST'],
        ['name' => 'comment#delete', 'url' => '/api/comments/{id}/delete', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Uebersicht und Export (ab 0.35.0, Vikunja #5)
        ['name' => 'comment#overview', 'url' => '/api/comments/overview', 'verb' => 'GET'],
        // Excel-Datei: Download oder in den eigenen Dateien ablegen (ab 0.36.0)
        ['name' => 'comment#export', 'url' => '/api/comments/export', 'verb' => 'POST'],
        // Hilfe und Kontakt: Nachricht an die Hilfe-Gruppe (ab 0.37.0, Vikunja #27)
        ['name' => 'help#send', 'url' => '/api/help', 'verb' => 'POST'],
        // Favoriten (ab 0.24.0)
        ['name' => 'list#favorites', 'url' => '/api/favorites', 'verb' => 'GET'],
        ['name' => 'list#setFavorite', 'url' => '/api/favorite', 'verb' => 'POST'],

        // Anmeldung an der oeffentlichen Seite
        ['name' => 'publicAuth#login', 'url' => '/api/public/login', 'verb' => 'POST'],
        ['name' => 'publicAuth#logout', 'url' => '/api/public/logout', 'verb' => 'POST'],
        ['name' => 'publicAuth#status', 'url' => '/api/public/status', 'verb' => 'GET'],

        // Verwaltungs-Einstellungen speichern (nur fuer Administratoren,
        // siehe Hinweis im SettingsController)
        ['name' => 'settings#setAdmin', 'url' => '/settings/admin', 'verb' => 'POST'],
        ['name' => 'settings#uploadBackground', 'url' => '/settings/background', 'verb' => 'POST'],
        ['name' => 'settings#removeBackground', 'url' => '/settings/background/remove', 'verb' => 'POST'],
        ['name' => 'settings#uploadCover', 'url' => '/settings/coverimage', 'verb' => 'POST'],
        ['name' => 'settings#removeCover', 'url' => '/settings/coverimage/remove', 'verb' => 'POST'],

        // Freigaben durch Nutzer (ab 0.12)
        ['name' => 'share#index', 'url' => '/api/shares', 'verb' => 'GET'],
        ['name' => 'share#create', 'url' => '/api/shares', 'verb' => 'POST'],
        ['name' => 'share#adminIndex', 'url' => '/api/admin/shares', 'verb' => 'GET'],
        ['name' => 'share#update', 'url' => '/api/shares/{id}', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Eigene Notiz (ab 1.15.0)
        ['name' => 'share#note', 'url' => '/api/shares/{id}/note', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        ['name' => 'share#delete', 'url' => '/api/shares/{id}/delete', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        ['name' => 'share#uploadBackground', 'url' => '/api/shares/{id}/background', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        ['name' => 'share#removeBackground', 'url' => '/api/shares/{id}/background/remove', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Eigenes Bild fuer Aufnahmen ohne Cover (ab 0.20)
        ['name' => 'share#uploadCover', 'url' => '/api/shares/{id}/coverimage', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        ['name' => 'share#removeCover', 'url' => '/api/shares/{id}/coverimage/remove', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Statistik je Freigabe (ab 1.7.0): melden (still, aus dem Player)
        // und ansehen/zuruecksetzen (nur Ersteller)
        ['name' => 'stats#record', 'url' => '/api/stats', 'verb' => 'POST'],
        ['name' => 'stats#index', 'url' => '/api/shares/{id}/stats', 'verb' => 'GET', 'requirements' => ['id' => '\\d+']],
        ['name' => 'stats#reset', 'url' => '/api/shares/{id}/stats/reset', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Persoenliche Konten eines Links (ab 1.7.0)
        ['name' => 'account#index', 'url' => '/api/shares/{id}/accounts', 'verb' => 'GET', 'requirements' => ['id' => '\\d+']],
        ['name' => 'account#import', 'url' => '/api/shares/{id}/accounts', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        ['name' => 'account#update', 'url' => '/api/shares/{id}/accounts/{accountId}', 'verb' => 'POST', 'requirements' => ['id' => '\\d+', 'accountId' => '\\d+']],
        ['name' => 'account#delete', 'url' => '/api/shares/{id}/accounts/{accountId}/delete', 'verb' => 'POST', 'requirements' => ['id' => '\\d+', 'accountId' => '\\d+']],
        ['name' => 'account#mail', 'url' => '/api/shares/{id}/accounts/{accountId}/mail', 'verb' => 'POST', 'requirements' => ['id' => '\\d+', 'accountId' => '\\d+']],
        // Oeffentlich: Passwort vergessen, Passwort aus der Mail festlegen
        ['name' => 'account#forgot', 'url' => '/api/public/forgot', 'verb' => 'POST'],
        ['name' => 'account#passwordPage', 'url' => '/s/{token}/passwort', 'verb' => 'GET'],
        ['name' => 'account#passwordSet', 'url' => '/s/{token}/passwort', 'verb' => 'POST'],
        // Mit mir geteilte Ordner (interne Freigaben, ab 0.13)
        ['name' => 'share#incoming', 'url' => '/api/incoming', 'verb' => 'GET'],
        ['name' => 'share#setIncomingDesign', 'url' => '/api/incoming/{id}/design', 'verb' => 'POST', 'requirements' => ['id' => '\\d+']],
        // Personen und Gruppen fuer eine interne Freigabe suchen
        ['name' => 'share#searchMembers', 'url' => '/api/members/search', 'verb' => 'GET'],
        // Bild einer internen Freigabe (nur fuer Empfaenger und Ersteller)
        ['name' => 'asset#incomingBackground', 'url' => '/background/incoming/{id}', 'verb' => 'GET', 'requirements' => ['id' => '\\d+']],
        // Bild einer Freigabe (oeffentlich, solange die Freigabe gilt)
        ['name' => 'asset#shareBackground', 'url' => '/background/share/{token}', 'verb' => 'GET'],
        // Eigenes Cover-Ersatzbild einer Freigabe (ab 0.20), ebenso
        ['name' => 'asset#shareCover', 'url' => '/coverimage/share/{token}', 'verb' => 'GET'],
        ['name' => 'asset#incomingCover', 'url' => '/coverimage/incoming/{id}', 'verb' => 'GET', 'requirements' => ['id' => '\\d+']],

        // Persoenliche Einstellungen angemeldeter Nutzer
        ['name' => 'userSettings#get', 'url' => '/api/user/settings', 'verb' => 'GET'],
        ['name' => 'userSettings#set', 'url' => '/api/user/settings', 'verb' => 'POST'],
        ['name' => 'userSettings#uploadBackground', 'url' => '/api/user/background', 'verb' => 'POST'],
        ['name' => 'userSettings#removeBackground', 'url' => '/api/user/background/remove', 'verb' => 'POST'],

        // Ausgabe des Hintergrundbilds - auch fuer die oeffentliche Seite
        ['name' => 'asset#background', 'url' => '/background', 'verb' => 'GET'],
        // Cover-Ersatzbild des Administrator-Links (ab 0.21.1)
        ['name' => 'asset#adminCover', 'url' => '/coverimage/admin', 'verb' => 'GET'],
        // Persoenliches Bild, nur fuer den jeweiligen Nutzer
        ['name' => 'asset#userBackground', 'url' => '/background/user', 'verb' => 'GET'],

        // PWA-Bausteine. Beide MUESSEN unterhalb von /apps/audioarchive/
        // ausgeliefert werden, damit der Service Worker genau diesen Bereich
        // abdecken darf - ein Worker kann nie oberhalb seines eigenen Pfades
        // gelten.
        ['name' => 'asset#serviceWorker', 'url' => '/service-worker.js', 'verb' => 'GET'],
        ['name' => 'asset#manifest', 'url' => '/manifest.webmanifest', 'verb' => 'GET'],

        // App-Symbol in der Leistenfarbe (ab 0.16). Bewusst ohne ".png" am
        // Ende: Nextclouds .htaccess reicht Adressen mit Bild-Endung nicht
        // an index.php weiter, sie kaemen nie beim Controller an.
        ['name' => 'asset#icon', 'url' => '/icon/{color}/{name}', 'verb' => 'GET',
            'requirements' => ['color' => '[0-9a-f]{6}', 'name' => '[a-z]+-[0-9]+']],
    ],
];
