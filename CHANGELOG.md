# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Detailed German
notes for every version: [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md).

## 1.19.1 – 2026-12-31

### Fixed
- Folder tree: the entries below “Meine Freigaben” turned into numbers as soon
  as a share was edited or created
- Links showed the name of the wrong folder when the same storage is mounted
  twice (external storage under two names): list, page and installed app now
  use the folder that was shared
- Installing a shared link as an app now offers the same name the page shows.
  Before, name rules were ignored and the original folder name appeared

## 1.19.0 – 2026-12-31

### Changed
- Text above the recordings: an arrow folds it in and out instead of the ✕
  that removed it for good. A small button “Text anzeigen” brings it back –
  also for texts closed with ✕ before. A changed text is open again
- Phones: title and additional line share one surface, and the line fades out
  while scrolling instead of being cut off at the header

## 1.18.0 – 2026-12-30

### Added
- Android app: guided installation on the page itself – progress bar while
  loading, “Jetzt installieren”, then illustrated steps for the messages of
  browser and Android
- Android app: signed in after the first start. When somebody with access to a
  shared link loads the app, it carries that link and a code that is valid for
  24 hours and one sign-in. The password is never part of the file
- Login page on Android: “Anmelden und App installieren”
- The Android app (0.6.0 and later) loads its updates from this server

### Changed
- The APK is delivered by this server, which fetches it once per version from
  GitHub and verifies its checksum. If that is not possible, the page links to
  GitHub as before
- New table `audioarchive_app_keys` (codes and device keys, only as hashes).
  Changing the password of a link or deleting it makes them invalid

## 1.17.0 – 2026-12-29

### Added
- Android app: on Android devices “App installieren” – also on shared links –
  offers the separate Android app (APK from the GitHub releases) and opens the
  share in it. Passwords are never part of that link. Admins can switch this
  off under “Funktionen”
- API: `mobileApp` in `api/app/config` tells the Android app about its latest
  version

### Changed
- Settings, folder tree: a folder inside a hidden folder can be ticked
  directly. The way to it is shown again, its neighbours stay hidden. A dash
  marks folders that are only partly shown

## 1.16.1 – 2026-12-29

### Fixed
- Statistics counted listening time twice or more when the page was closed
  while playing, and again when it was opened the next time
- Statistics: listening right after midnight on the first day of a month was
  missing per recording (server time in UTC)
- Deleting a share left its statistics by day and hour in the database;
  leftovers are removed with this update
- Changing the password of a link now also ends sessions that are already
  open. Listeners who are not remembered enter the password once more after
  this update
- Folders that somebody shared with you in Nextcloud *without* the permission
  to reshare could still be shared through this app. External storage (SMB) is
  not affected
- Fast clicks on two folders: a late answer for the first one replaced the
  second
- Saving a folder for offline use and browsing on meanwhile stored the
  folder list for the wrong folder
- Offline, the installed app and a share link used on the same device opened
  whichever page was used last
- Downloads were named "01%20Title.mp3" in some browsers
- Search did not find umlauts in decomposed spelling (files from a Mac on
  network storage, some ID3 tags)
- Comments stayed open in the small player bar after closing the large player
- Nextcloud look: the folder that is playing was tinted beige instead of the
  Nextcloud colour; wrapped folder names in the path were centred

### Changed
- Times of an hour or more read 1:23:45 in the player instead of 83:45
- New App Store screenshots in the classic Nextcloud look

## 1.16.0 – 2026-12-28

### Added
- Statistics: sort the recordings by listening time, plays, average share
  heard, listening time relative to the length, length or name, in both
  directions
- Statistics: relative listening time per recording – average share heard per
  play, listening time relative to the length, share of the total. Also in the
  CSV file
- Every user can hide folders and subfolders in the folder tree
  ("Darstellung" → "Ordner im Ordnerbaum"). They stay available in the list
  and in the search; new folders appear by themselves

### Changed
- Long folder names in the tree are shown in full on a calm background with a
  thin border instead of the accent colour

## 1.15.0 – 2026-12-27

### Added
- Private note per share ("Notiz"), e.g. who received the link or what it is
  for. Only the creator sees it in the app, neither recipients nor
  administrators. Editable in "Meine Freigaben", in the share list of a
  folder and in the share form; the search in "Meine Freigaben" finds it
- The folder tree can be resized by dragging its right edge (double click
  resets it); remembered per device. Folder names that are cut off there are
  shown in full on hover

### Changed
- "Meine Freigaben" is more compact: name and note in one line, folder and
  access below, icons for copy, edit and delete

## 1.14.0 – 2026-12-27

### Added
- Share icon directly in the folder rows (wide screens) and in the folder
  tree; coloured when the folder is already shared
