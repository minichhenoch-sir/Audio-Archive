# Audio Archive

**Listen to audio recordings from a Nextcloud folder – installable as an app, works offline, shareable via link.**
**Audio-Aufnahmen aus einem Nextcloud-Ordner hören – als App installierbar, offline nutzbar, per Link teilbar.**

![Library](screenshots/1-library.png)

Audio Archive turns a folder of recordings in your Nextcloud – sermons, talks,
lectures, concerts, podcasts, rehearsals – into a simple player for everyone,
including listeners without a Nextcloud account.

## Features

- Browse the real folder structure, however deeply nested; search, sort
  (name, newest, shuffle), favourites
- Background playback with lock-screen and headset controls, resume where you
  stopped, continue with the next folder
- MP3, M4A/AAC, Ogg Vorbis, Opus, FLAC, WAV, WebM, AIFF, WMA; optional on-the-fly
  conversion to MP3 for devices that cannot play a format (needs `ffmpeg`)
- Installable as an app (PWA) on phones and desktops; save folders for
  offline listening
- Optional Android app (APK in the releases, tag `app-v…`), offered on Android
  devices: guided installation with progress bar, already signed in to the
  shared link afterwards; can be switched off by the admin
- Links that users create in the app for any folder (password, expiry date,
  own design, offline/download on or off, display names for files and
  folders – set up with a builder, dates in any format and language)
- Personal accounts for links as an alternative to one shared password
  (CSV/spreadsheet import, invitation and password reset by e-mail)
- Statistics per share as line charts (time of day, weekdays, weeks, months)
  and per recording (sortable, with relative listening time); only sums without reference to persons, offline
  listening included, can be switched off per share
- Comments and ratings per recording, overview and Excel export
- Own colours, background image and cover images, or Nextcloud's look;
  adjustable width of the list and player bar (drag the edge or use a slider)
- Built-in manual for listeners and administrators (page and PDF, German)
- "Help and contact" button that notifies a Nextcloud group
- Interface for a mobile app (Android and iOS, in preparation): login with
  the Nextcloud account or with a share link

The user interface is currently **German only**. An English translation is
planned – help is welcome.

## Requirements

- Nextcloud 29–36, PHP 8.1 or newer
- Recommended: background jobs via **cron** (reads title/artist of large
  archives in the background)
- Optional: `ffmpeg` on the server for MP3 conversion

## Installation

From the Nextcloud App Store: *Apps → Multimedia → Audio Archive*.

Manually: extract the release archive into `custom_apps/` (folder
`audioarchive`) and enable the app under *Apps*.

## Setup

Open the app, go to the folder with the recordings under "Meine Dateien" and
choose *Diesen Ordner teilen → Mit Personen teilen → Alle angemeldeten Nutzer*
(admins only): every signed-in user then finds it under "Mit mir geteilt".
Title, design and the text above the recordings are set per share. For
listeners without an account create a link (*Neuer Link*, with password).
*Settings → Administration → Audio Archive* controls who may share and which
features are available.

The full administrator manual (German) is linked at the top of that page
(also as PDF); the manual for listeners opens from the (i) button in the app.

## Removing the app

Disabling the app keeps all data. To delete everything the app stored
(shares, settings, cached data – recordings and comments are not touched):

```
occ audioarchive:remove-data --force
occ app:disable audioarchive
occ app:remove audioarchive
```

## Support

Bugs and ideas: [GitHub issues](https://github.com/minichhenoch-sir/Audio-Archive/issues).
Changes: [CHANGELOG.md](CHANGELOG.md). Developer notes (German):
[docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md).

## Licence

AGPL-3.0-or-later, see [LICENSE](LICENSE).