- "Meine Freigaben" (my shares) opens an overview: search, filter by links,
  people or expired, sort by name, newest or expiry date, copy link, edit,
  delete. The entries in the folder tree are now sorted by name

### Changed
- Admin settings: the two download switches are gone. They had no effect
  since 1.3.0 – every share decides for itself, own files can always be
  downloaded

### Fixed
- Ad blockers with "social" filter lists (e.g. in Brave or AdGuard) hid the
  buttons "Diesen Ordner teilen" and "Ordner herunterladen (ZIP)" and, with
  AdGuard, the whole share form, because of their class names
- "Ordner herunterladen (ZIP)" was missing after reloading the page inside a
  subfolder

## 1.13.0 – 2026-12-25

### Added
- Shares: new switch "Zusatzzeile beim Scrollen stehen lassen" (keep the
  extra line in place while scrolling) in the "Appearance" tab

### Changed
- On phones the extra line below the title uses the full width instead of a
  narrow column next to the buttons, and scrolls away with the list unless
  the share keeps it in place. A trailing reference in brackets is no longer
  split across lines
- On phones the buttons in the "Classic" header are closer together, leaving
  more room for the title

## 1.12.0 – 2026-12-20

### Added
- WMA files (`.wma`) are listed like all other recordings. No browser plays
  WMA itself, so they are played through the existing on-the-fly conversion
  to MP3 (needs `ffmpeg` and the switch in the admin settings); without it
  they are shown as not playable
- Length, quality, tags (title, artist, album, year, genre, track, composer,
  comment) and the embedded cover are read from the WMA (ASF) header,
  without extra programs on the server

## 1.11.0 – 2026-12-11

### Added
- `api/app/config` also returns the appearance (design, colours, style
  values, background image, cover icon), so the mobile app looks exactly like
  the web interface and can change the personal appearance in the same way

## 1.10.0 – 2026-12-10

### Added
- Interface for the upcoming mobile app (Android and iOS): `api/app/config`
  returns title, colours, allowed features and permissions as JSON, for an
  account (app password via Nextcloud's login flow) or a share link
- Folder lists of links with display patterns now carry the displayed name
  (`shown`), so the mobile app shows the same names as the web interface

## 1.9.0 – 2026-12-02

### Added
- Adjustable width of the list and the player bar: drag the left or right
  edge of the list (it grows evenly from the centre, up to the full width;
  double-click resets it to 640 px, arrow keys work too) or use the slider in
  "Appearance". Stored per device, also for links without an account

### Changed
- On wide screens the player bar now sits exactly below the list, also when
  the folder tree is shown on the left

## 1.8.0 – 2026-12-01

### Added
- Statistics as line charts: time of day, weekdays, weeks and (optionally)
  months, with time range (total, last 4 weeks, 3 or 12 months, a month) and
  listening time or plays; hover or tap shows the exact value
- The charts are directly in the list of shares: each own share has the tabs
  "Share" and "Statistics"

### Changed
- In the edit form, the "Statistics" tab now only switches counting on or
  off and chooses the charts; with counting off nothing is recorded

## 1.7.0 – 2026-11-30

### Added
- Statistics per share: listening time and plays in total, per month and per
  recording, with CSV download. Only sums, without any reference to persons;
  only the creator of the share sees them. Listening while offline is counted
  as soon as the device is online again
- Personal accounts for links: instead of one shared password, every person
  signs in with name or e-mail and an own password. Add people one by one,
  load a CSV file or paste rows from a spreadsheet. People with an e-mail
  address get an invitation and set their password themselves; "Forgot
  password?" works by e-mail, and the creator can set any password
- Access of a link is now chosen as "Open", "Shared password" or
  "Personal accounts"

### Fixed
- The hint on the sign-in screen is readable on the dark card

## 1.6.0 – 2026-11-27

### Added
- Pull down at the top of the list to reload, also in the installed app
- Display names: a rule can be limited to folders whose original name matches
  a pattern on a chosen level (e.g. level 1 is `GD_*`); `*` stands for any
  text. "Level" then counts from that folder

### Changed
- Reloading the page keeps the folder you are in (a restart of the installed
  app still begins at the top)
- Tapping one of "My shares" in the sidebar opens the folder with its list of
  shares instead of the edit form
- Display-name rules are shown as a compact list, one line per rule; only
  one rule is open at a time, and rarely used settings are under
  "More settings"
- The Tab key moves from field to field and skips the small buttons; in the
  values list, Tab in the last field adds the value and moves to a new line
- The pictures in the manual show the current version again and are
  refreshed with every release

## 1.5.3 – 2026-11-24

### Fixed
- Full-screen player with the details open: when scrolling, the close
  button at the top showed as a separate bar in a different colour, and the
  cover could be seen sliding by above and beside it. The bar now reaches
  the edges of the card and has the same background as the card

## 1.5.2 – 2026-11-19

### Fixed
- Display names: values such as "Do" → "Donnerstag" that were entered for a
  part which had no values when the share was first saved were lost on the
  next save. Values are now always kept when a share is edited again

## 1.5.1 – 2026-11-19

### Changed
- New screenshots for the App Store showing the current version, the first
  one in Nextcloud's own look

## 1.5.0 – 2026-11-18

### Changed
- The share form is split into tabs: access, features, appearance, names
- The share form stays open while browsing the subfolders of the shared
  folder; list, path and sidebar already show the display names of the
  unsaved rules. Leaving the shared folder with unsaved changes asks:
  save, discard or cancel
- Display names: values are translated right at the part of the name
  (e.g. "So" → "Sonntag"), including values that do not occur yet

## 1.4.0 – 2026-11-18

### Added
- Builder for display names: pick an example name, the app splits it into
  parts (text, date, always the same, leave out), the display is put
  together by tapping – no braces to type. Found values can be translated
  one by one (e.g. "So" → "Sonntag")
- Dates in any format: presets or an own format from simple building blocks
  (day, month, month name, year, weekday), month and day names in a chosen
  language or in the listener's language
- Rules only for a chosen folder (with or without subfolders), only for one
  folder level, with exceptions; own names for single folders or recordings
- Overview table of all building blocks in the form and in the manual

### Changed
- The former notation stays available for advanced users; rules from
  earlier versions keep working unchanged
- The app starts in a share (since 1.3.0): the list now shows the display
  names right away, not only after opening another folder

## 1.3.0 – 2026-11-18

### Changed
- The admin settings no longer hold sources, appearance or the text above
  the recordings. Every share sets its own title, design, colours,
  background image and text; new shares start with the standard look
- Admins can share a folder with **all signed-in users** (🌐). Such shares
  replace the former "shared folder" and the additional sources
- Whether the text above the recordings can be closed with ✕ can be set per
  share (the admin setting stays as the default)
- The background job that reads titles, lengths and covers now covers the
  shares with all signed-in users

### Migration (runs once when updating)
- The shared folder and every additional source become shares with all
  signed-in users, created in the name of the folder's owner (resharing
  allowed). Existing links on these folders keep working
- Text, design, colours and background image of the admin settings are
  copied into existing shares, and the former look into the personal view
  of every user who had not chosen their own (users who have signed in at
  least once)
- Each browser moves offline recordings and remembered positions to the new
  share on its next start with a connection (for the folder's owner: into
  their own files); old entries are removed

## 1.2.4 – 2026-11-18

### Changed
- Preview of display patterns includes the names of all subfolders (grouped
  per folder, so `{x:mehrere}` works as in the list), shows how many names
  match, and has a field to try any name

## 1.2.3 – 2026-11-18

### Added
- Display patterns: `{x:mehrere}` shows a part only if the same folder has
  another name that differs just in that part (e.g. morning and evening
  service on the same day); text in `[ … ]` is dropped when all its
  placeholders are empty. Several options with a comma: `{x:mehrere,groß}`
- Search results carry the displayed name computed by the server

## 1.2.2 – 2026-11-17

### Added
- While browsing, the folder of the recording that is playing – and every
  folder above it – is highlighted in the list and in the sidebar

### Fixed
- Display patterns: a year-and-month date like `2026_05` was not recognised
  as a date (`{Datum}` now shows "Mai 2026")
- Display patterns are computed once per name and cached, also on the
  server – no slowdown for large folders or searches

## 1.2.1 – 2026-11-17

### Changed
- Search on shares with display patterns finds the displayed names of
  folders and recordings, no longer the file names (also offline); title,
  artist and album from the file still count
- Folder patterns also apply to the share's own folder: page title of a
  link without its own title and the name under "Mit mir geteilt"

## 1.2.0 – 2026-11-17

### Added
- Display patterns per share: rules with placeholders (e.g.
  `{Code:3}_{Date}_{Title}`), value replacements and a display template turn
  file and folder names into readable labels for the recipients – the files
  themselves stay unchanged. Live preview in the share form

### Changed
- The section "Öffentlicher Zugang" (administrator link) is gone from the
  admin settings. Links are created and managed in the app. On update an
  existing administrator link becomes a normal link share: same address,
  same password, same features; remembered logins and offline downloads of
  listeners keep working. A disabled link is kept as expired
- "Angemeldet bleiben" moved to "Freigaben durch Nutzer"

## 1.1.0 – 2026-11-17

### Added
- Folders can be downloaded as ZIP directly from their row in the list:
  download button at the far right, like the one of a single recording
  (only where folder download is allowed)
- The player shows the folder of the current recording in front of artist
  and album – also when it was started from the search, the favourites or
  "continue with the next folder". Tapping the folder name opens it

## 1.0.6 – 2026-11-06

### Fixed
- Switching tracks or seeking quickly could crash PHP workers of the server
  (SIGSEGV, "TypeError: smbclient_…") when the recordings are on SMB
  external storage: an aborted transfer now ends on its own and closes the
  file properly instead of being killed by PHP with the file still open

## 1.0.5 – 2026-11-06

### Changed
- Title, subtitle and the text above the list belong to the area: the
  shared recordings show the administrator's texts, "Meine Dateien" shows the
  user's own texts (default: title "Meine Dateien", no subtitle, no text).
  The user's own texts (gear → Texte) now apply to "Meine Dateien" only
- The text above the list can be hidden with ✕ (remembered per device until
  the text changes); new admin switch to keep it permanently visible
- Download button of a track sits at the far right of the row (behind the
  star); on phones it no longer slips under the play symbol

## 1.0.4 – 2026-11-05

### Fixed
- With the screen locked, playback sometimes stopped at the end of a track
  instead of continuing with the next one: a refused start is now retried
  (at the latest when the app becomes visible again), and a track that hangs
  just before its calculated end counts as finished
- After a navigation announcement (e.g. Google Maps via CarPlay) or a call,
  playback continues by itself where the browser reports the end of the
  interruption (navigator.audioSession, Safari); a pause pressed by the user is never undone

### Added
- The log under "Angaben" (i) now also lists playback events (track end,
  refused start, pause by the system, interruption, reload) for
  troubleshooting in the car

## 1.0.3 – 2026-10-15

### Changed
- The manual keeps itself up to date: the administrator manual's settings
  reference is read directly from the settings page and from the design
  editor, so new or changed settings appear without editing the manual
- The listener manual shows which functions are switched on or off on this
  Nextcloud, and follows settings such as search scope and offline access
- "Als PDF" only offers the bundled PDF while it matches the pages;
  otherwise it opens the print view ("Save as PDF") instead
- Browser install instructions come from one place for the app and the
  manual

## 1.0.2 – 2026-10-10

### Added
- Built-in manual (German): one for listeners and users, one for
  administrators – as a page in the app's look and as a PDF download
- The (i) button is now always shown and opens "Hilfe" with the manual;
  e-mail and message form are added when configured
- Links to the manual in the administration and personal settings, plus a
  "?" next to every admin heading that jumps to the matching section
- The manual is stored for offline reading in the installed app

## 1.0.1 – 2026-10-09

### Changed
- Supports Nextcloud 29 to 36 (tested on 29, 31, 33 and 35)

### Fixed
- Player did not start on Nextcloud 29 (script nonce is computed differently there)

## 1.0.0 – 2026-10-08

First release in the Nextcloud App Store.

### Added
- Space bar toggles play/pause
- Sorting by name, newest or shuffle, with a direction arrow
- Reload button in the header (useful in the installed app)
- Option "Open offline without password": saved recordings open offline
  without password or PIN; logging out locks them again
- "Install app" opens the browser's install dialog directly where supported
- `occ audioarchive:remove-data` to delete all app data before removing it

### Changed
- Automatic advance and previous/next always start the next recording at
  the beginning
- Search shows progress while titles are still being read and no longer
  flickers
- Logging out stops playback
- Store metadata: English description, SPDX licence, supported Nextcloud 33–36

### Fixed
- Text editor for the notice above the list used only a narrow column

## 0.37.0 – 2026-10-03
- Formatted notice text, help and contact button, browser overview for
  installing

## 0.36.0 – 2026-10-03
- Comments: permissions, Excel export, print view, jump to recording

## 0.35.0 – 2026-10-02
- Comment overview and export

## 0.34.0 – 2026-10-02
- Faster: metadata read in the background, smaller covers

## 0.33.0 – 2026-10-02
- Original file and folder names, configurable list display, general texts

## 0.32.0 – 2026-10-02
- Several source folders, groups allowed to share

## 0.29.0 – 2026-10-02
- Comments and ratings for recordings

## 0.27.0 – 2026-10-01
- Optional conversion to MP3 with ffmpeg

## 0.24.0 – 2026-10-01
- Favourites

## 0.22.0 – 2026-10-01
- Search and sorting by date

## 0.21.0 – 2026-10-01
- More audio formats besides MP3

## 0.12.0 – 2026-09-18
- Shares created by users

## 0.4.0 – 2026-09-17
- Complete player interface, offline mode, public access
