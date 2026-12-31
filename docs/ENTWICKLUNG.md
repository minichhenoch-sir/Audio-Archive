# Audio Archive – Nextcloud-App (0.27.0)

**Schritt 1 ist abgeschlossen:** Die App lässt sich innerhalb von Nextcloud
als eigene PWA installieren – eigener Service Worker mit Geltungsbereich
`/apps/audioarchive/`, eigenes Manifest, und der Browser bietet die
Installation an. Damit ist bestätigt, dass Nextcloud-Integration, öffentlicher
Zugang und Offline-Betrieb gleichzeitig möglich sind.

**Dieser Stand (Schritt 2)** ergänzt die Verwaltungs-Einstellungen. Der Player
selbst folgt in Schritt 3.

## Was enthalten ist

| Bereich | Datei | Zweck |
|---|---|---|
| App-Beschreibung | `appinfo/info.xml` | Kennung, Version, Lizenz, Einstellungs-Abschnitt |
| Routen | `appinfo/routes.php` | beide Eingänge plus Manifest und Service Worker |
| Angemeldet | `lib/Controller/PageController.php` | Seite für Nextcloud-Nutzer |
| Öffentlich | `lib/Controller/PublicPlayerController.php` | Zugang ohne Konto, über Token |
| PWA | `lib/Controller/AssetController.php` | erzeugt Manifest, liefert Service Worker |
| Seitenaufbau | `lib/Service/PlayerPage.php` | gemeinsam für beide Eingänge |
| Verwaltung | `lib/Settings/` | Abschnitt unter Einstellungen → Verwaltung |

## Installieren

1. Ordner `audioarchive` nach `custom_apps/` (oder `apps/`) der
   Nextcloud-Installation kopieren.
   Im TrueNAS-Docker-Setup muss `custom_apps` als Volume gemountet sein.
2. Rechte setzen, damit der Webserver lesen darf:
   `chown -R www-data:www-data custom_apps/audioarchive`
3. In Nextcloud unter **Apps → Deaktivierte Apps** die App „Audio Archive"
   aktivieren.

## Prüfen

**a) Angemeldeter Zugang**
`https://<deine-cloud>/apps/audioarchive/` aufrufen. Die Seite zeigt drei
Zeilen mit dem Ergebnis der Selbstprüfung an:

- *Service Worker: registriert für …* → der Geltungsbereich muss auf
  `/apps/audioarchive/` enden
- *Manifest: geladen (start_url …, scope …)*
- *Installierbar: ja* → erscheint nur, wenn der Browser die Installation
  tatsächlich anbietet

Zusätzlich in Chrome prüfen: DevTools → Anwendung → Manifest. Dort darf
**kein** Hinweis auf ein fremdes Manifest stehen, und unter
„Installierbarkeit" keine Fehlermeldung.

**b) Öffentlicher Zugang**
Noch nicht nutzbar – der Token wird erst im nächsten Schritt in den
Einstellungen erzeugt. Der Aufruf von `/apps/audioarchive/s/beliebig`
muss aktuell 404 liefern (so ist es beabsichtigt).

**c) Verwaltung**
Einstellungen → Verwaltung → „Audio Archive". Der Abschnitt muss
erscheinen; Inhalt folgt.

## Das entscheidende Ergebnis

Bitte den genauen Text der drei Zeilen zurückmelden, besonders ob
„Installierbar: ja" erscheint. Davon hängt ab, ob der Player unverändert
übernommen werden kann oder ob die Seitenstruktur anders gelöst werden muss.

---

## Schritt 2: Einstellungen prüfen

Einstellungen → Verwaltung → **Audio Archive**. Zu prüfen:

1. **Quellordner** – „Auswählen …" öffnet Nextclouds Dateidialog. Einen Ordner
   mit mp3-Dateien wählen und speichern. Darunter erscheint danach ein Hinweis,
   aus wessen Dateien gelesen wird.
2. **Öffentlicher Zugang** – Häkchen setzen, ein Passwort eintragen, speichern.
   Es erscheint ein Link mit Token. Dieser Link muss sich öffnen lassen
   (zeigt aktuell noch die Prüfseite, nicht den Player).
   Ohne Häkchen muss derselbe Link 404 liefern.
3. **Darstellung und Funktionen** – Werte speichern, Seite neu laden: Die Werte
   müssen erhalten bleiben.

### Wichtig zum Quellordner
Gespeichert wird nicht nur der Pfad, sondern auch, **wem** die Dateien gehören.
Beim öffentlichen Zugang gibt es keinen angemeldeten Nutzer, über den sich der
Ordner sonst auflösen ließe. Wer die Einstellungen speichert, legt damit fest,
aus wessen Dateien gelesen wird.

### Was noch nicht geht
Der Player selbst: Ordnerliste, Wiedergabe, Offline-Speicherung. Beides folgt
in Schritt 3, wenn die Controller portiert sind.

---

## Schritt 3a: Aufnahmen lesen und ausliefern

Neu sind die Endpunkte unter `/apps/audioarchive/api/`:

| Endpunkt | Zweck |
|---|---|
| `GET api/list?path=` | Inhalt eines Ordners als JSON, inkl. Dauer und ID3-Tags |
| `GET api/stream?path=` | Ausgabe einer Aufnahme, mit Range-Unterstützung |
| `POST api/public/login` | Passwort der öffentlichen Seite prüfen |
| `POST api/public/logout` | öffentliche Sitzung beenden |
| `GET api/public/status` | Zugangszustand abfragen |

### Wichtig: Die Sicherheitslücke ist geschlossen
Die öffentliche Seite fragt jetzt das Passwort ab. Zwei Punkte dabei:
- **Ohne gesetztes Passwort gibt es keinen Zugang** – sonst wäre ein
  aktivierter öffentlicher Zugang ohne Passwort für jeden offen, der den Link
  kennt.
- In der Sitzung wird der **Token** hinterlegt, nicht nur ein Ja/Nein. Wechselt
  der Token oder wird der Zugang abgeschaltet, verlieren bestehende Sitzungen
  sofort ihre Gültigkeit.

### Prüfen

**a) Als angemeldeter Nutzer:** `/apps/audioarchive/` öffnen. Unter „Aufnahmen"
muss der Inhalt des eingestellten Quellordners erscheinen. Ordner sind
anklickbar, Dateien haben einen Abspieler.

Dabei zu beachten:
- Stimmen die angezeigten Längen (z. B. `[11:19]`)?
- Erscheinen Künstler und Album bei Dateien mit ID3-Tags?
- Lässt sich **im Abspieler spulen**? Das prüft die Range-Unterstützung –
  ohne sie springt die Wiedergabe zurück an den Anfang oder startet nicht.

**b) Öffentlicher Zugang:** In den Einstellungen aktivieren, Passwort setzen,
Link in einem privaten Fenster öffnen. Es muss nach dem Passwort gefragt
werden. Mit falschem Passwort: Fehlermeldung. Mit richtigem: dieselbe Liste.

**c) Download-Schalter:** Bei ausgeschaltetem Schalter muss
`api/stream?path=...&download=1` mit 403 antworten.

### Nach dem Einspielen nicht vergessen
```bash
occ app:disable audioarchive && occ app:enable audioarchive
```
Sonst liefern die neuen Routen 404 (Nextcloud hält die Routen im
Zwischenspeicher).

---

## Schritt 3b: Oberfläche

Aus der Prüfseite ist die richtige App geworden. Übernommen aus der
eigenständigen Fassung:

- Explorer mit Breadcrumb über die echte Ordnerstruktur
- Schwebende Player-Leiste mit 15-Sekunden-Sprüngen, vor/zurück, Fortschritt
- Media Session: Titel und Steuerung auf dem Sperrbildschirm
- Laufender Titel in der Liste hervorgehoben, Equalizer-Symbol hält bei Pause an
- Farbsystem aus den Einstellungen (Akzent, Leisten, Grundton)
- Download-Knopf je Aufnahme, sofern freigegeben

### Was sich gegenüber der eigenständigen Fassung geändert hat
- Titel, Untertitel und Farben stehen bereits im Dokument; kein eigener Abruf
  mehr nötig, dadurch kein Umspringen beim Laden.
- Alle Adressen laufen über `js/config.js`, damit die übrigen Dateien nicht
  wissen müssen, unter welchem Pfad die App liegt.
- Der Abmelde-Knopf erscheint nur auf der öffentlichen Seite. Angemeldete
  Nextcloud-Nutzer melden sich über Nextcloud ab.

### Noch nicht enthalten
- **Offline-Wiedergabe.** Der Knopf „Offline verfügbar machen" speichert die
  Dateien zwar, aber der Service Worker liefert sie noch nicht aus – er ist
  seit dem CSP-Zwischenfall bewusst passiv. Kommt in Schritt 4. Bis dahin
  kann der Schalter in den Einstellungen aus bleiben.
- **Eigenes Hintergrundbild.** Der Upload fehlt in den Einstellungen; bis
  dahin wird der Verlauf aus dem Grundton gezeigt.

### Prüfen
Ordner öffnen, Aufnahme starten, spulen, nächster/vorheriger Titel, Bildschirm
sperren (läuft die Wiedergabe weiter, erscheint die Steuerung?), Zurück-Geste
(geht sie eine Ordnerebene zurück statt die App zu schließen?).

---

## Schritt 4: Offline-Betrieb

Der Service Worker ist wieder aktiv – aber gezielt:

| Anfrage | Verhalten |
|---|---|
| Seitenaufruf | Netz, bei Ausfall die zuletzt geladene Seite aus dem Speicher |
| `api/stream` | zuerst Offline-Speicher, sonst Netz |
| übrige `api/…` | immer Netz (zu veränderlich zum Speichern) |
| CSS, JS, Bilder | Netz, bei Ausfall aus dem Speicher |

### Byte-Bereiche
Audio wird vom Browser abschnittsweise angefordert, im Speicher liegt aber die
ganze Datei. Der Service Worker schneidet den angeforderten Bereich selbst
heraus. Alle Sonderformen sind geprüft: offener Anfang (`bytes=0-`), fester
Bereich, offenes Ende, Suffix (`bytes=-50`), Anforderung über das Dateiende
hinaus sowie ungültige Bereiche (Antwort 416).

### Offline-PIN
Angemeldete Nextcloud-Nutzer haben kein App-Passwort, und ihre Anmeldung lässt
sich ohne Verbindung nicht prüfen – das Kontopasswort darf dafür keinesfalls
lokal liegen. Deshalb vergeben sie beim **ersten** Speichern eines Ordners eine
eigene PIN. Gespeichert wird nur ein gesalzener Prüfwert. Sie schützt
ausschließlich den Zugriff auf die bereits heruntergeladenen Aufnahmen.

Auf der öffentlichen Seite bleibt es beim gemeinsamen Passwort.

### Vorausladen
Wieder eingeschaltet, aber nur wenn ein Service Worker die Seite tatsächlich
steuert – sonst würde der Hintergrund-Download nur Bandbreite kosten und die
laufende Wiedergabe ausbremsen.

### Prüfen
1. Ordner öffnen, „Offline verfügbar machen" – PIN vergeben, Fortschritt abwarten
2. Flugmodus einschalten, App neu starten
3. PIN eingeben → nur die gespeicherten Ordner erscheinen
4. Aufnahme abspielen **und spulen** – das prüft die Bereichs-Logik

### Nachtrag zu Schritt 4

**Offline-Ansicht als echter Ordnerbaum.** Gespeichert wird je Ordner unter
seinem vollen Pfad; die Zwischenebenen werden daraus abgeleitet. Liegt etwa
`2026_08/Teil 1` vor, zeigt die oberste Ebene `2026_08` und erst darin
`Teil 1` – statt alle gespeicherten Ordner flach nebeneinander.

**Künstler und Album offline.** Diese Angaben stehen nur im Verzeichnis, nicht
im Audio-Speicher. Musste das Verzeichnis aus dem Speicher rekonstruiert
werden, fehlten sie deshalb. Zwei Vorkehrungen:
- Übernahme aus den Schlüsseln der älteren Fassung (`gp_…`), damit ein
  bestehendes Verzeichnis nicht verloren geht
- Wird ein gespeicherter Ordner online geöffnet, frischt die App das
  hinterlegte Verzeichnis auf. Unvollständige Einträge heilen damit von selbst.

**Zur PIN:** Sie wird nur abgefragt, wenn noch gar keine Offline-Anmeldung
eingerichtet ist. Wer sich zuvor über die öffentliche Seite angemeldet hat,
dessen Prüfwert liegt bereits vor – dann erscheint keine Abfrage.

---

## Schritt 5a: Hintergrundbild

Der Administrator kann unter Einstellungen → Verwaltung → Audio Archive ein
Hintergrundbild hochladen (PNG, JPEG oder WebP, höchstens 8 MB). Ohne Bild
zeigt die App den Verlauf aus dem Grundton.

**Ablage im AppData-Bereich, nicht im App-Ordner.** Bei der Code-Signierung
für den App Store werden Prüfsummen aller Dateien im App-Ordner hinterlegt –
ein Upload dorthin würde die Integritätsprüfung bei jedem Speichern anschlagen
lassen.

**Typprüfung am Inhalt**, nicht am Dateinamen: Ein passender Name sagt nichts
darüber aus, was tatsächlich in der Datei steht.

Die Ausgabe unter `/apps/audioarchive/background` ist bewusst öffentlich
erreichbar – das Bild erscheint auch auf dem Anmelde-Bildschirm der
Freigabe-Seite, also bevor jemand angemeldet ist.

### Noch offen für den Store
- Mehrsprachigkeit (Englisch ist Pflicht, Oberfläche ist derzeit deutsch)
- Bildschirmfotos und Beschreibung
- Öffentliches Repository, Zertifikat, signierte Veröffentlichung

## Beta-Hinweis

In den Einstellungen unter „Beta-Hinweis" einschaltbar. Zeigt dann:
- ein „Beta"-Zeichen neben dem Titel in der Kopfzeile
- einen Hinweisstreifen über dem Pfad mit frei formuliertem Text

Der Link wird nur mit seiner **Beschriftung** angezeigt, nicht mit der vollen
Adresse – so bleibt der Hinweis auch auf dem Telefon kurz. Erlaubt sind nur
`http://` und `https://`; ohne diese Prüfung ließe sich dort `javascript:`
hinterlegen, und der Hinweis erscheint allen Nutzern, auch denen der
öffentlichen Seite. Text und Beschriftung werden als reiner Text eingesetzt,
nie als Markup.

Der Streifen erscheint auf beiden Zugangswegen, aber nicht auf dem
Anmelde-Bildschirm.

---

## 0.8.0: Innerhalb von Nextcloud mit Kopfleiste

Wer die App über das Nextcloud-Menü öffnet, bleibt jetzt in Nextcloud: Die
Kopfleiste (Apps, Suche, Benachrichtigungen, Konto) bleibt stehen, der Player
füllt den Inhaltsbereich darunter.

| Adresse | Darstellung | Wofür |
|---|---|---|
| `/apps/audioarchive/` | mit Nextcloud-Leiste | Menü-Eintrag, angemeldete Nutzer |
| `/apps/audioarchive/app` | ohne Leiste | installierte App (angemeldet) |
| `/apps/audioarchive/s/<token>` | ohne Leiste | geteilter Link, unverändert |

### Warum zwei Fassungen für angemeldete Nutzer?
Auf Seiten mit Leiste bindet Nextcloud sein eigenes Manifest ein. Von dort aus
würde der Browser Nextcloud installieren, nicht den Player. Deshalb zeigt die
eingebettete Seite oben rechts **„App installieren"**. Der Knopf führt zur
Fassung ohne Leiste, und dort bietet der Browser die Installation an. Auf
dieser Seite erscheint derselbe Knopf, sobald der Browser die Installation
direkt anbietet (Chrome, Edge, Android). Auf dem iPhone: Teilen → „Zum
Home-Bildschirm".

Bereits installierte Apps starten noch unter der alten Adresse. Sie werden
automatisch auf die Fassung ohne Leiste umgeleitet. Die Kennung der App
(`id` im Manifest) bleibt gleich, also entsteht keine zweite Kachel.

### Abschirmung gegen Nextclouds Stile
Alle Regeln aus `css/style.css` gelten nur innerhalb von `#audioarchive`.
Nextclouds Vorgaben für Knöpfe, Eingabefelder und Überschriften werden dort
zurückgesetzt (`all: revert`). Schriftgrößen beziehen sich auf `--aa-rem`,
weil Nextcloud die Grundschrift auf 15px setzt. So sieht der Player
eingebettet genauso aus wie eigenständig.

### Nebenbei behoben
- Das `<audio>`-Element stand doppelt im Dokument (gleiche ID).
- Der Abmelde-Knopf blieb bei angemeldeten Nutzern unter Umständen sichtbar,
  weil `.icon-btn` das `hidden`-Attribut überstimmte.

### Prüfen
1. Über das Nextcloud-Menü öffnen: Die Leiste bleibt, der Player darunter
   scrollt, die Player-Leiste steht unten im Inhaltsbereich.
2. Menüs der Nextcloud-Leiste (Konto, Benachrichtigungen) öffnen: Sie müssen
   **über** dem Player liegen.
3. „App installieren": Die Seite ohne Leiste öffnet sich, und der Browser
   bietet die Installation an.
4. Eine bereits installierte App starten: Sie muss ohne Leiste erscheinen.
5. Geteilten Link im privaten Fenster öffnen: keine Leiste, wie bisher.
6. Offline: Die installierte App startet weiterhin ohne Verbindung.

Nach dem Einspielen den Container neu starten, weil sich PHP-Dateien geändert
haben. Weil `routes.php` und `info.xml` geändert sind, die App außerdem aus-
und wieder einschalten.

---

## 0.9.0: Gestaltung „Eigene" oder „Nextcloud"

Einstellungen → Verwaltung → Audio Archive → Darstellung → **Gestaltung**.

| Gestaltung | Wirkung |
|---|---|
| Eigene (Vorgabe) | wie bisher: eigene Farben, Hintergrundbild, Glas-Design |
| Nextcloud | Farben, Hintergrund und Schrift von Nextcloud, Hell/Dunkel automatisch |

Die Einstellung gilt überall: innerhalb von Nextcloud, für die installierte
App und für den geteilten Link. Der geteilte Link bleibt dabei ohne
Nextcloud-Kopfleiste. Bei „Nextcloud" werden die eigenen Farben und das
Hintergrundbild abgeblendet angezeigt, bleiben aber gespeichert, sodass ein
Zurückwechseln nichts verliert.

### So sieht die Nextcloud-Gestaltung aus
- Ruhige Hauptfläche statt Glas. Einträge sehen aus wie in Nextclouds
  Navigation, der laufende Titel ist in der hellen Hauptfarbe hinterlegt.
- Die Knöpfe folgen Nextclouds Stil, der Abspielknopf ist in der Hauptfarbe.
- Die Player-Leiste schwebt wie Nextclouds Menüs: halbdurchsichtig, mit
  Unschärfe.
- Der Anmelde-Bildschirm des geteilten Links zeigt Nextclouds
  Hintergrundbild, wie Nextclouds eigene Anmeldeseite.
- Ohne Leiste auf breiten Bildschirmen: Das Hintergrundbild rahmt die
  Hauptfläche ein, wie innerhalb von Nextcloud.

### Woher die Farben kommen
Innerhalb von Nextcloud stehen Nextclouds CSS-Variablen ohnehin auf der
Seite, und zwar passend zum Design, das der jeweilige Nutzer gewählt hat. Die
Seiten ohne Leiste binden sie selbst ein, über denselben öffentlichen
Endpunkt der Theming-App, den Nextcloud auf seinen Anmeldeseiten nutzt:
`theme/default.css` immer, `theme/dark.css` bei dunklem Gerät. Der Service
Worker speichert diese Dateien mit, damit die App auch offline gestaltet
bleibt. Ist die Theming-App abgeschaltet, gelten Ersatzwerte (Nextclouds
helles Standard-Design).

Statusleiste und Manifest der installierten App nehmen bei
Nextcloud-Gestaltung Nextclouds Hauptfarbe.

### Prüfen
1. Gestaltung auf „Nextcloud" stellen und speichern.
2. Die App in Nextcloud öffnen: Farben wie Nextcloud, im persönlichen Design
   auf „Dunkel" umstellen, dann muss der Player mitwechseln.
3. Den geteilten Link im privaten Fenster öffnen: Der Anmelde-Bildschirm
   zeigt das Nextcloud-Hintergrundbild, danach die helle oder dunkle Liste
   passend zur Geräte-Einstellung.
4. Zurück auf „Eigene": wieder das bisherige Design mit den alten Farben.

Da sich PHP-Dateien geändert haben, den Container neu starten.

---

## 0.10.0: Persönliche Darstellung, flexibles Hintergrundbild

### Nutzer wählen selbst
Angemeldete Nutzer öffnen über das **Zahnrad** oben rechts ihre persönliche
Darstellung:
- **Gestaltung:** Vorgabe des Administrators, Eigene oder Nextcloud
  (Hell/Dunkel automatisch)
- **Hintergrundbild:** eigenes Bild hochladen oder entfernen

Das gilt nur für die eigene Ansicht, andere Nutzer und der öffentliche Link
bleiben unberührt. Der Administrator kann es unter „Nutzer dürfen
Gestaltung und Hintergrundbild selbst wählen" abschalten.

### Welches Hintergrundbild gilt
| Ebene | gilt |
|---|---|
| Nutzer-Bild | für diesen Nutzer, in **beiden** Gestaltungen |
| Administrator-Bild | bei eigener Gestaltung immer, bei Nextcloud-Gestaltung nur mit Häkchen „auch bei Nextcloud-Gestaltung" |
| kein Bild | Verlauf aus dem Grundton bzw. Nextclouds Hintergrund |

Bei Nextcloud-Gestaltung mit Bild liegt das Bild hinter allem, und die Liste
steht auf einer ruhigen Fläche.

### Wichtige Fehlerbehebung: Service Worker unter Nextcloud 34
Seit Nextcloud 34 enthält die Sicherheitsrichtlinie für Skripte nur noch das
Nonce, kein `'self'` mehr. Ohne eigene `worker-src`-Angabe verweigerte der
Browser deshalb die Registrierung des Service Workers, und zwar ohne
sichtbare Fehlermeldung. Folgen: keine Offline-Wiedergabe, kein Vorausladen,
keine Installation als App. Behoben durch `worker-src 'self'`. Gefunden an
einer echten Nextcloud 34.0.3 in der Testumgebung.

### Weitere Änderungen
- Autor: Henoch Minich
- Hintergrundbilder werden mit dem richtigen Typ ausgeliefert (bisher
  `application/octet-stream`)
- Überbleibsel der eigenständigen Fassung entfernt: Die Eingabe „admin" im
  Passwortfeld führte auf eine nicht mehr existierende Seite.

Nach dem Einspielen: Container neu starten. Nextcloud meldet wegen der neuen
Version ein Update. Bestätigen (oder `occ upgrade`).

---

## 0.11.0: Ordnerbaum in der Seitenleiste

Angemeldete Nutzer sehen links einen aufklappbaren Ordnerbaum mit zwei
Bereichen:

| Bereich | Inhalt |
|---|---|
| **Gemeinsame Aufnahmen** | der vom Administrator eingestellte Quellordner (nur wenn eingerichtet) |
| **Meine Dateien** | die eigenen Nextcloud-Dateien mit **allen** Ordnern, auch den mit einem geteilten |

- Unterordner werden erst beim Aufklappen geladen, auch sehr große
  Dateibestände bremsen deshalb nicht.
- Der geöffnete Ordner ist im Baum markiert. Wer über die Liste tiefer geht,
  sieht den Baum automatisch mitlaufen.
- Auf schmalen Bildschirmen (unter 1024 px) klappt der Baum über das
  Menü-Symbol oben links als Seitenmenü auf und schließt sich nach der Wahl
  eines Ordners.
- Ohne Verbindung zeigt der Baum nur die offline gespeicherten Ordner.
- Der öffentliche Link hat keinen Baum und bleibt wie bisher.

### Eigene Dateien
- In „Meine Dateien" werden Ordner nicht gezählt (keine „N Aufnahmen"): Das
  hieße, den kompletten Dateibestand bei jedem Öffnen zu durchsuchen.
- Eigene Aufnahmen darf man immer herunterladen, unabhängig vom Schalter des
  Administrators.
- Wie bisher werden mp3-Dateien angezeigt.

### Technik
- Neuer Parameter `source=home` an `api/list` und `api/stream`, neuer
  Endpunkt `api/tree` (nur Unterordner).
- Für den gemeinsamen Ordner bleiben alle Adressen **unverändert**. Bereits
  offline gespeicherte Aufnahmen bleiben dadurch gültig.
- Das Offline-Verzeichnis trennt die Quellen (`@@home:`-Vorsilbe für eigene
  Dateien).
- Mit Baum scrollen Baum und Liste jeweils für sich, die Kopfzeile bleibt
  stehen.

---

## 0.12.0: Ordner teilen – Freigaben durch Nutzer

Jeder angemeldete Nutzer kann einen Ordner **samt Unterordnern** über einen
eigenen Link teilen. Das geht mit Ordnern aus „Meine Dateien" und aus
„Gemeinsame Aufnahmen".

**So geht's:** Ordner öffnen → „Diesen Ordner teilen" → „Neue Freigabe". Alle
eigenen Freigaben stehen im Ordnerbaum unter **„Meine Freigaben"**. Ein Klick
öffnet den Ordner mit der Freigabe zum Bearbeiten.

### Einstellungen je Freigabe
| Bereich | Einstellungen |
|---|---|
| Zugang | Passwort (**optional**), Ablaufdatum (optional, gilt bis einschließlich dieses Tages) |
| Funktionen | Offline speichern, Herunterladen als Datei |
| Aussehen | Titel (leer = Ordnername), Zusatzzeile, Gestaltung (Vorgabe/Eigene/Nextcloud), eigene Farben, eigenes Hintergrundbild |
| Beta-Hinweis | Zeichen, Text, Link, Beschriftung |

Ohne Passwort öffnet der Link direkt die Aufnahmen, auch offline. Mit
Passwort wird es wie beim bisherigen Link abgefragt, mit Brute-Force-Schutz.

### Verwaltung
Einstellungen → Verwaltung → Audio Archive → **Freigaben durch Nutzer**:
- Schalter, ob Nutzer Freigaben anlegen dürfen (Vorgabe: ja). Abschalten
  sperrt nur neue Freigaben, bestehende bleiben gültig.
- Übersicht aller Freigaben (Ordner, Ersteller, Passwort, Ablauf) mit
  **Löschen**

Bearbeiten und löschen darf nur, wer die Freigabe angelegt hat, dazu
Administratoren. Fremde Freigaben sind für andere Nutzer unsichtbar.

### Technik
- **Neue Datenbanktabelle** `audioarchive_shares`. Nextcloud meldet nach dem
  Einspielen ein Update, das die Tabelle anlegt: bestätigen, oder
  `occ upgrade`.
- Der Ordner wird über seine **Datei-ID** gespeichert, ein Umbenennen oder
  Verschieben bricht den Link also nicht.
- Seite einer Freigabe: `/apps/audioarchive/s/<token>`, wie der
  Administrator-Link. Alle Abrufe tragen `s=<token>`. Der Administrator-Link
  bleibt unverändert, auch seine offline gespeicherten Aufnahmen.
- Offline getrennt je Freigabe: eigener Bereich im Verzeichnis, eigener
  Passwort-Prüfwert.
- Geprüft: kein Ausbrechen aus dem freigegebenen Ordner (`..` → 404),
  abgelaufene oder gelöschte Freigaben → 404, Download nur wenn erlaubt,
  schreibende Aufrufe nur mit Anfrage-Token.

Nach dem Einspielen den Container neu starten und das Update bestätigen.

---

## 0.12.1: Neues App-Symbol

Weißes Mikrofon auf blauem Grund (vom Nutzer gewählt).

| Datei | Verwendung |
|---|---|
| `img/icon-192.png`, `img/icon-512.png` | installierte App, Favicon, Sperrbildschirm (abgerundetes Quadrat) |
| `img/icon-maskable-512.png` | Android-Kachel. Vollflächig, das System schneidet selbst zu. Das Mikrofon liegt in der sicheren Zone. |
| `img/apple-touch-icon.png` | iPhone/iPad-Homebildschirm (vollflächig, iOS rundet selbst) |
| `img/app.svg` | Nextcloud-Kopfleiste und App-Menü (weiße Linien-Grafik) |
| `img/app-dark.svg` | Einstellungen → Verwaltung (dunkle Variante) |

Bereits installierte Apps übernehmen das neue Symbol, sobald der Browser das
Manifest neu einliest. Das kann bis zu einem Tag dauern, auf dem iPhone ist
eine Neuinstallation nötig.

---

## 0.13.0: Wunschnamen, persönliche Oberfläche, Teilen mit Nextcloud-Nutzern

### Links mit Wunschnamen
Statt einer Zufallsadresse lässt sich ein eigener Name vergeben:
`/apps/audioarchive/s/konzert-abend`.

- Bei jedem Link eines Nutzers („Neuer Link" bzw. „Bearbeiten") und beim
  öffentlichen Link des Administrators (Einstellungen → Verwaltung).
- Erlaubt: a–z, Ziffern, Bindestrich, 3 bis 64 Zeichen. Eingaben werden
  umgewandelt: „Konzert Abend Über" → `konzert-abend-ueber`.
- Groß-/Kleinschreibung in der Adresse spielt keine Rolle.
- Jeder Name nur einmal, auch nicht gleich dem Administrator-Link.
- Feld leeren = wieder eine zufällige Adresse.
- **Ändern macht den alten Link ungültig** (auch in installierten Apps
  und für offline Gespeichertes dieses Links).
- Wunschnamen sind leichter zu erraten. Aufrufe unbekannter Adressen werden
  deshalb über Nextclouds Brute-Force-Schutz gedrosselt. Für private
  Inhalte ein Passwort setzen.

### Alle Oberflächen-Einstellungen persönlich
Das Zahnrad bietet jetzt alles, was der Administrator für die Oberfläche
einstellt: Gestaltung, **Titel, Zusatzzeile, die drei Farben** und
Hintergrundbild. Leere Felder = Vorgabe des Administrators. Gilt nur für die
eigene Ansicht (auch Titel und Leistenfarbe der installierten App). Der
Schalter des Administrators „Nutzer dürfen … selbst wählen" sperrt weiterhin
alles.

### Beta-Hinweis nur durch den Administrator
Aus den Freigaben entfernt. Ist er in der Verwaltung eingeschaltet, erscheint
er **überall**: in der App, auf dem Administrator-Link und auf allen Links der
Nutzer. Alte Beta-Werte in bestehenden Freigaben werden ignoriert.

### Ordner mit Nextcloud-Nutzern und -Gruppen teilen
„Diesen Ordner teilen" hat zwei Bereiche:

| Bereich | Wirkung |
|---|---|
| **Mit Personen und Gruppen** | Suche über Nextcloud (beachtet dessen Einstellungen zum Teilen). Die Personen sehen den Ordner im Ordnerbaum unter **„Mit mir geteilt"** – nur in dieser App, nicht in der Dateien-App. Weiterteilen können sie nicht. |
| **Öffentliche Links** | wie bisher, jetzt mit Wunschnamen |

Beide Arten haben Ablaufdatum, Funktionen (Offline/Herunterladen) und ein
eigenes Aussehen (Titel, Zusatzzeile, Gestaltung, Farben, Hintergrundbild).

### Aussehen beim Empfänger: er entscheidet
Öffnet der Empfänger einen mit ihm geteilten Ordner, erscheint darüber
„Geteilt von …" und das Häkchen **„Aussehen der Freigabe verwenden"**
(Vorgabe: an). Gespeichert je Freigabe und Nutzer. Felder, die der Teilende
leer lässt, übernehmen die eigene Darstellung des Empfängers. Der Wechsel
geschieht ohne Neuladen; Wiedergabe und Ordnerbaum bleiben erhalten. Beim
Verlassen des Ordners gilt wieder die eigene Ansicht.

Offline: Mit mir geteilte Ordner lassen sich wie andere speichern (eigener
Bereich im Verzeichnis, `@@in:<id>:`).

### Technik
- Datenbank: Spalte `kind` in `audioarchive_shares` (`link`/`internal`,
  bestehende Zeilen = `link`) und neue Tabelle `audioarchive_share_members`.
  **Nextcloud meldet ein Update – bestätigen oder `occ upgrade`.**
- Neue Quelle `in:<id>` für `api/list`, `api/tree`, `api/stream`; Zugriff
  nur für Empfänger (direkt oder über eine Gruppe) und den Ersteller.
- Interne Freigaben sind über keinen öffentlichen Weg erreichbar (Link-Seite,
  Anmeldung, Bild, Manifest suchen ausschließlich `kind = link`).
- Neue Endpunkte: `GET api/incoming`, `POST api/incoming/{id}/design`,
  `GET api/members/search`, `GET background/incoming/{id}`.

### Prüfen
1. Update bestätigen, Container neu starten.
2. Ordner teilen → „Neuer Link" mit Wunschnamen → Link im privaten Fenster
   öffnen, auch mit Großbuchstaben in der Adresse.
3. Ordner mit einem zweiten Nutzer teilen, Gestaltung „Nextcloud" wählen. Als
   zweiter Nutzer: „Mit mir geteilt" → Ordner öffnen → Aussehen wechselt;
   Häkchen abwählen → eigenes Aussehen; zurück zu „Meine Dateien" → eigenes.
4. Empfänger aus der Freigabe entfernen → beim Empfänger verschwindet der
   Ordner (nach Neuladen), direkter Aufruf liefert „nicht mehr geteilt".
5. Zahnrad → Titel und Farben ändern → Übernehmen.
6. Beta in der Verwaltung einschalten → erscheint auch auf Links der Nutzer.

---

## 0.14.0: Cover und Vollbild-Player

### Cover
Die Player-Leiste zeigt links das Cover des laufenden Titels. Woher es kommt:

1. das in der mp3 **eingebettete Bild** (ID3v2.2/2.3/2.4; bei mehreren
   gewinnt die Vorderseite)
2. sonst ein **Bild im Ordner**: `cover`, `folder`, `front`, `album` oder
   `albumart` mit Endung `.jpg`, `.jpeg`, `.png` oder `.webp`
   (Groß-/Kleinschreibung egal)
3. sonst dasselbe in den **übergeordneten Ordnern** – ein Bild reicht also
   für eine ganze Reihe mit Unterordnern. Gesucht wird nie oberhalb der
   Wurzel: Bei einer Freigabe erscheint kein Bild aus nicht geteilten Ordnern.
4. ohne Cover: das **App-Symbol**

Das Cover erscheint auch auf dem Sperrbildschirm (Media Session). Beim
Offline-Speichern eines Ordners werden die Cover mitgespeichert.

### Vollbild-Player
Das Symbol rechts in der Leiste (oder ein Tipp aufs Cover) öffnet den
Player im Vollbild: großes Cover oben, darunter Titel, Fortschritt und
Steuerung, dahinter das Cover unscharf. Schließen über den Pfeil oben links,
die Zurück-Geste bzw. Zurück-Taste oder Esc. Die Wiedergabe läuft dabei
ununterbrochen weiter. Im Querformat auf dem Telefon steht das Cover links.

### Technik
- Neuer Endpunkt `GET api/cover?path=…` (gleiche Zugangsprüfung wie
  `api/stream`, also auch für Links und mit mir geteilte Ordner).
- Die Ordnerliste meldet je Aufnahme `cover` (Versionskennung, `null` = kein
  Cover). Das Bild selbst wird nur beim Abruf gelesen; beim Auflisten liest
  der Server nur die Frame-Köpfe des ID3-Tags.
- Der Zwischenspeicher der Metadaten hat einen neuen Schlüssel (`v2-`) –
  beim ersten Öffnen eines Ordners werden die Angaben einmal neu gelesen.

### Prüfen
Nach dem Einspielen Container neu starten und App aus-/einschalten (neue
Route). Einen Ordner mit `cover.jpg` und eine mp3 mit eingebettetem Bild
abspielen, Vollbild öffnen und per Zurück-Geste schließen, Sperrbildschirm
ansehen.

---

## 0.15.0: Wiederholen, nächster Ordner, Angaben zur Aufnahme

### Wiederholen – ein Knopf, vier Stufen
In der Player-Leiste (und beschriftet im Vollbild). Jeder Tipp schaltet weiter:

| Stufe | Am Ende des Ordners |
|---|---|
| Wiederholen aus (Vorgabe) | Wiedergabe endet |
| **Danach nächster Ordner** | weiter mit dem nächsten Ordner, der Aufnahmen enthält |
| **Ordner wiederholen** | der Ordner beginnt von vorn |
| **Titel wiederholen** | der Titel läuft endlos (ohne Lücke) |

Die Wahl merkt sich jedes Gerät. „Nächster" am letzten Titel verhält sich
passend zur Stufe.

### Nächster Ordner = Baum-Reihenfolge
Wie ein Inhaltsverzeichnis: zuerst die Unterordner, dann der Ordner daneben,
am Ende einer Ebene eine Ebene höher. Beispiel:
`2026_08` → `2026_08/Teil 1` → `2026_09` → `2026_10/Teil`. Ordner ohne
Aufnahmen werden übersprungen, ihre Unterordner aber durchsucht. Nie
außerhalb der Quelle (bei Links und geteilten Ordnern nur innerhalb der
Freigabe). Zeigt die Liste gerade den fertigen Ordner, wandert sie mit.
Ohne Verbindung geht es durch die offline gespeicherten Ordner.

### Angaben zur Aufnahme
Im Vollbild-Player der Knopf **„Angaben"** – klappt unter der Steuerung auf:
- Aufnahme: Titel, Künstler, Album, Albumkünstler, Jahr, Genre, Titelnummer,
  CD, Komponist, Kommentar
- Wiedergabe: Dauer, Bitrate (bei variabler der Mittelwert), Abtastrate,
  Mono/Stereo, Format
- Datei: Name, Ordner, Größe, Änderungsdatum

Nur vorhandene Angaben erscheinen. Ohne Verbindung bleibt es bei den
Grundangaben aus der Ordnerliste.

### Technik
- Neue Endpunkte `GET api/info` und `GET api/next` (gleiche Zugangsprüfung
  wie die Ordnerliste).
- Tag-Leser erweitert: TPE2, TYER/TDRC, TCON (auch „(17)"-Verweise auf die
  ID3v1-Genres), TRCK, TPOS, TCOM, COMM und TXXX „comment" (so schreibt ffmpeg
  Kommentare), Rückfall auf ID3v1.1.
- Die Suche nach dem nächsten Ordner sieht höchstens 3000 Ordner an.

Nach dem Einspielen: Container neu starten, App aus-/einschalten (neue Routen).

---

## 0.15.1: Prüfung in fünf Durchgängen – Korrekturen

Geprüft an echter Nextcloud 34.0.3 mit Chromium: Syntax und Linter, alle
Symbole und Bilder, Ein-/Ausblenden aller Elemente je Zugang, Layout auf
sieben Bildschirmgrößen in beiden Gestaltungen, alle Funktionen samt
Sperrbildschirm (Media Session nachgebildet) und Offline-Betrieb.

### Behoben
- **Spulen in gespeicherten/vorgeladenen Aufnahmen brach ab.** Beim Spulen
  (v. a. ans Ende) meldete Chromium „data source error", die Wiedergabe blieb
  stehen – etwa jedes zweite Mal reproduzierbar. Der Service Worker lud dazu
  bei jedem Sprung die GANZE Datei in den Arbeitsspeicher; jetzt schneidet er
  per Blob aus, ohne Kopie. Zusätzlich setzt der Player nach einem Abriss
  (auch Funkloch, Netzwechsel) die Wiedergabe an derselben Stelle fort,
  höchstens dreimal je Titel.
- **Vollbild-Player auf kleinen Telefonen** (z. B. 320×568): Das Cover
  schob sich unter die Kopfzeile, die Steuerung rutschte aus dem Bild. Die
  Cover-Größe richtet sich jetzt nach der verfügbaren Höhe.
- **Vollbild im Querformat**: Die Steuerung landete unter dem Cover statt
  rechts daneben.
- **Abmelde-Knopf bei Links ohne Passwort** ausgeblendet (dort gibt es
  nichts abzumelden).
- **Seitenmenü auf dem Telefon**: geschlossen nicht mehr per Tab-Taste bzw.
  Bildschirmleser erreichbar.

### Sperrbildschirm und Benachrichtigung
Registriert werden: Wiedergabe, Pause, Stopp, Titel vor/zurück,
**15 s zurück/vor** und **Spulen über den Fortschrittsbalken** (seekto). Die
Position wird bei jedem Sprung sofort gemeldet, damit der Balken stimmt.
- Jede Aktion einzeln abgesichert: Ältere Browser, die eine Aktion nicht
  kennen, werfen beim Registrieren – vorher brach das alle folgenden
  Aktionen und sogar den Titelwechsel ab.
- Positionsangaben werden auf 0…Dauer begrenzt (sonst verwirft der Browser
  sie, und der Balken fehlt).
- „Danach nächster Ordner": Der nächste Ordner wird schon während des
  letzten Titels gesucht, damit es auf dem Sperrbildschirm ohne Pause
  weitergeht.

Hinweis zu iPhone/iPad: iOS zeigt nur EIN Knopfpaar und nimmt dabei
Titel vor/zurück. Gespult wird dort über den Balken; Android zeigt in der
aufgeklappten Benachrichtigung zusätzlich die 15-Sekunden-Knöpfe.

---

## 0.15.2: Versionsanzeige

Die installierte Fassung steht jetzt an drei Stellen:
- **Einstellungen → Verwaltung → Audio Archive:** neben der Überschrift
- **In der App, am Ende jeder Ordnerliste:** dezent „Audio Archive ·
  Version …“ – für alle, auch Gäste über einen Link
- **Zahnrad (Darstellung):** unten im Bereich

Die Nummer kommt aus der `info.xml` der installierten App (über Nextclouds
`IAppManager`). Offline gestartet zeigt die App die Fassung, die gerade
tatsächlich läuft – bei Rückfragen („welche Version hast du?“) genau die
richtige Angabe.

---

## 0.15.3: Kleine Bildschirme

Auf kleinen Telefonen (etwa 340 × 600 Punkte) blieben neben Kopfzeile und
Player-Leiste nur ein bis zwei Einträge der Liste sichtbar.

- **Player-Leiste kompakter:** Die Zeile unter dem Titel (Interpret ·
  Album) ist einzeilig und wird abgekürzt, statt auf bis zu sechs Zeilen
  umzubrechen. Kleinere Knöpfe und Abstände. Die Leiste ist dadurch etwa
  ein Drittel niedriger. Vollständig steht alles weiter im Vollbild-Player.
- **Kopfzeile scrollt mit:** Auf Telefonen bleibt der Titel samt Untertitel nicht
  mehr fest oben stehen, sondern scrollt mit der Liste weg. Der Untertitel bleibt
  vollständig sichtbar, sobald man nach oben scrollt. Mit Ordnerbaum
  scrollt dafür die ganze Seite; das Menü (☰) ist oben erreichbar.
- **Telefon quer:** Steuerung neben dem Titel, Fortschritt darunter – die
  Leiste ist dort nur noch gut halb so hoch.

Tablets und Desktop bleiben unverändert.

---

## 0.15.4: Laufschrift, Kopfzeile bleibt, „App installieren“ wieder da

- **Laufschrift:** Passen Titel oder die Zeile darunter (Interpret · Album)
  nicht in die Leiste, wandert der Text langsam hin und her – mit kurzer
  Pause an Anfang und Ende. Ist auf dem Gerät „Bewegung reduzieren“
  eingeschaltet, wird stattdessen mit „…“ abgekürzt.
- **Kopfzeile bleibt oben stehen** (das Wegscrollen aus 0.15.3 ist wieder
  entfernt). Die kompakte Player-Leiste bleibt.
- **Knopf „App installieren“** erscheint im Browser jetzt immer (außer in
  der installierten App selbst). Bietet der Browser die Installation nicht
  von sich aus an – etwa weil sie schon einmal abgelehnt wurde oder die App
  schon installiert ist, in Firefox und Safari grundsätzlich –, erklärt der
  Knopf, wo die Installation im Browsermenü zu finden ist.

---

## 0.15.5: Knopf „App installieren" wieder wie in 0.15.3

Der immer sichtbare Knopf aus 0.15.4 ist wieder entfernt. Er erscheint wie
zuvor nur, wenn der Browser die Installation selbst anbietet. Laufschrift
und feststehende Kopfzeile aus 0.15.4 bleiben.

---

## 0.15.6: Benachrichtigung auf älteren Android-Geräten

- **Blinkendes Symbol behoben:** Die App meldete dem System alle 5 Sekunden
  die Wiedergabeposition. Android baut die Benachrichtigung dabei jedes Mal
  samt Bild neu auf – auf älteren Geräten blinkte das Symbol. Jetzt wird
  nur noch gemeldet, wenn die Position wirklich abweicht (Sprung, Pause,
  Nachladen).
- **Pause über Kopfhörer:** Reißt die Verbindung während einer Pause ab,
  lädt die App die Aufnahme erst beim nächsten Abspielen neu. Vorher wurde
  sofort neu geladen – dabei verschwand die Benachrichtigung, und die
  Wiedergabe startete ungewollt von selbst weiter.

---

## 0.16.0: App-Symbol in der Leistenfarbe

Das Mikrofon-Symbol hat jetzt überall den Hintergrund in der Farbe der
Player-Leiste – blaue Leiste, blaues Symbol; gelbe Leiste, gelbes Symbol.
Das Mikrofon ist weiß, auf hellen Farben (etwa Gelb oder Weiß) schwarz.

- **Wo:** Symbol der installierten App (Startbildschirm), Browser-Tab,
  Player-Leiste und Vollbild-Player bei Aufnahmen ohne eigenes Cover,
  Benachrichtigung und Sperrbildschirm.
- **Welche Farbe:** die der jeweiligen Ansicht – Freigabe-Link mit seinen
  Farben, Administrator-Link mit den Farben aus der Verwaltung, angemeldete
  Nutzer mit ihrer persönlichen Darstellung. Bei Nextcloud-Gestaltung
  Nextclouds Hauptfarbe.
- **Bereits installierte Apps:** Android übernimmt das neue Symbol erst,
  wenn Chrome das Manifest wieder prüft (meist innerhalb eines Tages,
  manchmal mit Rückfrage). Auf iPhone/iPad bleibt das alte Symbol, bis die
  App neu zum Home-Bildschirm hinzugefügt wird.
- Die Symbole erzeugt der Server aus dem mitgelieferten Bild und hält sie
  im Zwischenspeicher. Dafür wird PHP-GD genutzt (bei Nextcloud ohnehin
  Pflicht); fehlt es, bleibt das blaue Symbol.

---

## 0.16.1: Keine Obergrenze für die Nextcloud-Version

Bisher war in der App Nextcloud 34 als höchste Version eingetragen. Nach
dem Update auf Nextcloud 35 hat Nextcloud die App deshalb abgeschaltet.
Jetzt steht dort 99 – die App lässt sich damit auch nach künftigen
Nextcloud-Updates weiter einschalten. (Ob sie mit einer neuen Version
tatsächlich fehlerfrei läuft, ist damit nicht gesagt; bei Problemen nach
einem Update bitte melden.)

---

## 0.17.0: Vier Gestaltungen

Jeder angemeldete Nutzer wählt über das Zahnrad eine von vier Gestaltungen
(oder „Vorgabe“ = wie vom Administrator eingestellt). Die Auswahl zeigt
kleine Vorschaubilder, und die Seite übernimmt jede Änderung sofort als
Vorschau; gespeichert wird mit „Übernehmen“, „Schließen“ nimmt die
Vorschau zurück.

- **Klassisch** – Nextcloud-Design (bisher „Nextcloud“): Farben,
  Hintergrund und Schrift von Nextcloud, Hell/Dunkel automatisch.
- **Modern** – der runde Glas-Look (bisher „Eigene Gestaltung“). Farben
  frei wählbar, dazu zehn fertige Farbvorlagen.
- **Vom Administrator** – eine vom Administrator frei gestaltete Fassung.
  Nur wählbar, wenn er sie unter Einstellungen → Verwaltung → Audio Archive
  anbietet. Ändert er sie, sehen alle, die sie gewählt haben, die Änderung
  automatisch. Nimmt er das Angebot zurück, gilt dort wieder die Vorgabe.
- **Benutzerdefiniert** – alles selbst einstellen:
  - Farben: Akzent, Leisten, Listen & Karten, Hintergrund; Schriftfarben
    automatisch (nach Kontrast) oder selbst gewählt
  - Form & Glas: Grundstil (Modern mit Glas oder flach wie Nextcloud),
    Ecken von eckig bis sehr rund, Unschärfe (Blur), Deckkraft von Leisten
    und Listen, Schatten
  - Schrift & Abstände: Schrift für Überschriften und Text (5 Arten),
    Schriftgröße, Abstände (kompakt/normal/großzügig)
  - Hintergrund: Farbverlauf oder einfarbig, Abdunkeln eines Bildes
  - Sieben Vorlagen als Ausgangspunkt (Modern, Flach & klar, Eckig,
    Weich & rund, Dunkel, Papier, Kompakt) und die Farbvorlagen

**Freigaben** (Links und interne) haben dieselben vier Gestaltungen samt
Editor, „Vorgabe“ bedeutet dort wie bisher: Administrator bzw. beim
Empfänger dessen eigene Ansicht.

**Verwaltung:** Die Vorgabe für alle ist jetzt Klassisch, Modern oder
„Vom Administrator“ (auch für den Administrator-Link). Darunter die
Farbvorlagen für Modern und der Editor für die eigene Gestaltung mit
Schalter „Anbieten“.

**Bestehende Einstellungen bleiben gültig:** „Eigene Gestaltung“ ist jetzt
„Modern“, „Nextcloud“ ist „Klassisch“ – mit denselben Farben und Bildern.

**Einspielen:** PHP-Dateien geändert → Container neu starten. Keine
Datenbankänderung.

---

## 0.17.1: Lesbare laufende Zeile

Die Zeile des gerade laufenden Titels war zu 55 % durchsichtig. Über
einem dunklen Hintergrundbild wurde sie grau, und der Titel in der
Akzentfarbe war kaum zu lesen. Jetzt:

- Die Zeile ist fast deckend und nur leicht in der Akzentfarbe getönt.
- Der Titel steht fett in der normalen Schriftfarbe.
- Wo die Akzentfarbe als Schrift erscheint („Läuft gerade“, Pfad,
  Knöpfe), wird sie so weit abgedunkelt (auf dunklen Flächen aufgehellt),
  dass sie mindestens 4,5:1 Kontrast hat. Helle Akzente wie Rosé oder Sonne
  bleiben dadurch lesbar.

Nur CSS und JavaScript geändert – kein Neustart des Containers nötig.

---

## 0.17.2: Cover aus dem Ordner – jeder Dateiname

- Hat eine MP3 kein eingebettetes Bild, nimmt die App **jedes Bild im
  Ordner der Aufnahme** (JPG, PNG, WebP, GIF) – der Dateiname ist egal.
- Gesucht wird **nur in diesem Ordner**, nicht mehr in übergeordneten.
  Ohne Bild erscheint das App-Symbol.
- Mehrere Bilder im Ordner: Ein Name wie `cover`, `folder`, `front`,
  `album` oder `albumart` hat Vorrang, sonst das alphabetisch erste
  (`Bild2` vor `Bild10`). Versteckte Dateien (Punkt am Anfang, etwa die
  `._…`-Dateien von macOS) zählen nicht.

PHP geändert → nach dem Einspielen den Container neu starten.

---

## 0.17.3: Vollbild im Querformat nicht mehr gequetscht

Auf Telefonen im Querformat nahm das Cover 40 % der Breite, daneben stand
eine feste 460 Punkte breite Spalte. Auf schmalen Geräten blieb dafür zu
wenig Platz: Knöpfe und Fortschritt klebten am Rand.

- Das Cover richtet sich jetzt nach der Höhe und hört bei 32 % der Breite
  (höchstens 320 Punkte) auf.
- Der Abstand zwischen Cover und Bedienung wächst mit der Breite mit,
  links und rechts bleibt immer Rand.
- Die fünf Steuerknöpfe sind im Querformat etwas kleiner, ihre Abstände
  wachsen mit der Breite.
- „Angaben“ und „Wiederholen“ dürfen umbrechen; unter 720 Punkten Breite
  bleiben nur ihre Symbole.
- Titel und Zusatzzeile etwas kleiner, damit alles ohne Scrollen passt.

Nur CSS geändert – kein Neustart des Containers nötig.

---

## 0.17.4: Vollbild im Hochformat – runde Knöpfe, größeres Cover

Zwei Fehler auf schmalen Telefonen im Hochformat:

- **Aus den runden Knöpfen wurden Ovale.** Die fünf Steuerknöpfe brauchen
  mit festen Maßen rund 390 Punkte Breite. Auf einem 360er Telefon wurden
  sie als Flex-Kinder in der Breite gestaucht, die Höhe blieb. Jetzt
  schrumpfen sie nicht mehr (`flex: none`); Größe und Abstände wachsen
  stattdessen mit der Bildschirmbreite mit.
- **Das Cover war zu klein.** Seine Größe wurde aus „Höhe minus 420
  Punkte“ geschätzt. Unter der Steuerung blieb dadurch Platz frei,
  während das Bild klein blieb (220 statt 276 Punkte auf einem 360×640er
  Telefon). Jetzt ist es so groß, wie die Breite erlaubt, und schrumpft
  nur so weit, wie es die Höhe verlangt.

Geprüft bei 320×568, 360×640, 360×740, 390×844, 412×915 und im Querformat
bei 667×375, 740×420, 780×360, 844×390: alle Knöpfe rund, nichts läuft
über den Rand, nichts wird abgeschnitten.

Nur CSS geändert – kein Neustart des Containers nötig.

---

## 0.18.0: Vollbild nach unten wegwischen

Der Vollbild-Player lässt sich jetzt schließen, indem man ihn nach unten
wischt – wie in üblichen Musik-Apps. Die Leiste folgt dabei dem Finger und
rutscht unten aus dem Bild.

- Ein kurzes Stück reicht bei einem schnellen Schubs; langsam gezogen
  schließt es ab etwa 120 Punkten, sonst federt es zurück.
- Sind die Angaben aufgeklappt, scrollt zuerst der Inhalt. Die Geste
  beginnt erst, wenn oben nichts mehr zu scrollen ist.
- Auf Schiebereglern und Knöpfen startet die Geste nicht – der
  Fortschritt lässt sich also weiterhin ziehen.
- Am Rechner schließt auch das Mausrad nach unten (nur ohne aufgeklappte
  Angaben).
- Die bisherigen Wege bleiben: Pfeil oben links, Zurück-Geste, Escape.

Nur CSS und JavaScript geändert – kein Neustart des Containers nötig.

---

## 0.18.1: Vollbild liegt sichtbar über der Liste

Der Vollbild-Player sieht jetzt aus wie eine Karte, die über die Liste
gelegt ist – nicht mehr wie eine neue Seite.

- Er fährt von unten herein und lässt oben einen Streifen frei. Dort
  bleibt die Liste sichtbar, abgedunkelt und leicht unscharf.
- Oben runde Ecken, Schatten und ein Griff mit Pfeil zum Schließen. In der
  flachen Gestaltung („Klassisch“) ein doppelter Pfeil nach unten.
- Beim Wegwischen rutscht die Karte nach unten, und der abgedunkelte
  Hintergrund wird dabei wieder hell – die Liste kommt sichtbar zurück.
- Der Griff bleibt beim Lesen der Angaben oben stehen.

Nebenbei behoben: Bei aufgeklappten Angaben rutschten „Angaben“ und
„Wiederholen“ über den Fortschritt. Und das Cover richtet sich jetzt auch
nach dem Streifen oben, damit im Vollbild nichts mehr gescrollt werden
muss.

Nur CSS, JavaScript und eine Vorlage geändert – kein Neustart des
Containers nötig.

---

## 0.18.2: Wegwischen fühlt sich richtig an

Die Wisch-Geste zum Schließen des Vollbild-Players ist überarbeitet.

- **Kein Aufblitzen mehr beim Schließen.** Die Karte sprang kurz zurück
  nach oben, bevor sie verschwand. Jetzt gleitet sie in einem Zug nach
  unten hinaus, und die kleine Leiste blendet danach sanft ein.
- **Es zählt die Richtung beim Loslassen.** Wer runterzieht, es sich
  anders überlegt und wieder ein Stück hochzieht, behält den Player offen.
  Ein schneller Schubs nach unten schließt dagegen schon auf kurzer
  Strecke; langsames Ziehen braucht etwa ein Fünftel der Kartenhöhe.
- **Zurückfedern ist weich** statt eines harten Sprungs.
- **Mehr Stellen zum Anfassen:** Die Geste startet jetzt auch auf dem
  Cover, auf dem Griff und im abgedunkelten Streifen oben. Tippen auf den
  Streifen schließt ebenfalls. Nur auf dem Fortschrittsregler startet sie
  nicht.
- Nach unten ziehen löst im Browser kein Neuladen der Seite (Android) und
  kein Gummiband-Scrollen (iPhone) mehr aus.
- Schließen über Griff, Zurück-Geste oder Escape fährt die Karte ebenfalls
  nach unten hinaus. Doppeltes Tippen auf den Griff springt nicht mehr
  zwei Schritte im Verlauf zurück.

Nur CSS und JavaScript geändert – kein Neustart des Containers nötig.

---

## 0.18.3: Wiedergabe hält Aussetzer aus, Offline mit Lücken

**Nachladen und Aussetzer**

- Reißt die Verbindung ab oder schafft das Gerät das Nachladen nicht,
  versucht der Player jetzt bis zu sechsmal mit wachsendem Abstand (zusammen
  etwa eine halbe Minute), an derselben Stelle weiterzuspielen. Ohne
  Verbindung wartet er, bis sie zurückkommt.
- Der Zähler gilt nicht mehr für den ganzen Titel: Nach zehn Sekunden
  sauberer Wiedergabe beginnt er von vorn.
- Hängt die Verbindung still (kein Fehler, aber keine Daten), lädt der
  Player nach 20 Sekunden selbst neu. Vorher blieb er für immer stehen.
- Scheitert es endgültig, steht „Wiedergabe fehlgeschlagen – Zum erneuten
  Versuch auf Play tippen“. Play lädt dann neu, an derselben Stelle.
  Vorher half Play nicht.
- Wer schnell zwischen Titeln wechselt, bekommt keinen alten Titel mehr
  zurück: Geplante Wiederholungen des vorherigen Titels werden verworfen.

**Offline mit teilweise gespeicherten Ordnern**

- Ohne Verbindung sind nicht gespeicherte Titel abgeblendet und mit „Nicht
  offline gespeichert“ beschriftet. Der Player überspringt sie.
- Wichtigster Fund: Aufnahmen mit Leerzeichen im Namen kamen nie aus dem
  Offline-Speicher – die Adresse wurde beim Nachschlagen umgeschrieben
  (%20 → +). Behoben; das betraf auch das Vorausladen.
- Das Verzeichnis der gespeicherten Aufnahmen wird jetzt nach jeder Datei
  fortgeschrieben, die Ordnerliste zuerst abgelegt. Bricht das Speichern
  ab, sind die fertigen Aufnahmen trotzdem offline da.

Nur JavaScript und CSS geändert – kein Neustart des Containers nötig.

---

## 0.19.0: Ordneranzeige leichter verständlich

- Links neben dem Pfad steht jetzt ein runder Pfeil „Zurück“. Er führt eine
  Ebene nach oben und nennt beim Darauf-Zeigen, wohin („Zurück zu 2026“).
- Der Pfad selbst bleibt klein, ist aber besser lesbar: etwas größere Schrift,
  „›“ statt „/“, und der aktuelle Ordner steht kräftig statt blass.
- Ordnernamen werden lesbarer angezeigt (nur die Anzeige, die Ordner bleiben
  unverändert): Unterstriche werden Leerzeichen, „2026_08“ wird „August 2026“,
  „2026-09-21 Konzert Abend“ wird „Konzert Abend,
  21. September 2026“. Das gilt für Liste, Pfad, Ordnerbaum und die Angabe im
  Player.

Nur JavaScript und CSS geändert – kein Neustart des Containers nötig.

---

## 0.19.1: Vollbild-Karte erscheint sanfter

- Die Karte fährt langsamer und weicher herein (0,5 statt 0,26 Sekunden,
  schnell los und lang auslaufend – wie bei den Karten auf dem iPhone).
- Der Inhalt folgt leicht versetzt: erst wächst das Cover heraus, dann
  blenden Titel, Knöpfe, Fortschritt und Steuerung nacheinander von unten ein.
- Die abgedunkelte Fläche dahinter blendet gemächlicher ein.
- Schließen über Griff oder Zurück-Geste läuft ebenfalls etwas ruhiger;
  nach dem Wegwischen bleibt der Schwung des Fingers erhalten.
- Mit „Bewegung reduzieren“ im System erscheint alles ohne Animation.

Nur JavaScript und CSS geändert – kein Neustart des Containers nötig.

---

## 0.19.2: Version auf dem Anmelde-Bildschirm

Die Versionsangabe („Audio Archive · Version …“) steht jetzt auch auf dem
Anmelde-Bildschirm, dezent unter dem Anmeldefeld.

Nur JavaScript und CSS geändert – kein Neustart des Containers nötig.

---

## 0.19.3: Autoradio – Spulen hört wieder auf, Länge sofort da

Gefunden an einem Werksradio im VW T5 (Android 9, installierte App).

- **Spulen am Radio:** Ein kurzer Druck auf „Spulen“ ließ die Wiedergabe
  bisher immer weiter um 15 Sekunden springen, bis zum nächsten Titel. Das
  Radio wiederholt den Befehl von sich aus. Jetzt zählen schnell
  aufeinanderfolgende Spulbefehle als ein Druck: höchstens zwei Sprünge
  (30 Sekunden), danach wird ignoriert, bis das Radio aufhört. Play, Pause,
  Titelwechsel oder der Fortschrittsbalken beenden das sofort. Die Knöpfe in
  der App selbst sind davon nicht betroffen.
- **Gesamtlänge im Radio:** Die Länge wird jetzt schon beim Titelwechsel
  zusammen mit dem Titel gemeldet, nicht erst nach dem Laden der Datei.
  Vorher zeigte das Radio sie deshalb nur manchmal an.
- **Fehlersuche:** Unter „Angaben“ (i) im großen Player steht jetzt die
  Gruppe „Befehle von außen“ – die letzten Befehle von Radio,
  Sperrbildschirm oder Kopfhörer mit Uhrzeit, Abstand und ob sie gebremst
  wurden. Sie erscheint nur, wenn in den letzten zwei Stunden solche
  Befehle kamen.

Nur JavaScript geändert – kein Neustart des Containers nötig.

---

## 0.20.0: Neues Logo, Cover-Ersatz je Freigabe wählbar

- **Neues App-Symbol:** Archiv-Liste mit Lautsprecher statt Mikrofon – auf
  dem Startbildschirm, im Browser-Tab, in der Benachrichtigung und in der
  Nextcloud-Kopfleiste. Weiterhin in der Farbe der Player-Leiste.
- **Vollbild ohne Cover:** Statt des abgerundeten App-Symbols (dessen
  Schatten an den Ecken abgeschnitten wurde) füllt jetzt eine Fläche in der
  Leistenfarbe das Cover-Feld randlos, das Zeichen steht kleiner in der
  Mitte. Gilt auch für die kleine Player-Leiste und den Sperrbildschirm.
- **Je Freigabe wählbar** („Aussehen“ → „Bild bei Aufnahmen ohne Cover“):
  Standard, Lautsprecher rund, Box, Kopfhörer, Abspielen, Mikrofon oder ein
  eigenes Bild (PNG/JPEG/WebP, am besten quadratisch). Ohne Wahl gilt das
  Standard-Zeichen in der Farbe der Freigabe. Eigene Ansicht und
  Administrator-Link zeigen immer das Standard-Zeichen.

PHP, Routen und `info.xml` geändert – nach dem Einspielen Container neu
starten; keine Datenbankänderung. Bereits installierte Apps übernehmen das
neue Symbol auf Android beim nächsten Manifest-Abgleich, auf dem iPhone erst
nach erneutem Hinzufügen zum Home-Bildschirm.

---

## 0.20.1: Installierbar auf Nextcloud 31 und 32

Seit 0.13.0 brach die Installation auf Nextcloud bis einschließlich 32 mit
„Primary index name on "oc_audioarchive_share_members" is too long“ ab.
Diese Versionen verlangen bei Tabellen mit Standard-Primärschlüssel einen
Namen unter 23 Zeichen. Der Primärschlüssel der Tabelle hat jetzt einen
eigenen, kurzen Namen.

Bestehende Installationen (ab Nextcloud 33) betrifft das nicht, dort ist
dieser Schritt bereits gelaufen. Geprüft: Neuinstallation auf Nextcloud
31.0.14 und 32.0.15 mit allen Funktionen von 0.20.0, Update 0.20.0 → 0.20.1
auf Nextcloud 35.0.1.

Nur eine PHP-Datei (Migration) geändert – nach dem Einspielen Container neu
starten.

---

## 0.21.0: Weitere Audioformate

Bisher zeigte und spielte die App nur MP3. Jetzt erscheinen alle Formate,
die verbreitete Browser selbst abspielen – **ohne Umwandlung** auf dem
Server:

| Endung | Format | Hinweis |
|---|---|---|
| mp3 | MP3 | überall |
| m4a, m4b, aac | AAC, Apple Lossless (ALAC) | AAC überall; ALAC je nach Browser |
| ogg, oga, opus | Ogg Vorbis, Opus | ältere Safari-Versionen nicht |
| flac | FLAC | überall |
| wav | WAV | überall |
| webm, weba | WebM | ältere Safari-Versionen nicht |
| aif, aiff, aifc, caf | AIFF, Core Audio | nur Safari (iPhone, iPad, Mac) |
| wma (ab 1.12.0) | Windows Media Audio | kein Browser – nur über die MP3-Umwandlung |

Ob ein Gerät ein Format kann, entscheidet dessen Browser; die App fragt ihn
(siehe unten) und rät nicht.

- **Angaben wie bei MP3:** Länge, Titel/Künstler/Album, Info-Ansicht
  (Jahr, Genre, Titelnummer, Kommentar, Qualität, Format) und eingebettetes
  Cover werden auch aus FLAC, Ogg/Opus, M4A, WAV und AIFF gelesen – ohne
  zusätzliche Programme auf dem Server (neu: `lib/Service/AudioProbe.php`).
  Bei WebM, AAC-Rohstrom und CAF ermittelt der Browser die Länge erst beim
  Abspielen; die Liste zeigt dort die Dateigröße.
- **Formatkürzel in der Liste:** Bei allen Dateien außer MP3 steht rechts
  klein das Format („0:42 · FLAC“). So sind gleichnamige Aufnahmen in
  verschiedenen Formaten unterscheidbar.
- **Was der Browser nicht kann**, steht blass in der Liste („nur Safari“
  bzw. „hier nicht abspielbar“). Antippen zeigt einen Hinweis statt endloser
  Ladeversuche; eine laufende Wiedergabe wird dabei nicht unterbrochen. Beim
  Weiterspielen (Titelende, Weiter-Taste, nächster Ordner) werden solche
  Titel übersprungen.
- **Erst beim Abspielen erkannt:** Sagt der Browser „vielleicht“, kann die
  Datei aber nicht dekodieren (z. B. Apple Lossless in Firefox), prüft die
  App kurz, ob der Server die Datei liefert. Wenn ja, liegt es am Format:
  Hinweis bzw. Sprung zum nächsten Titel statt 30 Sekunden Nachladen.
- Der Server liefert jede Datei mit dem passenden Medientyp aus
  (`audio/flac`, `audio/ogg` …), Spulen per Byte-Bereich wie bei MP3.
- Vorausladen plant mit der echten Länge statt mit einer MP3-Schätzung –
  große WAV/FLAC-Dateien sprengen den Puffer nicht mehr.

PHP, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung.

---

## 0.21.1: Kleine Verbesserungen aus den Rückmeldungen

- **Künstler und Album je in einer Zeile** im Vollbild-Player über der
  Steuerung; leere Angaben entfallen. Die kleine Leiste bleibt einzeilig.
- **„Zu Nextcloud“** unten in der Seitenleiste (angemeldet): führt zur
  Startseite der Nextcloud – wichtig vor allem in der installierten App.
- **„App installieren“ auf geteilten Links immer sichtbar.** Bietet der
  Browser die Installation selbst an, startet sie direkt; sonst erscheint
  eine kurze Anleitung passend zum Gerät (iPhone/iPad, Android, Mac-Safari,
  Rechner). Innerhalb von Nextcloud unverändert.
- **Bild bei Aufnahmen ohne Cover für den Administrator-Link:** Verwaltung
  → Öffentlicher Zugang. Gleiche Auswahl wie bei Freigaben (sechs Zeichen
  oder eigenes Bild, PNG/JPEG/WebP). Eigene Ansichten zeigen weiterhin das
  Standard-Zeichen.
- **Mehr Bildformate als Ordner-Cover:** zusätzlich BMP, AVIF, TIFF, HEIC/
  HEIF, JPEG XL, JPEG 2000, PSD und TGA. Sie werden für den Player in WebP
  umgewandelt (höchstens 1200 px, abgelegt im AppData-Bereich, die Datei des
  Nutzers bleibt unverändert). BMP und AVIF gehen mit GD, die übrigen
  brauchen **Imagick** auf dem Server (im offiziellen Nextcloud-Abbild
  enthalten). Ohne passendes Werkzeug wird das Bild übergangen. Liegen
  `cover.tif` und `cover.jpg` nebeneinander, gewinnt das JPEG.
- **Tasten an Auto, Kopfhörer und Sperrbildschirm:** Im Vollbild unter
  „Angaben“ wählbar, was Weiter/Zurück tun – „Titel wechseln“ (Vorgabe,
  wie bisher) oder „15 s spulen“ (mit derselben Bremse gegen Dauerspulen).
  Gilt je Gerät.

PHP, Routen, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung.

---

## 0.22.0: Sortieren, Datum und Suche

- **Datum in der Liste:** Aufnahmen zeigen klein, wann sie zuletzt geändert
  wurden („0:42 · 21.09.2026“), Ordner, wann sie hinzugekommen sind – neben
  der Anzahl („21.09.2026 · 46 Aufnahmen“). „Hinzugekommen“ ist die
  Erstellzeit, sonst der Zeitpunkt des Hochladens, sonst die Änderungszeit
  des Ordners (sie steigt, sobald darin etwas hinzukommt).
- **Sortieren:** Knopf rechts neben dem Pfad schaltet zwischen „Name“ und
  „Neueste“ um; Ordner stehen immer vor den Aufnahmen, die Abspielreihenfolge
  folgt der Anzeige. Die Vorgabe stellt der Administrator ein (Verwaltung →
  Funktionen → „Sortierung der Liste“), jedes Gerät merkt sich die Wahl
  seines Hörers.
- **Suche:** Feld über der Liste. Gesucht wird in der ganzen geöffneten
  Quelle (gemeinsame Aufnahmen, eigene Dateien oder Freigabe) – in Ordner-
  und Dateinamen, im Ordnerpfad sowie in Titel, Künstler und Album. Mehrere
  Wörter müssen alle vorkommen („vortrag 2024“), Groß-/Kleinschreibung und
  Akzente egal. Treffer zeigen darunter ihren Ordner; Antippen spielt die
  Trefferliste ab bzw. öffnet den Ordner. Ohne Verbindung wird in den offline
  gespeicherten Ordnern gesucht.
- Grenzen der Suche (Schutz des Servers): höchstens 150 Treffer je Art,
  4000 Ordner und 40 000 Dateien; Angaben aus noch nie gelesenen Dateien
  werden höchstens 4 Sekunden lang nachgelesen. Wird eine Grenze erreicht,
  sagt die Anzeige „nicht alles durchsucht“.

PHP, Routen, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung.

---

## 0.23.0: Weiterhören, angemeldet bleiben, Name des gemeinsamen Ordners

- **Weiterhören:** Jedes Gerät merkt sich je Aufnahme die Stelle, an der
  zuletzt gehört wurde (ab 15 Sekunden; die letzten 20 Sekunden gelten als
  zu Ende gehört). Beim erneuten Abspielen geht es dort weiter – ein kurzer
  Hinweis sagt, ab wo. Beim Öffnen der App steht die zuletzt gehörte
  Aufnahme oben als Karte „Weiterhören“ (mit Stelle, Länge und Ordner);
  Antippen öffnet den Ordner und spielt ab der Stelle, das × blendet die
  Karte aus. Getrennt je Link, gespeichert nur im Browser.
- **Angemeldet bleiben:** Verwaltung → Öffentlicher Zugang → „Angemeldet
  bleiben“ (aus, 7, 15, 30 oder 90 Tage). Gilt für den Link der Verwaltung
  und alle Freigaben mit Passwort. Nach richtiger Passworteingabe merkt sich
  der Browser den Zugang in einem signierten Cookie (`aa_remember`, nur für
  den Server lesbar). Ändert sich das Passwort oder der Link, ist der
  gemerkte Zugang sofort ungültig; „Abmelden“ löscht ihn. Ohne Verbindung
  überspringt die App die Passwortabfrage bis zum selben Datum.
- **Name des gemeinsamen Ordners** (Verwaltung → Darstellung): ersetzt
  „Gemeinsame Aufnahmen“ bzw. auf dem Link „Aufnahmen“ im Pfad und in der
  Seitenleiste. Leer = wie bisher.

PHP, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung.

---

## 0.24.0: Favoriten

- **Stern in jeder Zeile** (Ordner und Aufnahmen) markiert Favoriten.
  Angemeldete Nutzer setzen damit echte **Nextcloud-Favoriten** – der Stern
  erscheint auch in „Dateien“, soweit die Datei in ihren eigenen Dateien
  liegt. Hörer über einen Link (ohne Konto) speichern ihre Favoriten auf dem
  Gerät, getrennt je Link.
- **Ansicht „Favoriten“** ganz unten: als letzter Eintrag der obersten Ebene
  und – angemeldet – unten im Ordnerbaum. Sie zeigt Ordner und Aufnahmen aus
  allen Quellen mit ihrem Ordner darunter; Antippen spielt bzw. öffnet,
  der Stern entfernt. Ordner ohne Aufnahmen (andere Nextcloud-Favoriten wie
  „Dokumente“) werden nicht gezeigt; dieselbe Datei aus zwei Quellen nur
  einmal. Ohne Verbindung zeigt sie den Stand der letzten Anzeige
  (angemeldet) bzw. die Gerätefavoriten.
- **Abschaltbar:** Verwaltung → Funktionen → „Favoriten (Stern) anbieten“
  (Vorgabe: an); jeder angemeldete Nutzer zusätzlich für sich unter
  „Darstellung“ → Funktionen.
- Neue Routen `api/favorites` (lesen) und `api/favorite` (setzen).

PHP, Routen, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung (Favoriten liegen in
Nextclouds eigener Tabelle).

---

## 0.25.0: Ordner als ZIP herunterladen

- In jedem **Unterordner** erscheint „Ordner herunterladen (ZIP)“ – mit
  allen Aufnahmen, Unterordnern und Ordnerbildern (keine versteckten
  Dateien). Die **oberste Ebene** einer Quelle bzw. Freigabe lässt sich nie
  als Ganzes herunterladen.
- **Schalter:** Verwaltung → Funktionen → „Unterordner als ZIP herunterladen
  erlauben“ (Vorgabe: aus; gilt für den Link der Verwaltung und die
  gemeinsamen Aufnahmen angemeldeter Nutzer). Jede Freigabe hat dafür einen
  eigenen Schalter (Funktionen). Die eigenen Dateien eines Nutzers gehen
  immer.
- Gepackt wird beim Herunterladen ohne Zwischendatei (Nextclouds
  `ZipResponse`); höchstens 800 Dateien je ZIP – bei mehr erscheint der
  Hinweis, einen Unterordner zu wählen. Ohne Verbindung kein Knopf.
- Neue Route `api/zip`.

PHP, Routen, JavaScript, CSS und `info.xml` geändert – nach dem Einspielen
Container neu starten; keine Datenbankänderung.


---

## 0.25.1: Suche zuverlässiger, deutsche Texte durchgesehen

- **Suche (Vikunja #32):** Gelesene Angaben der Aufnahmen (Dauer, Titel,
  Künstler, Album) liegen jetzt **dauerhaft** in einer eigenen Tabelle
  `audioarchive_meta` – nicht mehr nur im Zwischenspeicher (Redis/APCu), der
  nach einem Neustart leer ist oder ganz fehlen kann. Dann fand die Suche
  innerhalb ihrer Lesezeit nicht alles und meldete fälschlich „Nichts
  gefunden“.
- Liest der Server noch, fragt die Suche selbst nach und zeigt die Treffer
  schon an („… Treffer bisher – die Angaben der Aufnahmen werden noch
  gelesen“). Ist nichts gefunden, aber nicht alles durchsucht, steht das da.
- Schlägt die Suche fehl (z. B. Fehler 404, wenn nach dem Einspielen der
  Container nicht neu gestartet wurde), erscheint eine Fehlermeldung statt
  „Nichts gefunden“.
- Im Zwischenspeicher bleiben die Angaben nur noch einen Tag (vorher 30) –
  dauerhaft liegen sie in der Tabelle.
- **Texte (Vikunja #37):** Anführungszeichen vereinheitlicht („…“),
  „Lade …“/„Speichere …“ ausformuliert, gemeindespezifische Beispiele
  (Platzhalter, Vorschau im Gestaltungs-Editor) durch allgemeine ersetzt.

PHP, JavaScript, Vorlagen und `info.xml` geändert; **neue Tabelle**
`audioarchive_meta` (wird beim Aktualisieren automatisch angelegt, bestehende
Daten bleiben unverändert). Nach dem Einspielen Container neu starten.

---

## 0.26.0: Weiterteilen, Empfänger erkennbar, persönliche Einstellungen

Erster Teil von Vikunja #8 (mehrere Quellordner und Links).

- **Schalter „Empfänger dürfen weiterteilen“** bei Freigaben an Personen und
  Gruppen (Vorgabe: aus). Ist er an, sehen die Empfänger in „Mit mir
  geteilt“ den Teilen-Knopf und können den Ordner (oder Unterordner) an
  Personen, Gruppen oder per Link weitergeben. Wer über einen Link zuhört,
  hat kein Konto und kann **nie** weiterteilen.
- Weitergeteilte Freigaben merken sich ihren Ursprung (`viaShare` in den
  Einstellungen der Freigabe). Sie gelten nur, solange die Ursprungsfreigabe
  besteht, gültig ist, Weiterteilen erlaubt und der Weitergebende dort noch
  Empfänger ist – sonst sind sie sofort ungültig (Link: „nicht gefunden“).
  Höchstens fünf Stufen.
- **Empfänger erkennbar:** in der App, in der Verwaltung und in den
  persönlichen Einstellungen steht „👤 Name“ bzw. „👥 Gruppe Name“ bzw.
  „🔗 Link“, dazu „dürfen weiterteilen“ und ggf. „weitergeteilt aus einer
  Freigabe von …“.
- **Einstellungen → Persönlich → Audio Archive:** Liste der eigenen
  Freigaben mit Empfängern und Ablauf; Link kopieren, löschen, „In der App
  bearbeiten“ (öffnet die App direkt im Formular dieser Freigabe,
  `#share=<id>`), „+ Neue Freigabe in der App“.

PHP, JavaScript, CSS, Vorlagen und `info.xml` geändert (neuer Abschnitt in
den persönlichen Einstellungen). Keine Datenbankänderung – die neuen Angaben
liegen in den vorhandenen Einstellungen der Freigabe. Nach dem Einspielen
Container neu starten.

---

## 0.27.0: Nicht abspielbare Formate in MP3 umwandeln

Vikunja #34 („beim Abspielen umwandeln, wenn das geht“).

- Neuer Schalter in der Verwaltung → Funktionen: **„Nicht abspielbare
  Formate beim Abspielen in MP3 umwandeln“** (Vorgabe: aus). Nur wählbar,
  wenn auf dem Server **ffmpeg** gefunden wird (Nextclouds
  `preview_ffmpeg_path`, sonst `/usr/bin`, `/usr/local/bin`, …); darunter
  steht, ob ffmpeg vorhanden ist.
- Kann ein Gerät ein Format nicht (z. B. AIFF außerhalb von Safari, ALAC in
  Chrome), steht der Titel nicht mehr blass in der Liste. Beim Abspielen
  startet der Server ffmpeg im Hintergrund, der Player zeigt „… wird für
  dieses Gerät in MP3 umgewandelt“ und spielt die fertige MP3 ab – mit
  Spulen. Die Originaldatei bleibt unverändert.
- Die umgewandelten Fassungen liegen im Temp-Verzeichnis von Nextcloud
  (`audioarchive-mp3-<instanz>`), gültig solange die Datei unverändert ist;
  höchstens 2 GB, die am längsten nicht gehörten werden entfernt.
- Neue Route `api/transcode`; `api/stream` nimmt `mp3=1` (nur Abspielen,
  kein Herunterladen).

PHP, Routen, JavaScript, Vorlage und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

---

## 0.28.0: Suche im geöffneten Ordner, Wiederholen-Vorgabe, Ordnernamen am Telefon

Vikunja #32, #2, #41.

- **Suche (#32):** Gesucht wird jetzt im **geöffneten Ordner samt
  Unterordnern**; ganz oben weiterhin überall. Das Suchfeld nennt den
  Ordner („In „Vorträge 2024“ suchen …“), die Trefferzeile ebenso.
  Verglichen wird nur der Pfad unterhalb des geöffneten Ordners – sonst
  passte dessen Name auf jede Aufnahme darin. Neu in der Verwaltung →
  Funktionen: **„Suchbereich“** (Geöffneter Ordner mit Unterordnern /
  Alles). Ohne Verbindung gilt derselbe Bereich für die offline
  gespeicherten Ordner. `api/search` nimmt dafür `path`.
- **Wiederholen-Vorgabe (#2):** Neu in der Verwaltung → Funktionen:
  **„Wiederholen (Vorgabe)“**, Vorgabe „Danach nächster Ordner“. Für einen
  Link lässt sich das im Link-Formular anders einstellen, angemeldete Nutzer
  können es unter „Darstellung“ für sich ändern (jeweils „Vorgabe der
  Verwaltung“ = übernehmen). Tippt jemand selbst auf den Knopf, merkt sich
  das Gerät die Wahl – zusammen mit der Vorgabe, die dabei galt. Ändert sich
  die Vorgabe, gilt wieder die neue. Gespeicherte Werte aus 0.27.0 und älter
  werden deshalb einmalig durch die Vorgabe ersetzt.
- **Schmale Bildschirme (#41):** Unter 640 px steht „Datum · Anzahl“ in einer
  zweiten Zeile unter dem Namen, der Name hat die volle Breite. Breite
  Bildschirme unverändert.

PHP, JavaScript, CSS, Vorlagen und `info.xml` geändert; keine
Datenbankänderung (die Link-Einstellung steckt in den vorhandenen
Einstellungen der Freigabe). Nach dem Einspielen Container neu starten.

---

## 0.29.0: Kommentare zu Aufnahmen

Vikunja #5.

- Neuer Knopf **„Kommentare“** im großen Player (neben „Angaben“). Dort
  schreibt man Anmerkungen, Änderungswünsche oder Fehler zur laufenden
  Aufnahme, optional mit **1–5 Sternen**. Man sieht nur seine eigenen
  Kommentare (mit Datum) und kann sie wieder löschen.
- Es sind **echte Nextcloud-Dateikommentare** (`ICommentsManager`,
  objectType `files`): Wer die Datei in „Dateien“ sieht, liest sie in der
  Seitenleiste unter „Kommentare“ und kann dort antworten. Sterne und – bei
  Gästen – der Name stehen vorn im Text, zusätzlich in den Metadaten.
- **Gäste über einen Link** geben ihren Namen an (merkt sich das Gerät).
  Erkannt werden sie über eine zufällige Kennung je Gerät (gespeichert nur
  als Hash, actorType `audioarchive_guest`).
- **Schalter:** Verwaltung → Funktionen „Kommentare zu Aufnahmen erlauben“
  (Vorgabe: aus), „Bewertung mit 1–5 Sternen“, „Auch Hörer über den
  öffentlichen Link“; **je Link** „Kommentare zu Aufnahmen erlauben“;
  **persönlich** unter „Darstellung“ Kommentare bzw. Sterne für die eigene
  Ansicht ausschalten.
- **Benachrichtigung:** In der Verwaltung lässt sich eine Nextcloud-Gruppe
  wählen (z. B. Tontechnik); ihre Mitglieder bekommen eine Nextcloud-
  Benachrichtigung mit Text und Sternen, Link auf die Datei.
- Schutz: Schreiben nur mit Kopfzeile `X-AudioArchive: 1`, höchstens 20
  Kommentare je 10 Minuten für Gäste (60 angemeldet).
- Im Vollbild dürfen die Knöpfe unter dem Titel jetzt in eine zweite Zeile
  umbrechen.
- Neue Routen `api/comments` (GET/POST) und `api/comments/{id}/delete`.

PHP (neu: `CommentController`, `CommentService`, `Notification\Notifier`),
JavaScript, CSS, Vorlagen und `info.xml` geändert; keine Datenbankänderung
(Nextclouds eigene Kommentar-Tabelle). Nach dem Einspielen Container neu
starten.

## 0.30.0: Anzahl der Aufnahmen nur auf Wunsch

Vikunja #42.

- Neben den Ordnern steht die **Anzahl der Aufnahmen** („12 Aufnahmen“)
  nicht mehr von selbst. Der Administrator kann sie unter Verwaltung →
  Funktionen mit „Anzahl der Aufnahmen bei Ordnern anzeigen“ wieder
  einschalten (Vorgabe: aus). Das Datum neben dem Ordner bleibt.
- Die Einstellung gilt überall: angemeldete Nutzer, öffentlicher Link und
  Freigaben der Nutzer.

PHP, JavaScript, Vorlagen und `info.xml` geändert; keine Datenbankänderung.
Nach dem Einspielen Container neu starten (PHP-Dateien geändert).

## 0.31.0: BETA-Schild und Text über den Aufnahmen getrennt

Vikunja #39.

- Das **„BETA“-Schild** neben dem Titel hat in der Verwaltung einen eigenen
  Schalter („„BETA“-Schild neben dem Titel zeigen“). Es gehört nicht mehr
  mit dem Textstreifen zusammen und lässt sich ausschalten, sobald die App
  öffentlich ist.
- Der bisherige Beta-Hinweis heißt jetzt **„Text über den Aufnahmen“**:
  frei formulierbar, ohne Überschrift. In der Verwaltung ist er die Vorgabe
  („Diesen Text anzeigen“, Text, optional Link). Ist der neue Schalter noch
  nie gespeichert worden, gilt der alte Zustand des Beta-Hinweises weiter.
- **Angemeldete Nutzer** setzen unter Zahnrad → Texte einen eigenen Text
  für ihre Ansicht, **beim Teilen** lässt sich je Link ein eigener Text
  setzen. Leer = Text der Verwaltung (falls eingeschaltet).
- Neu: Einstellungen `notice_enabled` (Verwaltung), Nutzerwert `notice`,
  Freigabe-Einstellung `notice`.

PHP, JavaScript, Vorlagen und `info.xml` geändert; keine Datenbankänderung.
Nach dem Einspielen Container neu starten.

## 0.32.0: Mehrere Quellordner, Gruppen, die teilen dürfen

Vikunja #8 (Teil 2).

- **Weitere Quellen:** Verwaltung → Quellen → „+ Weitere Quelle“ mit Name
  und Ordner. Jede erscheint in der App für alle angemeldeten Nutzer als
  eigener Eintrag oben in der Seitenleiste (Quelle `src:<n>`, gespeichert in
  `extra_sources` als JSON). Funktionen (Offline, Herunterladen, ZIP,
  Kommentare) wie beim gemeinsamen Ordner. Ohne Anmeldung nur über einen
  Link der Quelle.
- **Links einer Quelle** sind gewöhnliche Freigaben (Quelle `src:<n>` in der
  Spalte `source`): eigenes Passwort, Wunschname, „Angemeldet bleiben“,
  eigene Gestaltung und Text, beliebig viele. Angelegt in der App über
  „Diesen Ordner teilen“; „In der App öffnen“ in der Verwaltung springt
  direkt zur Quelle (`#source=src:<n>`). Übersichten zeigen den Namen der
  Quelle (`sourceName`).
- **Wer darf teilen:** Verwaltung → Freigaben durch Nutzer → Gruppen
  ankreuzen (`share_groups`). Keine Gruppe = alle angemeldeten Nutzer. Gilt
  für Links, Freigaben an Personen und das Weiterteilen.
- Entfernte Quelle: verschwindet aus der Seitenleiste, bestehende Links
  bleiben gültig, bis sie gelöscht werden.

PHP, JavaScript, CSS, Vorlagen und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.33.0: Originale Namen, Anzeige in der Liste einstellbar, allgemeine Texte

Vikunja #44, #50, #45, #3.

- **Originale Namen (#44):** Ordner und Aufnahmen heißen in der App genau so
  wie im Ordner. Das lesbare Umschreiben aus 0.19.0 („2026_08“ → „August
  2026“) gibt es nur noch auf Wunsch: Verwaltung → Funktionen → Namen →
  „Ordnernamen lesbar umschreiben“ (`pretty_folder_names`, Vorgabe aus).
  Der Player (auch Sperrbildschirm/Auto) zeigt den Dateinamen; den Titel aus
  den Tags nur mit „Im Player den Titel aus der Datei zeigen“
  (`title_from_tags`, Vorgabe aus) – **ab 0.35.1 umgekehrt, siehe dort**.
- **Anzeige in der Liste (#50):** Einzeln abschaltbar – bei Ordnern Datum
  (`show_folder_date`) und Anzahl (`show_folder_count`, wie bisher aus), bei
  Aufnahmen Länge (`show_track_duration`) und Datum (`show_track_date`).
  Vorgabe wie bisher. Gilt für alle, auch für Links.
- **Sternfarbe (#3):** Der Favoriten-Stern hat jetzt die Akzentfarbe der
  Gestaltung (bei „Klassisch“ die Nextcloud-Farbe). Wählbar: Gestaltung,
  Gelb, Schriftfarbe (`star_color`). Gilt auch für die Sterne der Bewertung.
- **Allgemeine Texte (#45):** Gemeindespezifische Beispiele aus Oberfläche,
  Vorschau des Gestaltungs-Editors, Kommentaren im Code und README entfernt
  (z. B. „Bibelvers“, „Kinderstunden“, „Vortrag am Sonntag“). Nur der alte
  Name des Offline-Speichers der eigenständigen Fassung bleibt, damit dort
  gespeicherte Aufnahmen lesbar bleiben.

PHP, JavaScript, CSS, Vorlagen und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.34.0: Schneller – Angaben im Hintergrund, kleinere Cover

Vikunja #43.

- **Hintergrundaufgabe `ReadMetadata`** (Nextcloud-Cron, alle 15 Minuten,
  je Lauf höchstens 40 s): liest Länge, Titel, Künstler, Album und Cover-
  Kennung aller Aufnahmen im gemeinsamen Ordner und den weiteren Quellen
  vorab in `audioarchive_meta`. Bekannte Dateien kosten eine Abfrage je
  Ordner. Im Test: 1 800 Dateien in 19 s. Voraussetzung: Nextclouds
  Hintergrundaufgaben laufen (am besten „Cron“).
- **Ordner öffnen:** bekannte Angaben aller Aufnahmen mit einer Abfrage
  (`peekMany`) statt je Datei; noch nie gelesene Dateien nur 1,5 s lang,
  danach kommt die Liste sofort mit `pending: true`, und die App holt die
  restlichen Angaben im Hintergrund nach (ohne die Liste neu aufzubauen).
- **Anzahl je Unterordner** wird nur noch gezählt, wenn die Verwaltung sie
  anzeigen lässt (das Zählen ging bei jedem Öffnen durch alle Unterordner).
- **Suche:** schon gelesene Angaben werden für die Treffer weiterverwendet
  statt erneut nachgeschlagen.
- **Cover für Sperrbildschirm, Benachrichtigung und Bluetooth/Auto:**
  `api/cover?…&size=96|256|512` liefert ein quadratisches JPEG
  (`CoverThumbnail`, GD, abgelegt in den App-Daten `cover-thumbs/`). Die
  Media Session meldet diese drei Größen mit Typ statt des Originalbilds
  (oft mehrere MB). Ohne Verbindung weiter das Original aus dem
  Offline-Speicher.

PHP, JavaScript und `info.xml` (Hintergrundaufgabe) geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.35.0: Kommentare einsehen und exportieren

Vikunja #5 (Erweiterung).

- **Persönliche Einstellungen → Audio Archive → Kommentare:** Tabelle der
  Kommentare und Bewertungen zu Aufnahmen in den Ordnern, die der Nutzer
  selbst geteilt hat (Links und Freigaben an Personen/Gruppen, nur gültige
  Freigaben mit erreichbarem Ordner) – auch Kommentare über seinen Link und
  Antworten aus „Dateien“. Mitglieder der Benachrichtigungs-Gruppe können
  auf „Alle Kommentare“ umschalten.
- **Verwaltung → Audio Archive – Kommentare:** alle Kommentare (gemeinsamer
  Ordner, weitere Quellen, alle Freigaben).
- **Export:** „Für Excel herunterladen (CSV)“ – UTF-8 mit BOM, Semikolon,
  Spalten Datum, Aufnahme, Ordner, Bereich, Von, Bewertung, Kommentar; im
  Browser erzeugt. „Drucken / als PDF“ – Druckansicht nur der Tabelle; im
  Druckfenster „Als PDF sichern“. Suchfeld filtert Tabelle und Export.
- Server: `GET api/comments/overview?scope=mine|all` (`CommentOverview`):
  Nextcloud-Dateikommentare (neueste 3 000), nur erlaubte Audioformate
  innerhalb der jeweiligen Ordner. `all` nur für Administrator und
  Benachrichtigungs-Gruppe (sonst 403).

PHP, JavaScript, CSS, Vorlagen, Routen und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.35.1: Player zeigt wieder den Titel aus der Datei

Klarstellung zu Vikunja #44: „Unverändert“ gilt für Liste und Ordnerbaum. Der
Player (auch Sperrbildschirm/Auto) zeigt wieder den Titel aus der Datei, falls
vorhanden, sonst den Dateinamen. Abschaltbar unter Verwaltung → Funktionen →
Namen. Neuer Schlüssel `player_title_from_tags` (Vorgabe ja); der Schlüssel
`title_from_tags` aus 0.33.0–0.35.0 (Vorgabe nein) wird nicht mehr gelesen.

PHP, JavaScript, Vorlage und `info.xml` geändert; keine Datenbankänderung.
Nach dem Einspielen Container neu starten.

## 0.36.0: Kommentare – Rechte, Excel-Datei, Office, Sprung, Druckansicht

Vikunja #5 (Rückmeldungen von Hans, 2026-10-02 abends).

- **Wer sieht was:** Nutzer sehen ihre **eigenen** Kommentare und die, die
  **über ihre Freigaben** geschrieben wurden; **alle** nur der
  Administrator (die Benachrichtigungs-Gruppe sieht nicht mehr alles). Über
  welche Freigabe ein Kommentar kam, steht ab jetzt in seinen Metadaten
  (`share`); ältere Kommentare anderer sieht nur der Administrator.
- **Excel-Datei:** `POST api/comments/export` (`scope`, `q` = Filter,
  `save`) erzeugt eine .xlsx (`XlsxWriter`, ZipArchive, ohne Bibliothek:
  fette fixierte Kopfzeile, Filter, Spaltenbreiten, Umbruch). Mit
  `save=true` landet sie in den eigenen Dateien unter `Audio Archive/`, die
  Antwort enthält `/f/<id>?openfile=true` – öffnet „Dateien“ mit der Datei
  und damit das Office-Programm der Nextcloud (z. B. Euro-Office). CSV und
  Drucken bleiben.
- **Druckansicht:** eigenes Fenster, A4 quer, Seitenränder, Kopfzeile auf
  jeder Seite, feste Spaltenbreiten mit Umbruch, Zebrastreifen, Titel mit
  Stand und Filter.
- **Sprung zur Aufnahme:** ▶ links in jeder Zeile oder Klick auf die Zeile
  öffnet die App bei `#open=<quelle>|<pfad>`: Ordner der Aufnahme, Zeile
  hervorgehoben. 📁 zeigt die Datei in „Dateien“ (wenn sie in den eigenen
  Dateien liegt).
- **Kommentar senden:** Hinweisfenster „Bitte warten! – Der Kommentar wird
  versendet …“, danach „Kommentar erfolgreich übermittelt!“.

PHP, JavaScript, CSS, Vorlagen, Routen und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.37.0: Text mit Formatierung, Hilfe und Kontakt, ohne BETA-Schild

Vikunja #49, #27, #39.

- **Text über den Aufnahmen mit Formatierung (#49):** In der Verwaltung, im
  Zahnrad (eigene Ansicht) und beim Teilen je Link gibt es statt des
  einfachen Felds einen Editor mit Knopfleiste (`js/rich-text.js`,
  `css/rich-text.css`): Schriftart, Größe, fett, kursiv, unterstrichen,
  durchgestrichen, Farbe, Ausrichtung, Listen, Link, Formatierung entfernen.
  Gespeichert wird HTML. `RichText.php` lässt beim Speichern **und** beim
  Ausliefern nur eine feste Auswahl an Elementen, Attributen und
  CSS-Eigenschaften durch (keine Skripte, Ereignis-Attribute, Bilder,
  `url()`; Links nur http/https/mailto). Alter reiner Text wird mit
  Zeilenumbrüchen übernommen. Einfügen aus der Zwischenablage nur als reiner
  Text.
- **Hilfe und Kontakt (#27):** Neuer Abschnitt in der Verwaltung: Gruppe für
  Nachrichten und optional eine E-Mail-Adresse. Ist eins davon gesetzt,
  erscheint oben ein Knopf (i) – in der App und auf allen Links – und in der
  Anleitung „App installieren“ der Verweis „Hilfe und Kontakt“. Das Fenster
  bietet „Per E-Mail schreiben“ (`mailto:` mit Betreff und Angaben, wo man
  gerade ist) und/oder ein Textfenster: `POST api/help` schickt jedem
  Mitglied der Gruppe eine Nextcloud-Benachrichtigung (Name, Antwort-Adresse,
  Seite/Ordner/Aufnahme/Gerät). Zugang wie bei Kommentaren, begrenzt auf 5
  Nachrichten je 10 Minuten ohne Anmeldung.
- **App installieren (#27):** Ausklappbare Übersicht „Welche Browser können
  das?“ für iPhone/iPad, Android und Rechner; eigene Schritte für Chrome,
  Edge und Firefox auf dem iPhone sowie für Firefox unter Windows.
- **BETA-Schild entfernt (#39):** Haken in der Verwaltung und Schild in der
  Kopfzeile gibt es nicht mehr. Der gespeicherte Wert `beta_enabled` wird nur
  noch gelesen, damit „Diesen Text anzeigen“ wie bisher vorbelegt bleibt.

PHP, JavaScript, CSS, Vorlagen, Routen und `info.xml` geändert; keine
Datenbankänderung. Nach dem Einspielen Container neu starten.

## 0.38.0: Sortieren, Neu laden, Suche und Wiedergabe verbessert

Vikunja #30, #49, #50, #51, #52, #54.

- **Sortieren (#30):** Statt des Umschalters Name/Neueste gibt es eine Auswahl
  **Name / Neueste / Zufällig** (echtes `<select>` über der Pille, auf dem
  Telefon mit der gewohnten Systemauswahl) und daneben einen **Pfeil für die
  Richtung** (A–Z ↔ Z–A, neueste ↔ älteste zuerst). Bei „Zufällig“ wird der
  Pfeil zum Knopf „Neu mischen“: Gemischt werden die Aufnahmen (und so auch
  abgespielt), Ordner bleiben nach Name. Die Mischung bleibt gleich, bis neu
  gemischt wird (fester Startwert im Gerät). Beim Wechsel der Art beginnt die
  Richtung wieder in der gewohnten Reihenfolge. Die Vorgabe in der Verwaltung
  kennt jetzt auch „Zufällig“.
- **Seite neu laden (#50):** Neuer Knopf in der Kopfzeile (Pfeil im Kreis),
  vor allem für die installierte App ohne Browserleiste. Fragt vorher bis zu
  3 s nach einer neuen Fassung des Service Workers und lädt dann neu.
- **Textfeld in voller Breite (#49):** Nextcloud gibt jedem
  `div[contenteditable]` 130 px Breite und einen eigenen Rahmen – der Editor
  für „Text über den Aufnahmen“ war dadurch ein schmaler Streifen.
  `css/rich-text.css` setzt Breite, Rahmen und Abstand zurück.
- **Nächster Titel beginnt vorne (#51):** Beim automatischen Weiterspielen,
  beim Überspringen und bei Vor/Zurück startet der Titel am Anfang, eine
  früher gemerkte Stelle dieses Titels wird verworfen. Weiterhören an der
  gemerkten Stelle gilt nur noch, wenn man den Titel selbst antippt (und für
  die Karte „Weiterhören“).
- **Suche (#52):** Die Ansicht blinkte, weil die Liste bei jedem Nachfragen
  (solange der Server Titel/Künstler liest) neu aufgebaut wurde, und nach
  12 Runden kam „nicht alles durchsucht, bitte genauer suchen“ – auch bei
  wenigen Treffern. Jetzt: `api/search` meldet `limited` (zu viele Treffer)
  und `unread` (Aufnahmen, deren Angaben noch fehlen). Die Oberfläche fragt
  nach, solange `unread` sinkt (höchstens 40 Runden), zeigt „noch N
  Aufnahmen“ und baut die Liste nur neu auf, wenn sich die Treffer ändern.
  Die Schlussmeldung unterscheidet „zu viele Treffer – genauer suchen“ von
  „Datei- und Ordnernamen ganz durchsucht, bei N Aufnahmen fehlen noch Titel
  und Künstler“. Nicht lesbare Dateien werden eine Stunde lang nicht erneut
  versucht (nur Zwischenspeicher, nicht dauerhaft).
- **Abmelden stoppt die Wiedergabe (#54):** `Player.stop()` merkt die Stelle,
  hält an, entfernt die Quelle, blendet die Leiste aus und meldet der
  Sperrbildschirm-Steuerung „none“.

Geprüft in Nextcloud 35.0.1 (Sandbox, Playwright). Einspielen wie gewohnt mit
Container-Neustart (PHP-Dateien geändert); keine Datenbank-Änderung, keine
neuen Routen.

## 0.39.0: Offline ohne Passwort, Installieren direkt

Vikunja #53, #27.

- **Offline ohne Passwort (#53):** Neue Einstellung in der Verwaltung
  „Offline ohne Passwort öffnen“ (`offline_open`, Vorgabe **an**). Dann
  öffnen sich offline gespeicherte Aufnahmen ohne Verbindung direkt – auf
  geteilten Links ohne Passwortabfrage, angemeldete Nutzer vergeben beim
  Offline-Speichern keine PIN mehr. Wer sich auf einem Link ausdrücklich
  abmeldet, sperrt den Offline-Zugang auf diesem Gerät
  (`audioarchive_offline_locked[:token]`), bis er sich online wieder
  anmeldet. Ausgeschaltet verhält sich alles wie bisher (Link-Passwort bzw.
  PIN). Hinweis in der Verwaltung: Wer das Gerät hat, kann das Gespeicherte
  dann ohne Passwort hören.
- **App installieren (#27):** In Browsern mit eigenem Installieren-Dialog
  (Chrome, Edge, Samsung Internet, Opera) erscheint der Knopf erst, wenn der
  Browser `beforeinstallprompt` meldet – also nur, wenn die App installierbar
  und noch nicht installiert ist; ein Tipp öffnet sofort den Dialog statt der
  Anleitung. In Safari/Firefox bleibt die Anleitung (jetzt auch angemeldet
  ohne Nextcloud-Leiste). Innerhalb von Nextcloud führt der Knopf zu
  `…/app#install`; dort öffnet sich gleich das Fenster mit „📲 Jetzt
  installieren“ (ein Tipp ist nötig, Browser erlauben keine Installation ohne
  Nutzeraktion) bzw. nach 4 s ohne Meldung die Anleitung.

Geprüft in Nextcloud 35.0.1 (Sandbox, Playwright). Einspielen mit
Container-Neustart; keine Datenbank-Änderung, keine neuen Routen.

## 0.39.1: Leertaste = Abspielen/Pause

Wunsch von Henoch (Chat, 08.10.2026). Am Rechner schaltet die Leertaste
zwischen Abspielen und Pause um – sobald eine Aufnahme geladen ist und nicht
gerade in ein Feld (Suche, Kommentar, Editor) getippt wird. Die Seite scrollt
dabei nicht, und ein Knopf mit Fokus (z. B. die zuletzt angetippte Zeile)
wird nicht erneut ausgelöst. Nur `js/player.js` und die Versionsnummer in
`info.xml` geändert; Einspielen wie gewohnt.

## 1.0.0: Vorbereitung für den Nextcloud App Store

- **Store-Angaben in `info.xml`:** englische und deutsche Kurzbeschreibung und
  Beschreibung, Lizenz als SPDX `AGPL-3.0-or-later`, `website`, `bugs`
  (GitHub-Issues), `repository`, vier Bildschirmfotos (`screenshots/`, über
  raw.githubusercontent.com – funktionieren erst, wenn das Repo öffentlich
  ist), Nextcloud **33–36** (Store-Regel: höchstens neueste Fassung + 1;
  geprüft auf 33.0.8 und 35.0.1). Gegen `info.xsd` des Stores geprüft.
- **README neu** (englisch/deutsch, für Nutzer); dieses Entwicklungsprotokoll
  liegt jetzt unter `docs/ENTWICKLUNG.md`. Neu `CHANGELOG.md` im Format
  „Keep a Changelog“ – der Store übernimmt den Abschnitt `## <version>`.
- **`occ audioarchive:remove-data --force`:** löscht Tabellen, ihre Einträge
  in `oc_migrations` (Neuinstallation legt sie wieder an), App- und
  Nutzereinstellungen sowie App-Daten. Bewusst kein „uninstall“-Schritt in
  `info.xml`: Nextcloud führt diese schon beim **Abschalten** aus – auch beim
  automatischen Abschalten nach einem Server-Update – und hätte dabei alle
  Freigaben gelöscht. Kommentare bleiben (normale Dateikommentare).
- **`release.sh`:** baut aus dem Tag `v<version>` per `git archive` das
  Store-Archiv `build/audioarchive-<version>.tar.gz` (ohne `docs/`,
  `screenshots/`, `release.sh` – siehe `.gitattributes`), prüft oberste Ebene,
  `info.xml`, kein `.git`, Changelog-Abschnitt, und signiert mit
  `../.certificates/audioarchive.key` (prüft die Signatur gegen das
  Zertifikat, sobald `audioarchive.crt` daneben liegt).

## 1.0.1: Nextcloud 29 bis 36

- **Wunsch von Henoch:** Im Store soll auch Nextcloud 29–32 stehen →
  `min-version="29"`. Lizenz deshalb wieder `agpl`: Der Store nimmt
  SPDX-Bezeichner (`AGPL-3.0-or-later`) nur bei `min-version` ab 31 an
  (`info.xsd`).
- **Fehler auf Nextcloud 29 gefunden und behoben:** Der Player lud keine
  Skripte („Refused to load the script … Content Security Policy“). Nextcloud
  29 bildet das Nonce als `base64(gesamter Anfrage-Token)`, ab 30 nur aus dem
  hinteren Teil des Tokens. `PlayerPage::cspNonce()` richtet sich jetzt nach
  `OCP\Util::getVersion()`; ein vom Webserver gesetztes `CSP_NONCE` hat
  Vorrang (wie in Nextcloud selbst).
- Geprüft mit Playwright auf 29.0.16, 31.0.9, 33.0.8 und 35.0.1.


## 1.0.2: Anleitung in der App

Wunsch von Henoch (Chat, 10.10.2026): Anleitung für Nutzer und Administratoren
in der App, per Klick aus den Einstellungen, zusätzlich als PDF.

- **Zwei Anleitungen als Seite** (`ManualController`, Vorlage
  `templates/manual.php`, Inhalt `templates/manual/user.php` und `admin.php`,
  Stylesheet `css/manual.css`, Bilder `img/manual/`):
  - `/anleitung` – für Hörer und Nutzer, **öffentlich** (auch Hörer über einen
    Link ohne Konto; enthält nichts Vertrauliches)
  - `/anleitung/admin` – nur für Administratoren
  - Ohne Skripte, damit keine Reibung mit der CSP. Farben: Akzent- und
    Leistenfarbe der Gestaltung „Modern“ des Administrators; daraus abgeleitete
    Töne rechnet `manual.php` selbst aus (kein CSS `color-mix()`, das ältere
    Android-Geräte nicht kennen). Hell/Dunkel nach Gerät, Druckansicht A4.
  - Unterstützte Nextcloud-Versionen kommen aus `info.xml` (`getAppInfo`),
    damit die Admin-Anleitung bei neuen Versionen nicht veraltet.
- **PDF:** `/anleitung/pdf` und `/anleitung/admin/pdf` liefern die fertigen
  Dateien aus `manual/`. Erzeugt aus denselben Seiten mit Chromium
  (`docs/manual-pdf.py <nextcloud>/index.php <ausgabeordner>`, meldet sich als
  `admin`/`admin` an – Testumgebung). **Nach jeder Textänderung neu erzeugen.**
- **„Zurück zur App“:** In der installierten App fehlt die Browserleiste. Die
  App hängt deshalb `?back=<aktuelle Adresse>` an; der Server lässt nur
  Adressen dieser App zu (`safeBack`: muss mit dem Pfad von `page.index`
  beginnen, kein `//`, kein `..`, keine Steuerzeichen).
- **Knopf (i):** heißt jetzt „Hilfe“ und erscheint **immer** (Anleitung lesen,
  Als PDF). Mit E-Mail-Adresse oder Gruppe wie bisher „Hilfe und Kontakt“ mit
  Mail-Knopf bzw. Formular. Weitere Links: „App installieren“ →
  `#installieren`, Zahnrad → Anleitung.
- **Einstellungen:** Verwaltung oben „📖 Anleitung für Administratoren“,
  „⬇ Als PDF“, „Anleitung für Hörer und Nutzer“; neben jeder Überschrift ein
  „?“ zur passenden Sprungmarke (`#quellen`, `#oeffentlich`, `#freigaben`,
  `#darstellung`, `#funktionen`, `#hilfe-kontakt`, `#text`, `#kommentare`).
  Persönlich: neuer Abschnitt „Audio Archive – Anleitung“.
- **Offline:** Service Worker (Cache `audioarchive-shell-v13`) speichert die
  Anleitung ohne Abfrageteil samt Stylesheet und Bildern; `app.js` lädt sie
  einmal je App-Version voraus (`audioarchive_manual_cached`), sobald der
  Worker die Seite steuert. Offline setzt der Worker das Ziel von
  „Zurück zur App“ aus der aktuellen Adresse neu ein (`#m-back`).

Geprüft in Nextcloud 35.0.1 (Sandbox, Playwright, 38 Prüfungen): Verwaltung
(Links, alle „?“-Ziele vorhanden, Admin-PDF), Nutzer ohne Adminrecht (Admin-
Anleitung und -PDF gesperrt), öffentlicher Link (Hilfe → Anleitung → zurück
ohne neue Passwortabfrage), abgelehnte fremde Rücksprung-Adressen, offline
aus dem Speicher mit Gestaltung und richtigem Zurück, mit/ohne Kontakt.
Einspielen: Container-Neustart (neue PHP-Dateien und Routen); keine
Datenbankänderung.

## 1.0.3: Anleitung hält sich selbst aktuell

Wunsch von Henoch (Chat, 15.10.2026): „Bei Änderungen oder Anpassungen soll es
automatisch in der Anleitung angepasst werden.“ Umgesetzt auf drei Ebenen:

- **Einstellungen kommen aus dem Code** (`ManualContent`):
  - `settingsReference()` liest `templates/settings-admin.php` (Überschriften
    mit `$help('…')`-Sprungmarke, Schalter, Felder, Auswahlfelder samt
    Möglichkeiten, Knöpfe, alle `settings-hint`-Texte; dynamische Zeilen
    `…-state`/`…-owner` und ausgeblendete Elemente nicht). Abschnitt 5 der
    Admin-Anleitung und dessen Inhaltsverzeichnis entstehen daraus. Von Hand
    nur Ergänzungen je Abschnitt (`$extra` in `templates/manual/admin.php`).
  - `styleEditorReference()` liest den Editor der freien Gestaltung aus
    `js/style-tokens.js` (zwischen „Vorlagen“ und „Alles zurücksetzen“:
    `section`, `colorControl`, `rangeControl`, `selectControl`,
    `segmentedControl`, Hinweise, Vorlagen- und Schriftnamen). Admin-Anleitung
    „Freie Gestaltung im Einzelnen“, Nutzer-Anleitung „Eigene Darstellung“.
  - Browser-Liste „App installieren“ steht nur noch in
    `templates/parts/install-browsers.php` (Player und Anleitung).
  - Version, Nextcloud- und PHP-Mindestversion aus `info.xml`.
- **Einrichtung dieser Nextcloud:** `features()` – die Nutzer-Anleitung
  zeigt „bei euch eingeschaltet/ausgeschaltet“ und folgt Suchbereich,
  Offline ohne Passwort, Kontaktwegen. `?fassung=allgemein` zeigt die
  allgemeine Fassung („je nach Einrichtung“) – daraus entstehen die PDFs.
- **PDF nie veraltet:** `manual/pdf-quellen.txt` hält die Prüfsumme der
  Quellen (`ManualContent::sourcesHash`: Vorlagen, CSS, Verwaltungsseite,
  Editor, Browser-Liste, Bilder, Versionsangaben). Passt sie nicht, liefert
  `/anleitung/pdf` statt der Datei die Seite mit `?drucken=1` (Druckfenster,
  Skript mit CSP-Nonce, `PlayerPage::cspNonce()` jetzt öffentlich), und alle
  „Als PDF“-Knöpfe zeigen dorthin (ohne `download`). `release.sh` bricht ab;
  `docs/manual-check.sh` prüft Sprungmarken und PDFs.

**Ablauf je Version:** Texte prüfen (Hand-Teile in `templates/manual/*.php`),
`python3 docs/manual-pdf.py <nextcloud>/index.php`, `sh docs/manual-check.sh`.
Da die Versionsnummer in die Prüfsumme eingeht, muss das bei **jeder**
Version geschehen – sonst bietet die App die Druckfassung an.

Geprüft in Nextcloud 35.0.1 und 29.0.16 (Sandbox, Playwright): jeweils 18
neue Prüfungen (alle Beschriftungen der Verwaltung und des Editors stehen in
der Anleitung; ein neu eingefügter Schalter und ein neuer Regler erscheinen
sofort; veraltete PDF → Druckfassung mit Druckfenster; Nutzer-Anleitung
folgt dem Umschalten von Herunterladen und Suchbereich; allgemeine Fassung;
Browser-Liste gleich) plus die 38 Prüfungen aus 1.0.2.
Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.0.4: Nächster Titel bei gesperrtem Bildschirm, Unterbrechungen im Auto

Meldung von Henoch (Chat, 05.11.2026): Bei gesperrtem Bildschirm springt die
Wiedergabe nicht immer zum nächsten Titel (Apple und Android, gestreamt,
geöffnete App ok). Mit CarPlay und laufendem Google Maps (Ansagen an)
pausiert sie bei Ansagen und bleibt pausiert.

Befund im Code (Ursachen sind **Vermutung**, am Gerät nicht nachgestellt):
- `loadTrack()` rief `audio.play().catch(() => {})` – lehnt der Browser den
  Start im Hintergrund ab, blieb der Titel ohne jede Spur stehen.
- Jede `pause` außerhalb des Neuladens setzte `shouldPlay = false`. Eine
  Pause durch das System (Ansage, Anruf) war damit endgültig.
- Schätzt der Browser die Laufzeit (VBR-MP3) zu lang, bleibt die Wiedergabe
  kurz vor dem Ende stehen, ohne `ended`. Gerettet hat das nur der
  20-s-Wächter (`setInterval`) – der läuft bei gesperrtem Bildschirm oft nicht.

Änderungen (`js/player.js`):
- `startPlayback(grund)`: Ablehnung (außer `AbortError`) wird protokolliert
  und bis zu dreimal nachgeholt (0,8 / 2,5 / 6 s), außerdem beim
  Sichtbarwerden der App, solange `shouldPlay` gilt. Genutzt beim
  Titelwechsel, Neuladen, MP3-Fassung und Play.
- Eigene Pause (`Player.pause/stop`, Media-Session-Stopp) setzt `ownPauseAt`.
  Eine andere Pause gilt als Systempause; `resumeAfterInterruption` merkt,
  ob vorher gespielt wurde. `navigator.audioSession` (`statechange`): Wechsel
  aus `interrupted` → von selbst weiterspielen. Ohne diese Schnittstelle
  bewusst **kein** Fortsetzen (Kopfhörer ab / Auto aus darf nicht wieder
  losspielen). `play`-Ereignis setzt `shouldPlay = true` (auch wenn das System
  selbst fortsetzt).
- Titelende in `advanceAfterEnd()`; `trackSerial` verhindert doppeltes
  Weiterschalten. `checkTailStall()` bei `waiting`/`stalled`/`suspend` und im
  Wächter: in den letzten 2,5 s 4 s ohne Fortschritt → nächster Titel.
- Protokoll unter Angaben (i) heißt jetzt „Protokoll (Befehle und
  Wiedergabe)“, bis 100 Einträge gespeichert, 40 gezeigt, mit Zusatzangabe
  (z. B. `NotAllowedError · Titelwechsel`, „Sitzung: interrupted“).

Geprüft (Sandbox, Chromium/Playwright, Testseite mit `player.js` und
nachgebauter Audio-Sitzung): Titelende → nächster Titel; Systempause bei
Unterbrechung → setzt nach deren Ende fort; eigene Pause → bleibt pausiert;
einmal abgelehnter Start → zweiter Versuch spielt; Hänger 1,5 s vor dem
gemeldeten Ende → nach 4 s nächster Titel. **Nicht geprüft:** echtes
iPhone/Android bei gesperrtem Bildschirm, CarPlay mit Google Maps – dafür ist
das Protokoll da.
Einspielen: Container-Neustart (Anleitungs-Vorlage ist PHP, info.xml geändert); keine
Datenbankänderung.

## 1.0.5: Texte je Bereich, Hinweis schließbar, Download rechts

Wünsche von Henoch (Chat, 06.11.2026): Angemeldet blieben über „Meine
Dateien“ Titel, Zusatzzeile und Hinweis der gemeinsamen Aufnahmen stehen.
Entscheidung: eigene Texte (Zahnrad) gelten nur noch für „Meine Dateien“;
Hinweis mit ✕ schließbar, per Verwaltung aber auch dauerhaft. Außerdem lag
das Download-Zeichen auf dem Telefon unter dem Play-Zeichen; soll rechts sein.

- `PlayerPage::build()`: angemeldet ohne Link → Titel/Zusatzzeile der
  Verwaltung (Seite, installierte App); `homeTitle`/`homeSubtitle`/
  `homeNotice` = eigene Werte (bereinigt per RichText). `notice()` liefert
  angemeldet den Text der Verwaltung, nicht mehr den eigenen.
- `Appearance::incomingLook()`: Freigabe ohne eigenen Titel → Titel/Zusatz-
  zeile der Verwaltung statt der eigenen Texte.
- `app.js`: `Incoming.applyLookFor('home')` → `Look.show({title, subtitle}, 'home')`
  (Vorgabe „Meine Dateien“); `setNoticeArea()` wählt den Text.
  ✕ (`.notice-close`) merkt eine Prüfsumme von Text+Link in
  `localStorage.audioarchive_notice_closed` (max. 50).
- Neuer Schalter `notice_closable` (Vorgabe an) in der Verwaltung („Text lässt
  sich mit ✕ ausblenden“), gilt für alle Texte.
- Zahnrad: „Texte für „Meine Dateien““, Platzhalter „Meine Dateien“/leer.
- CSS: `.row-download` ganz rechts (`order`, im Telefon-Raster eigene Spalte
  `dl` hinter `fav`).

Geprüft in Sandbox-NC 34.0.3 (Playwright, Telefonbreite 390 px, Nutzer bob):
gemeinsame Aufnahmen = Texte der Verwaltung; „Meine Dateien“ = „Meine
Dateien“, keine Zusatzzeile, eigener Text; zurück = Verwaltung; ✕ blendet
aus, bleibt nach Neuladen weg; geänderter Text bei abgeschaltetem Schalter
ohne ✕ sichtbar; Download rechts vom Stern. Keine Skriptfehler.
Einspielen: Container-Neustart (PHP geändert); keine Datenbankänderung.

## 1.0.6: Keine Server-Abstürze mehr beim schnellen Titelwechsel

Gemeldet von Henoch (Chat, 06.11.2026, Vikunja #66) mit dem Protokoll des
Containers `nextcloud-aio-nextcloud`: ab 12:44 Uhr laufend
`child … exited on signal 11 (SIGSEGV)` (ca. 230-mal in gut einer Stunde),
davor einmal `TypeError: smbc…`, dessen Protokollierung selbst mit
`Class "OCP\Log\BeforeMessageLoggedEvent" not found` scheiterte (Zeichen
dafür, dass der Prozess schon abgebaut wurde). Henoch hatte über 20-mal den
Titel gewechselt.

Ursache: `RangeStreamResponse` setzte `ignore_user_abort(false)`. Bricht der
Browser die Übertragung ab (Titelwechsel, Spulen), beendet PHP das Skript
beim nächsten Schreiben – das `fclose()` am Ende läuft nicht mehr, der
Datenstrom wird erst beim Abbau des Prozesses geschlossen. Bei externem
SMB-Speicher ist die SMB-Verbindung dann oft schon weg: TypeError bzw.
Absturz in der SMB-Bibliothek.

- `RangeStreamResponse::callback()`: `ignore_user_abort(true)`; die Schleife
  endet selbst über `connection_aborted()`; Lesen in `try`, Schließen im
  `finally` (`closeHandle()`, genau einmal, Fehler abgefangen). Gilt auch
  für die 304-Antwort.

Geprüft in Sandbox-NC 34.0.3: voller Abruf byte-gleich, Range 206
byte-gleich, 30 schnelle Titelwechsel (Abruf nach 500 KB abgebrochen),
danach normale Wiedergabe, keine Fehler im Nextcloud-Protokoll. Zusätzlich
die Klasse allein mit protokollierendem Datenstrom: Datei wird bei Abbruch im
normalen Ablauf geschlossen (alte Fassung: erst beim Abbau des Prozesses).
SMB nicht nachgestellt. Henoch sah das Problem auch auf seinem Unraid-Server
ohne SMB – dort Wirkung nach dem Einspielen beobachten.
Einspielen: Container-Neustart (PHP geändert); keine Datenbankänderung.

## 1.1.0: Ordner-Download in der Zeile, Ordner im Player

Wünsche von Henoch (Chat, 17.11.2026, Vikunja #29 und #69): Ordner sollen
sich wie einzelne Aufnahmen direkt in der Zeile herunterladen lassen; beim
Hören soll sichtbar sein, in welchem Ordner die Aufnahme liegt.

- `app.js`: neue Hilfsfunktion `downloadButton(href, dateiname, text)` für
  `.row-download` (Aufnahmen und Ordner). Ordnerzeilen der Liste bekommen den
  Knopf, wenn `features.folderDownload` an ist und eine Verbindung besteht
  (Ziel `AudioArchive.zipUrl()`, Server prüft wie bisher). Suche und Favoriten
  zeigen – wie bei Aufnahmen – keinen Download-Knopf.
- `player.js`: Zusatzzeile beginnt mit dem Ordner (`.context-folder` mit
  Ordner-Symbol), danach Künstler und Album; im Vollbild je eine Zeile.
  Name über `Player.setFolderLabeler()` (app.js: letzter Ordnername wie in
  der Liste, ganz oben der Name der Quelle). Antippen ruft
  `Player.onOpenFolder()` → `navigate(ordner, quelle)`; im Vollbild erst
  schließen (Verlaufsschritt), dann nach 450 ms öffnen.
- Anleitung (Nutzer): Abspielen und Herunterladen ergänzt.

Geprüft in Sandbox-NC 34.0.3 (Playwright, 420 px und 1280 px): ZIP über die
Ordnerzeile lädt `Konzerte.zip` mit Inhalt, Zeile öffnet sich dabei nicht;
Zusatzzeile „Teil 1 · Künstler · Album“, auch bei Start aus der Suche;
Antippen öffnet den Ordner aus der Leiste und aus dem Vollbild. Keine
Skriptfehler. Nicht geprüft: echte Telefone, Freigabe-Links.
Einspielen: Container-Neustart empfohlen (Anleitungs-Vorlage ist PHP,
OPcache); keine Datenbankänderung.

## 1.2.0: Admin-Link wandert in die App, Namensmuster für Freigaben

Wünsche von Henoch (Chat, 17.11.2026, Vikunja #68 und #67). Antworten auf
die Rückfragen: „Links, die in den Admin-Einstellungen erstellt wurden,
sollen in die App wandern“ und „Es soll viele Möglichkeiten geben“.

**Admin-Link (#68)**
- Bereich „Öffentlicher Zugang“ aus `templates/settings-admin.php` und
  `js/settings.js` entfernt (auch Ersatzbild-Auswahl und „Hörer über den
  öffentlichen Link dürfen kommentieren“). „Angemeldet bleiben“ steht jetzt
  unter „Freigaben durch Nutzer“.
- `AdminLinkMigration` (aufgerufen von `Version10200Date20261117200000`,
  läuft einmal, Kennung `admin_link_migrated`): legt eine Link-Freigabe mit
  gleichem Token und **gleichem Passwort-Hash** an (`setPasswordHash()`),
  Ersteller/Besitzer = Besitzer des gemeinsamen Ordners, Funktionen aus der
  Verwaltung (Offline, Download, ZIP, `public_comments`, Ersatzbild samt
  eigenem Bild über `BackgroundImage::copy()`), Einstellung
  `fromAdmin = true`. Abgeschaltet oder ohne Passwort → als abgelaufen.
  Danach `public_token`/`public_password_hash` gelöscht, `public_enabled` aus.
- `fromAdmin`: nur vom Server gesetzt (Controller überschreibt den Wert);
  Titel/Zusatzzeile wie die Verwaltung, Wurzelname = „Name des gemeinsamen
  Ordners“, gemerkte Anmeldungen der Art `admin` gelten weiter
  (`ShareService::hasAccess`).
- App: `adoptAdminOffline()` übernimmt einmal je Gerät das offline
  Gespeicherte (Verzeichnis, Prüfwert, Sperre, Cache-Einträge ohne `s=`
  werden mit `s=<token>&` kopiert).
- Der alte Admin-Pfad (`AccessGuard`, `PublicPlayerController`) bleibt als
  Rückfall stehen, falls die Übernahme scheitert.

**Namensmuster (#67)**
- `js/name-rules.js` (`AANameRules`): Muster mit Platzhaltern (`{x}`,
  `{x:3}`, `{x:Zahl}`, `{x:Buchstaben}`, `{x:Wort}`, `{x:Datum}`; `{Datum}`
  ist immer ein Datum), Anzeige-Vorlage (`{Datum:kurz|Jahr|Monat|Tag|iso}`,
  `{x:groß|klein|Anfang}`, `{Name}`), Werte-Ersetzung je Zeile
  (`alt = neu`, `Platzhalter.alt = neu`), gilt für Dateien/Ordner/beides,
  Unterstriche → Leerzeichen. Erste passende Regel gilt.
- Gespeichert in den Einstellungen der Freigabe (`nameRules`, bereinigt in
  `ShareService::normalizeNameRules`, höchstens 30 Regeln). Link-Seite:
  `data-name-rules`; mit mir geteilt: `incoming().nameRules`.
- Anzeige: Liste, Suche, Favoriten, Pfad, Ordnerbaum, Player
  (`Player.setNameFormatter`, Titel aus den Tags hat Vorrang). Sortieren und
  Suchen weiter nach echten Namen.
- Freigabe-Formular: Abschnitt „Namen anzeigen (Muster)“ mit Vorschau an den
  Namen des geöffneten Ordners.

Geprüft in Sandbox-NC 34.0.3 (Playwright): Update 1.1.0 → 1.2.0 mit
aktivem Admin-Link (Passwort, 30 Tage, ein Ordner offline gespeichert):
Freigabe 1 mit Token/Hash, Hörer ohne erneute Passworteingabe, Titel und
Wurzelname wie vorher, offline (Netz aus) Ordner weiter da. Verwaltung ohne
Skriptfehler, Speichern geht. Muster am Link und an einer Freigabe an
Personen (bob) richtig angezeigt, eigene Ansicht unverändert, Player-Titel
nach Muster. `fromAdmin` lässt sich über die API nicht setzen.
Einspielen: Container-Neustart (PHP geändert); keine Tabellenänderung, die
Übernahme läuft beim Update (`occ upgrade` bzw. Aktualisieren im App Store).

## 1.2.1: Suche nach angezeigten Namen, Ordner-Muster überall

Wunsch von Henoch (Chat, 17.11.2026, Vikunja #67): Die Muster sollen auch
für Ordner funktionieren; die Suche soll nur nach den neuen Datei- und
Ordnernamen suchen.

- `lib/Service/NameRules.php`: dieselben Regeln wie `js/name-rules.js` in
  PHP (Änderungen immer in beiden Dateien gleich machen). Gleichlauf an
  Beispielen geprüft (Kürzel, Datum, Werte, `{Name:groß}`, Ordnerregel).
- `ListController::search`: mit Mustern der Freigabe (`scope.share`) wird
  in den angezeigten Pfaden gesucht (`NameRules::showPath`, jeder Ordner
  und die Aufnahme nach den Mustern); Titel/Künstler/Album zählen weiter.
- App: Suche ohne Verbindung ebenso (`shownPath()`).
- Ordner-Muster auch für den eigenen Ordner der Freigabe: Seitentitel eines
  Links ohne eigenen Titel (`PlayerPage::shareFolderName`) und Name unter
  „Mit mir geteilt“ (`ShareController::incoming`).
- Gleichlauf: `spaces` gilt in JS jetzt auch ohne gespeicherten Wert (wie
  auf dem Server).

Geprüft in Sandbox-NC 34.0.3: Link mit Mustern – „Gottesdienst“, „Psalm 23“,
„05.2026“, „Jugendstunde“ finden; „GDB“, „2026_05“, „JUG_2026“ finden nichts.
Freigabe an bob: Name „05.2026“ in Seitenleiste und Pfad. Ohne Verbindung
gleiche Ergebnisse im gespeicherten Ordner. Keine Skriptfehler.
Einspielen: Container-Neustart (PHP geändert); keine Datenbankänderung.

## 1.2.2: Ordner der laufenden Aufnahme farbig, Datum „Jahr_Monat“, schneller

Wünsche von Henoch (Chat, 17.11.2026, 22:05/22:06): Ordner wie
„2026_05_mp3“ sollen „Mai 2026“ heißen (Sortierung nach dem echten Namen
bleibt), „GBO_260517_So_mp3_a“ soll „17.05 Sonntag Vormittag“ heißen – ohne
dass es langsamer wird. Beim Durchblättern sollen die Ordner der laufenden
Aufnahme farbig markiert sein. Künstler wird weiter durchsucht (bestätigt).

- Fehler: `parseDate()` (JS und PHP) las „2026_05“ mit der ersten Form als
  Monat 0 und gab auf. Jetzt jede Schreibweise einzeln, die erste gültige
  gewinnt. `{Datum}_mp3` → „Mai 2026“.
- Tempo: Werte-Listen werden je Text nur einmal zerlegt, Ergebnisse je Name
  gemerkt (JS: `WeakMap` je Regelliste, PHP: statischer Speicher je
  Anfrage, beide höchstens 20 000 Einträge). Messung: 10 000 Namen in JS
  ~5 ms, 10 000 dreiteilige Pfade in PHP ~50 ms (vorher ~75 bzw. ~200 ms);
  Suchanfrage in der Test-NC ~20 ms.
- Markierung: `markPlayingFolders()` setzt `.has-playing` an Ordnerzeilen
  (`data-dir-source`/`data-dir-path`) und Baum-Einträgen
  (`data-tree-source`/`data-tree-path`), deren Pfad die laufende Aufnahme
  enthält; aufgerufen nach `renderEntries()` und bei jedem Titelwechsel,
  neue Baum-Einträge markieren sich selbst. Nur Klassen, kein Neuaufbau.

Beispielregeln (in der Anleitung):
- `{Datum}_mp3` → `{Datum}` (Ordner)
- `{Ort:3}_{J:2}{M:2}{T:2}_{Tag}_mp3_{Zeit}` → `{T}.{M} {Tag} {Zeit}`,
  Werte `Tag.So = Sonntag`, `Zeit.a = Vormittag`, `Zeit.b = Nachmittag`

Geprüft in Sandbox-NC 34.0.3: Liste zeigt „April 2026“, „Mai 2026“,
„10.05 Sonntag Vormittag“, „17.05 Sonntag Vormittag/Nachmittag“ in der
Reihenfolge der echten Namen; Suche „Mai 2026“, „Sonntag Vormittag“,
„Testsprecher“ findet, „GBO“ nicht. Markierung in Liste und Baum folgt dem
Titelwechsel. Keine Skriptfehler.
Einspielen: Container-Neustart (PHP geändert); keine Datenbankänderung.

## 1.2.3: Namensmuster – Teil nur bei mehreren gleichen Namen

Wunsch von Henoch (Chat, 17.11.2026, 22:37): Gibt es an einem Datum nur
einen Gottesdienst (nur a, b oder c), soll man sagen können, dass dann
nichts angehängt wird.

- Neuer Zusatz `{x:mehrere}`: x entfällt, wenn im selben Ordner kein Name
  derselben Regel existiert, der in allen anderen Platzhaltern gleich ist
  und sich nur in x unterscheidet. Optionale Klammern `[ … ]` entfallen,
  wenn alle Platzhalter darin leer sind. Zusätze kommasepariert.
- Engine (JS und PHP gleich): `match()`, `applyAll(regeln, namen, art)`
  gruppiert je Regel und Platzhalter (O(n)), `render(..., hidden)`.
  JS merkt die Ergebnisse je Regelliste (`context`), sodass `apply()` für
  Pfad, Seitenleiste und Player denselben Namen liefert;
  `remember()` übernimmt die vom Server berechneten Namen der Suchtreffer.
- App: `seedNames()` in `renderEntries()`, beim Laden der Seitenleiste und
  in der Offline-Suche; `rememberShown()` für Server-Suchtreffer.
- Server: Suche rechnet je Ordner einmal `applyAll` (Ordner, Dateien) und
  sucht im so angezeigten Pfad; Treffer bekommen `shown`. Ordner der
  Freigabe selbst: `NameRules::showFolder()` mit den Nachbarn im
  übergeordneten Ordner (Titel des Links, „Mit mir geteilt“).
- Formular-Vorschau rechnet mit allen Namen des Ordners.

Beispiel: Anzeige `{T}.{M} {Tag}[ {Zeit:mehrere}]` → „10.05 Sonntag“,
„17.05 Sonntag Vormittag“, „17.05 Sonntag Nachmittag“.

## 1.2.4: Muster-Vorschau mit Unterordnern, Namen ausprobieren

Rückmeldung von Henoch (Chat, 18.11.2026, 08:59, mit Bildschirmfoto): Die
Vorschau durchsucht keine Unterordner – seine GBO-Ordner liegen in den
Monatsordnern, also zeigte sie „passt noch kein Name“. Außerdem war die
neue Regel unklar (er schrieb `{-}` für einen festen Bindestrich).

- Neuer Endpunkt `GET /api/names` (`ListController::names`): Namen von
  Ordnern und Aufnahmen des geöffneten Ordners samt Unterordnern, je Ordner
  gruppiert (höchstens 400 Ordner, 4000 Namen, Tiefe 8), nur aus dem
  Dateisystem – schnell.
- `AANameRules.editor(regeln, beispiele, loadGroups)`: Vorschau rechnet je
  Ordner mit `applyAll` (für `{x:mehrere}`), zeigt bis zu 8 Treffer mit
  Ordner, die Anzahl, und hat das Feld „Namen ausprobieren“.
- Hinweistext: feste Zeichen ohne Klammern (`{J:4}-{M:2}-{T:2}`); `{-}`
  funktioniert zwar (Platzhalter „-“ mit beliebigem Text), ist aber nicht
  nötig.

Geprüft in Sandbox-NC 34.0.3 mit `2026_05_mp3/GBO_2026-05-17_So_mp3_a|b`
und `…10_So_mp3_a`: Vorschau „10.05 Sonntag“, „17.05 Sonntag Vormittag“,
„17.05 Sonntag Nachmittag“ (in 2026_05_mp3), Ausprobieren „GBO_2026-06-07_So_mp3_b“
→ „07.06 Sonntag Nachmittag“; Henochs Muster mit `{-}` ergibt dasselbe.

## 1.3.0: Verwaltung entschlacken – Quellen, Text und Aussehen in die Freigaben

Wunsch von Henoch (Chat, 18.11.2026, 09:16–09:18): Aus der Verwaltung sollen
**Quellen**, **Text über den Aufnahmen** und **Darstellung** verschwinden und
in die Freigaben wandern; keine „Gemeinsamen Aufnahmen“ aus der Verwaltung
mehr. Entscheidungen auf Rückfragen: Quellen werden beim Update Freigaben an
alle angemeldeten Nutzer; die Darstellung wird in die bestehenden Freigaben
kopiert; „Nutzer dürfen Gestaltung wählen“ und „Text mit ✕ ausblendbar“
bleiben in der Verwaltung (✕ zusätzlich je Freigabe). Zum Aussehen der
eigenen Ansicht (Antwort von Henoch, 18.11.): das bisherige Aussehen beim
Update in die persönlichen Einstellungen jedes Nutzers kopieren
(Möglichkeit b) – für die Nutzer ändert sich nichts.

- **Mitgliedsart `all`** (`ShareService::MEMBER_ALL`, Kennung `*`): Freigabe an
  alle angemeldeten Nutzer, nur Administratoren dürfen sie wählen (bleibt
  beim Bearbeiten durch andere erhalten). Kästchen „Alle angemeldeten
  Nutzer“ im Teilen-Formular, 🌐 in Listen. `isForAll()`, `noticeClosable()`,
  Einstellung `noticeClosable` ('' = Vorgabe, 'yes', 'no').
- **Verwaltungsseite:** Quellen, Darstellung (Gestaltung, Farben, freie
  Gestaltung, Hintergrund) und Text entfernt. Übrig unter „Darstellung“:
  „Nutzer dürfen Gestaltung und Hintergrundbild selbst wählen“ und „Text …
  mit ✕ ausblendbar“ (Vorgabe).
- **Migration** `Version10300Date20261118100000` → `AdminSettingsMigration`
  (läuft einmal, Kennung `admin_settings_migrated`; ein Fehler bricht das
  Update nicht ab):
  0. Eigene Ansicht: Gestaltung („Vom Administrator“ wird
     „Benutzerdefiniert“ mit dessen Werten), Farben und Hintergrundbild der
     Verwaltung in die persönlichen Einstellungen jedes Nutzers, der sich
     schon angemeldet hat (`callForSeenUsers`) und dort nichts Eigenes hat –
     nur, was vom Standard abweicht. Mit übernommenen Farben wird
     „Modern“ eingetragen, sonst stünde im Zahnrad „Standard“ markiert.
     Ist „Nutzer dürfen Gestaltung wählen“ aus, wirkt das erst nach dem
     Einschalten (Hinweis im Update-Protokoll).
  1. Links ohne eigenes Aussehen bekommen Gestaltung, Farben und
     Hintergrundbild der Verwaltung fest eingetragen.
  2. Freigaben ohne eigenen Text bekommen den Text der Verwaltung (mit Link).
  3. Gemeinsamer Ordner und weitere Quellen → interne Freigaben an alle, im
     Namen des Ordner-Besitzers, Weiterteilen erlaubt, Titel = Name der
     Quelle. Links darauf: beim Besitzer `home` + Pfad, sonst wie
     Weitergeteiltes (`viaShare`). Titel bestehender Freigaben werden nicht
     kopiert (der Ordnerbaum zeigte sonst den Titel statt des Ordnernamens).
  Merkt `source_moves` ({"shared": id, "src:1": id}) und
  `source_move_owners` (Besitzer und Pfad je Quelle).
- **Übernahme im Browser:** `PlayerPage::sourceMovesFor()` liefert je Nutzer
  das Ziel – `5` (= `in:5`) bzw. beim Besitzer `"home:<ordner>"`.
  `config.js` zieht Offline-Verzeichnis (samt `source`/`path`/`key` der
  Einträge) und Hörstellen um, `app.js` (`adoptSourceMoves`) die Aufnahmen und
  Ordnerlisten im Cache (Listen-JSON mit neuer Quelle und Pfaden). Alte
  Einträge werden entfernt – vorher erschien offline der frühere Ordner
  doppelt im Baum. Startquelle = frühere gemeinsame Freigabe; alte
  `#open=shared|…`-Links funktionieren.
- **Hintergrundaufgabe** `ReadMetadata`: liest jetzt auch die Freigaben an
  alle (vorher nur die Quellen der Verwaltung, die es nicht mehr gibt).
- **Zahnrad:** „Vorgabe – Wie vom Administrator“ heißt „Standard –
  Standard-Aussehen der App“.
- **Anleitung:** Nutzer (Ordnerbaum, Teilen an alle, ✕ je Freigabe,
  Darstellung) und Verwaltung (Ersteinrichtung neu, Hinweis zum Update auf
  1.3, Kommentare, Hintergrundaufgabe, Fragen), neues Bild `admin.jpg`.

Geprüft in Sandbox-NC 34.0.3 (Playwright), Update von 1.2.4 mit gemeinsamem
Ordner (admin), weiterer Quelle (Besitzer bob), Text mit Link, Farben,
Hintergrundbild, Admin-Link mit Passwort, Link von bob auf den gemeinsamen
Ordner, Links auf die weitere Quelle, Nutzer mit eigener Gestaltung
(„Klassisch“ bleibt), nie angemeldetem Nutzer (unverändert) und
Offline-Daten von drei Nutzern (Empfänger beider Quellen und Besitzer):
eigene Ansicht vor/nach gleich, Zahnrad zeigt „Modern“ mit den Farben,
vier Link-Seiten spielen ab, Offline ohne Netz spielen alle drei ab der
gemerkten Stelle, keine Skriptfehler.
Einspielen: Container-Neustart; Datenbank-Update (`occ upgrade`) nötig.

## 1.4.0: Namen einfacher – Baukasten, Datum frei, Regeln je Ordner

Wunsch von Henoch (Chat, 18.11.2026, 13:53): Die Namensmuster sind zu
kompliziert; die App ist weltweit nutzbar, feste Datumsregeln passen nicht;
Bausteine als Tabelle in Formular und Anleitung; mehr Freiheit für einzelne
Ordner und Dateien. Entscheidungen auf Rückfragen: Baukasten +
Expertenfeld; Datum frei wählbar (Format und Sprache); Gültigkeit für ganze
Freigabe, bestimmten Ordner, einzelne Datei/Ordner, Ausnahmen, nur
Dateien/Ordner, bestimmte Ebene; nur die Namensmuster umbauen (Vikunja #72).

- **Regeln** (`js/name-rules.js`, `lib/Service/NameRules.php`, gleich gebaut
  und gegeneinander getestet): neue Felder `lang` ('' = Sprache des Hörers;
  fehlt bei alten Regeln = Deutsch wie bisher), `where` {path, sub}, `level`,
  `except`, `builder`; eigene Namen als `{kind: 'name', target, path, name}`
  in derselben Liste, gehen allen Regeln vor. Pfade relativ zum geteilten
  Ordner; Dateien werden auch ohne Endung erkannt.
- **Datum:** `{x:"T. MMMM JJJJ"}` bzw. `{x:TT.MM.JJJJ}` – Bausteine T/TT, M/MM,
  MMM/MMMM, JJ/JJJJ, WW/WWWW (auch D/DD, Y/YY/YYYY), `'Text'` bleibt; Namen
  über `Intl.DateTimeFormat` bzw. `IntlDateFormatter` (Rückfall Deutsch).
  Nur Jahr+Monat: Tag und Wochentag entfallen samt Trennzeichen.
- **Aufrufe mit Pfad:** `apply(rules, name, kind, path)`,
  `applyAll(rules, names, kind, parent, realNames)`, `remember(…, path)`;
  in `app.js` alle `prettyFolderName`/`fileLabel`/`seedNames`/`shownPath`/
  `prettyPath` mit vollem Pfad; Server-Suche (`ListController::search`) mit
  Ordnerpfad und echten Dateinamen; `showFolder` = Pfad ''.
- **Baukasten** im Teilen-Formular: Beispiel zerlegen (`splitSample`: an
  `_ - .` und Leerzeichen, Datum am Stück, Endungen wie „mp3“ = immer gleich),
  Teile verbinden/teilen, Anzeige aus Teilen + Text (zwischen zwei Teilen
  automatisch ein Leerzeichen; „nur wenn mehrere“ setzt `[ … ]`), Werte
  übersetzen (gefundene Werte je Teil), Bereich/Ebene/Ausnahmen mit
  Vorschlagslisten aus `/api/names`, eigene Namen, Übersichtstabelle.
  `generate()` erzeugt Muster/Anzeige/Werte; Änderungen im Expertenfeld
  schalten den Baukasten für die Regel aus.
- **Startliste:** Kommen die Regeln einer Freigabe erst nach dem ersten
  Zeichnen (Start direkt in der Freigabe seit 1.3.0), zeichnet `Incoming.load`
  Liste und Pfad neu.
- **Server:** `ShareService::normalizeNameRules` übernimmt die neuen Felder
  (höchstens 30 Regeln + 500 eigene Namen, `builder` ≤ 20 KB).

Geprüft in Sandbox-NC 34.0.3: alte Regeln gleiche Anzeige wie 1.3.0 (auch bei
englischer Browsersprache), JS = PHP in 14 Fällen (Bereich, Ebene, Ausnahme,
eigene Namen, Formate in de/en/fr/es), Henochs GBO-Regel nur per Baukasten →
„10.05 Sonntag“, „17.05 Sonntag Vormittag/Abend“ bei bob, auf der Link-Seite
und in der Server-Suche; alte Regel im Expertenbereich.
Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.5.0: Teilen-Formular mit Tabs, offen beim Durchklicken

Wünsche von Henoch (Chat, 18.11.2026, 14:31): Werte direkt beim Teil der
Regel festlegen; Formular in Tabs; beim Durchklicken der Unterordner offen
lassen – nur innerhalb des geteilten Ordners. Entscheidungen auf Rückfragen:
Tabs Zugang · Funktionen · Aussehen · Namen; Namen live mit ungespeicherten
Regeln; beim Verlassen nachfragen; „+ Wert“ für weitere Werte (Vikunja #73).

- **Werte im Teil** (`js/name-rules.js`): Text-Teile zeigen „Anzeigen als“
  mit den gefundenen Werten (`foundValues`) und „+ Wert“; der frühere
  Schritt 4 entfällt. Gespeichert wie bisher in `builder.values` → `map`.
- **Tabs** (`openForm` in `js/app.js`): die vier Gruppen werden zu Bereichen
  mit Tab-Leiste (`.panel-tabs`, auf dem Handy waagerecht verschiebbar);
  Fehler öffnen den passenden Tab; der zuletzt gewählte Tab bleibt beim
  nächsten Bearbeiten.
- **Offen bleiben:** `formState` {source, path, dirty, save}. `onFolderLoaded`
  schließt nicht, solange `inScope()`. `navigate()` und `popstate` fragen über
  `shareGuard` – ohne Änderungen wird still geschlossen, sonst Dialog
  `.aa-confirm` (Speichern / Verwerfen / Abbrechen). Speichern ist jetzt
  `doSave()` mit Rückgabewert.
- **Live-Vorschau:** Der Baukasten meldet Änderungen (`editor(…, onChange)`,
  gebündelt 250 ms); `namePreview` {source, rules} hat in `nameRulesFor()`
  Vorrang. Die Regeln werden auf Pfade der aktuellen Ansicht umgerechnet
  (`scopedRules`: Bereich = geteilter Ordner, Ausnahmen und eigene Namen mit
  dessen Pfad davor). Liste, Pfad und `Tree.relabel()` zeichnen neu.

Geprüft in Sandbox-NC 34.0.3 (Playwright): Tabs, „+ Wert“ Mo → Montag
gespeichert, Unterordner mit offenem Formular und Live-Namen in der eigenen
Ansicht, Verlassen → Dialog (Abbrechen bleibt, Verwerfen wechselt, Speichern
speichert und wechselt), ohne Änderungen kein Dialog, neuer Link bleibt offen,
Handy-Breite 390 px.
Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.5.1: Store-Bilder aktuell

Wunsch von Henoch (Chat, 19.11.2026, 08:25): Die Store-Bilder stammten noch
von 1.0.0 (unten „Version 1.0.0“, Verwaltung mit den seit 1.3.0 entfernten
Quellen). Sie sollen bei jeder Version aus dem Test neu entstehen; das erste
Bild blau in der Nextcloud-Optik.

- **`docs/screenshots.py`** (nur Entwicklung, nicht im Store-Archiv): legt in
  der Test-Nextcloud Demo-Aufnahmen mit Cover, die Testnutzerin „Anna“ und
  eine Freigabe „Gemeinsame Aufnahmen“ an alle an (mehrfach aufrufbar) und
  schreibt die vier Bilder aus `info.xml` nach `screenshots/`:
  1. Bibliothek am Rechner, eingebettet in Nextcloud, Gestaltung
     „Klassisch“ (Standard-Blau) – plus `1-library-small.png`
  2. installierte App am Telefon: Liste und Vollbild-Player nebeneinander
     (Gestaltung „Modern“)
  3. „Diesen Ordner teilen“ → „Neuer Link“ mit den Tabs
  4. Einstellungen der Verwaltung
- Aufruf: `python3 docs/screenshots.py --nc <nextcloud-verzeichnis>`
  (Adresse mit `--url`, Standard `http://127.0.0.1:8080/index.php`).
  Chromium bekommt `LANG/LC_ALL=de_DE`, sonst zeigen Datumsfelder
  `mm/dd/yyyy`.
- Das Skript schreibt `screenshots/version.txt`; **`release.sh` bricht ab**,
  wenn sie nicht zur Version in `info.xml` passt – so kann keine Version mit
  alten Bildern in den Store.
- **Store-Zwischenspeicher:** Der Store zeigt die Bilder über
  `usercontent.apps.nextcloud.com/<Adresse in Base64>` mit
  `Expires: 2038` – nach dem Push lieferte er weiter das alte Bild (GitHub
  schon das neue). Deshalb zeigen die Adressen in `info.xml` ab 1.5.1 auf den
  Tag der Version (`…/v<version>/screenshots/…`) statt auf `main`. Das Skript
  setzt den Tag selbst, `release.sh` bricht ab, wenn eine Adresse nicht auf
  `v<version>` zeigt. Neue Bilder kommen damit nur mit einer neuen Version in
  den Store.
- Testpasswort des Administrators wie in `docs/manual-pdf.py`: `admin`
  (abweichend mit `AA_ADMIN_PASS`).

Geprüft in Sandbox-NC 34.0.3: Bilder zeigen „Version 1.5.1“, Anleitung neu
erzeugt (`manual-check.sh`: alles passt), `info.xml` gegen XML geprüft.
Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.5.2: Werte in den Namen bleiben beim erneuten Bearbeiten

Meldung von Henoch (Chat, 19.11.2026, 10:07): Werte wie „Do → Donnerstag“
musste er nach dem Speichern bei jedem Bearbeiten der Freigabe neu eingeben.

- **Ursache:** Der Baukasten speichert Werte je Teil als Zuordnung
  (`builder.values = {<teil-id>: {"Do": "Donnerstag"}}`). Hatte ein Teil beim
  Speichern noch keine Werte, machte PHP (`json_decode(…, true)` →
  `json_encode`) aus dem leeren `{}` eine leere Liste `[]`. Beim nächsten
  Bearbeiten übernahm das Formular diese Liste; neu eingetragene Werte hingen
  dann als Eigenschaften an einer Liste, und `JSON.stringify` lässt die weg –
  gespeichert wurde wieder `[]`. Im Test mit 1.5.1 nachgestellt.
- **Browser (`js/name-rules.js`):** Werte werden beim Öffnen immer in eine
  Zuordnung umgewandelt (`asMap`), auch bereits so gespeicherte Freigaben.
- **Server (`ShareService::normalizeNameRules`):** Werte nur noch Text → Text,
  leere Teile fallen weg, ganz leer → `values` entfällt.
- `docs/screenshots.py` setzt die Namensregeln der Demo-Freigabe zurück und
  entfernt weitere Freigaben in den Demo-Ordnern (Bilder bleiben gleich, auch
  wenn vorher in der Test-Nextcloud probiert wurde).

Geprüft in Sandbox-NC 34.0.3 mit Playwright: Teil ohne Werte gespeichert,
wieder geöffnet, „+ Wert“ → gespeichert → Server hat den Wert, erneut
geöffnet (ohne und mit Neuladen) → Werte da; zweiter Durchgang ebenso.
Altbestand mit `[]` (mit 1.5.1 gespeichert) wird richtig geöffnet und
gespeichert. Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.5.3: Griff oben im Vollbild-Player bündig und im Kartenton

Meldung von Henoch (Chat, 24.11.2026, mit zwei Bildschirmfotos vom Telefon,
Gestaltung „Klassisch“): Mit aufgeklappten „Angaben“ und nach unten
gescrollt stand oben ein heller Balken mit dem Doppelpfeil; darüber und
links/rechts daneben lief das Cover sichtbar durch.

- **Ursache 1 – Lücken:** Der Kopf (`.player-expanded-head`) ist `sticky`
  mit `top: 0` und `width: 100%`. Die Karte hat innen `8px 24px` Abstand –
  der Kopf blieb deshalb 8 px unter ihrer Oberkante stehen und war seitlich
  je 24 px kürzer. Im Test gemessen: Kopf bei x 24–388 / y +8 statt 0–412.
- **Ursache 2 – Farbe:** Mit offenen Angaben bekommt der Kopf die Grundfarbe
  der Karte. Über der Karte liegt aber noch der unscharfe Cover-Grund
  (`::before`, in „Klassisch“ 25 % Deckkraft) und ein Verlauf (`::after`).
  Die Karte wirkt dadurch getönt, der Kopf nicht – in „Klassisch“ ein heller,
  in den Glas-Gestaltungen ein fast schwarzer Balken.
- **Korrektur (`css/style.css`):** Innenabstand der Karte als Variablen
  `--aa-sheet-pad-top` / `--aa-sheet-pad-x`. Der Kopf zieht sich mit
  negativem Rand darüber (`top`, `margin`, `width`, `padding` gleichen ihn
  aus), steht also bündig an Oberkante und Seiten; ohne offene Angaben bleibt
  alles an derselben Stelle. Im Kopf liegen mit offenen Angaben dieselben
  `::before`/`::after` wie auf der Karte, `position: fixed` und damit
  deckungsgleich; die vorhandene `mask` des Kopfs schneidet sie auf seine
  Fläche zu und lässt sie nach unten auslaufen. Quer (Griff schwebt dort
  absolut) sind die Variablen 0 – unverändert.

Geprüft in Sandbox-NC 34.0.3 mit Playwright, Telefon 412×892 und 360×640,
„Klassisch“ und „Modern“: Kopf bündig (0–412, Oberkante der Karte), gleicher
Farbton wie die Karte, Cover verschwindet weich darunter. Geschlossene
Angaben: Lage aller Teile unverändert. Quer (892×412): Bild pixelgleich zu
1.5.2. Store-Bilder und Anleitung neu erzeugt.
Einspielen: Container-Neustart; keine Datenbankänderung.

## 1.6.0: Ordner bleibt beim Neuladen, Bedingung für Namensregeln, Bilder der Anleitung

Wünsche von Henoch (Chat, 27.11.2026):

- **Neuladen behält den Ordner:** `showMain()` nimmt `history.state.view`,
  wenn kein Sprung (`#source=`, `#open=`, `#share=`) in der Adresse steht.
  Der Verlaufseintrag überlebt das Neuladen, ein Neustart der installierten
  App beginnt dagegen oben (so gewünscht). Gibt es den Ordner nicht mehr,
  meldet `loadLibrary()` jetzt `false`, und die App beginnt oben.
- **Wischen nach unten:** eigene Umsetzung in `app.js` (body scrollt nie,
  `overscroll-behavior` ist aus, die installierte App kennt es ohnehin
  nicht). Nur ganz oben in der Liste, nicht in Seitenleiste, Eingabefeldern
  oder bei offenem Teilen-/Darstellungs-Formular (sonst gingen Eingaben
  verloren). Ab 72 px (gedämpft) `location.reload()`.
- **„Meine Freigaben“ in der Seitenleiste:** öffnet den Ordner mit der Liste
  seiner Freigaben (die angetippte hervorgehoben), nicht mehr das Formular.
- **Bedingung für Namensregeln:** neues Feld `when: { level, pattern }`.
  Die Regel gilt nur unterhalb von Ordnern auf dieser Ebene (ab `where`
  bzw. der Freigabe), deren ursprünglicher Name passt; `*` = beliebiger
  Text, mit `{ }` die Muster-Schreibweise. `level` zählt dann ab diesem
  Ordner. In `name-rules.js` und `NameRules.php` gleich umgesetzt,
  `ShareService::normalizeNameRules()` übernimmt das Feld.
- **Regel-Editor übersichtlicher:** eine Zeile je Regel (Nummer, Beispiel →
  Ergebnis, Kurzangabe wo sie gilt und wie viele Namen passen), immer nur
  eine offen; Ausnahmen, Sprache, Ausprobieren und Schreibweise unter
  „Weitere Einstellungen“. Tab überspringt die kleinen Knöpfe
  (`tabIndex = -1`, außer „Zerlegen“); im Feld „anzeigen als“ der neuen
  Zeile legt Tab den Wert an und springt in die nächste leere Zeile.
- **Bilder der Anleitung:** waren noch von 1.0.0. `docs/screenshots.py`
  erzeugt sie jetzt bei jeder Version mit, in zwei Sätzen: Modern
  (`img/manual/`, auch in den PDFs) und Klassisch (`img/manual/klassisch/`).
  `ManualController::imageSet()` wählt nach der eigenen Gestaltung, sonst
  der Vorgabe der Verwaltung. Klassisch ist im Standard-Blau aufgenommen –
  eine eigene Nextcloud-Farbe sieht man in den Bildern nicht.

Geprüft in der Test-Nextcloud 34.0.3 (Playwright): Neuladen und Zurück,
Wischen (lang lädt neu, kurz nicht), Seitenleiste, Bedingung über den Link
(„GD_*“ ja, „Jugend“ nein), Speichern und erneutes Laden der Regel, Tab-Reihenfolge,
Bilderwahl der Anleitung, `manual-check.sh`.

## 1.7.0: Statistik je Freigabe, persönliche Konten für Links

Wünsche von Henoch (Chat, 30.11.2026): Statistik „wie viel pro Link gehört
wird“, offline Gehörtes beim Online-Gehen mitzählen, der Hörer merkt nichts,
keine Auswertung nach Personen. Dazu umschaltbare „Konten“ für Links (Name,
E-Mail für „Passwort vergessen“, Passwort; Liste als CSV/Tabelle). Die App
darf dabei nicht belastet werden.

Entscheidungen im Chat: je Link **und** je Aufnahme, nach Monat; sehen darf
die Statistik **nur der Ersteller**; Zugang in **3 Stufen** (offen /
gemeinsames Passwort / persönliche Konten); Passwort legt die Person über
eine **Mail** selbst fest, der Ersteller kann es aber auch setzen.

- **Neue Tabellen** (Migration `Version10700…`): `audioarchive_stats`
  (Freigabe, Monat JJJJMM, Pfad + sha1, Sekunden, Wiedergaben; eindeutiger
  Index, je Aufnahme/Monat eine Zeile, die hochgezählt wird) und
  `audioarchive_accounts` (Name, Kleinschreibung zum Anmelden, E-Mail,
  Passwort-Hash, Hash des Mail-Schlüssels mit Ablauf, letzte Mail).
- **Statistik im Player** (`js/player.js`, Modul `Stats`): zählt die
  abgespielte Zeit (Sprünge > 5 s = Spulen, zählen nicht), eine Wiedergabe ab
  30 s je geladenem Titel. Nur bei Links (`s=`) und „Mit mir geteilt“
  (`in:<id>`). Warteschlange in `localStorage` (`audioarchive_stats`),
  gesendet gebündelt alle 3 Minuten, beim Anhalten, beim Verlassen
  (`keepalive`) und beim Ereignis `online`. Gesendetes wird abgezogen,
  nicht gelöscht (inzwischen Hinzugekommenes bleibt); 404 = Freigabe weg →
  verwerfen; 401 = später erneut. Höchstens 1000 Einträge, 100 je Anfrage.
- **Endpunkt** `POST /api/stats`: Zugang wie beim Abspielen
  (`ContentScope::resolve`), ohne Anfrage-Token (keepalive beim Verlassen),
  unbekannter Token gedrosselt. Obergrenzen je Eintrag, Pfade geprüft.
  Auswertung `GET /api/shares/{id}/stats` und Zurücksetzen nur für den
  Ersteller (auch nicht für Administratoren).
- **Konten** (`AccountService`, `AccountMailer`, `AccountController`):
  Einstellung `access: 'accounts'` der Freigabe; das gemeinsame Passwort
  bleibt gespeichert, gilt aber nicht. Anmeldung mit Name oder E-Mail
  (`/api/public/login`, Feld `user`, derselbe Brute-Force-Schutz). Sitzung je
  Link mit Fingerabdruck des Passwort-Hashes → neues Passwort oder gelöschtes
  Konto beendet den Zugang sofort. „Angemeldet bleiben“ über
  `RememberLogin` mit Art `acct` und Token `a<id>`.
- **Mails** über Nextclouds Mailversand: Einladung (14 Tage) und
  „Passwort vergessen“ (24 Stunden, gleiche Antwort für alle Namen, höchstens
  alle 5 Minuten je Person, `AnonRateLimit`). Seite `/s/{token}/passwort`
  ohne Skript (Gast-Rahmen); nach dem Speichern angemeldet und weiter zum Link.
- **Oberfläche:** Teilen-Formular mit Auswahl „Zugang“ und neuen Tabs
  „Konten“ (Liste, Bearbeiten, Mail, Löschen, einzeln hinzufügen, CSV laden,
  aus Tabelle einfügen mit Erkennung von Tab/Semikolon/Komma, Überschriften
  inkl. Vorname/Nachname, UTF-8 oder Windows-1252) und „Statistik“
  (Summen, je Monat, je Aufnahme, CSV). Beide speichern sofort und zählen
  nicht als ungespeicherte Änderung. Anmeldeseite mit Feld „Name oder
  E-Mail“ und „Passwort vergessen?“; offline wird Name + Passwort geprüft.
- Nebenbei: Hinweis auf der Anmeldekarte war dunkel auf dunkel, jetzt lesbar.

Geprüft in der Test-Nextcloud 34.0.3 (Playwright): Update von 1.6.0
(Migration), Link mit Konten anlegen, Import mit Fehlerzeilen, Einladungs-
Mail (Fake-sendmail) und Passwort-Seite (zweite Nutzung abgelehnt),
Anmeldung falsch/richtig, Wiedergabe zählt (Sekunden, 1 Wiedergabe),
offline gesammelt und nach `online` nachgereicht, „Passwort vergessen“,
„Angemeldet bleiben“ und Abmelden nach Passwortänderung durch den Ersteller,
Link mit gemeinsamem Passwort unverändert, Statistik ohne Anmeldung 401,
interne Freigabe zählt, eigene Dateien nicht, fremde Statistik/Konten 404,
Löschen der Freigabe entfernt Statistik.

## 1.8.0: Statistik als Liniendiagramme in der Freigabeliste

Wünsche von Henoch (Chat, 01.12.2026): Tageszeit und Wochen als Diagramm, für
„Gesamt“ und Zeiträume; die Statistik nicht erst im Bearbeiten-Formular,
sondern direkt in der Liste der Freigaben (Fenster nach „Diesen Ordner
teilen“) je Freigabe als Reiter, als **Liniendiagramm**. Im Formular nur noch
an/aus und wie es aussehen soll.

- **Neue Tabelle** `audioarchive_stats_time` (Migration `Version10800…`):
  je Freigabe, Tag (JJJJMMTT, Ortszeit des Hörers) und Stunde eine Zeile.
  Der Player schreibt zusätzlich Einträge `{d, h, t, n}` in dieselbe
  Warteschlange und sendet sie als `times` mit; Server begrenzt je Eintrag
  auf 3600 s. Ältere Zahlen (1.7.0) gibt es nur je Monat – Hinweis „gezählt
  seit …“ in der Ansicht.
- **Auswertung** `GET /api/shares/{id}/stats?range=all|w4|m3|m12|JJJJMM`:
  Monate, Aufnahmen (ganze Monate), Stunden (24), Wochentage (Mo–So), Wochen
  (ISO, lückenlos aufgefüllt), Summen; dazu die Einstellungen der Freigabe.
- **Einstellungen** der Freigabe: `stats` (an/aus, Vorgabe an),
  `statsCharts` (hours, weekdays, weeks, months, items; Vorgabe ohne months),
  `statsMetric` (seconds/plays). Aus: Server zählt nichts (`off: true`), auf
  Link-Seiten sammelt der Player gar nicht erst (`data-stats-off`).
- **Oberfläche:** Eintrag in der Freigabeliste mit Reitern „Freigabe“ und
  „Statistik“ (nur eigene, `present()` liefert `own`). Liniendiagramme als
  eigenes SVG (2 px Linie, leichte Fläche, 3 Rasterlinien, Fadenkreuz mit
  Wert beim Zeigen/Tippen), Summen, Aufnahmen mit Balken (erste 50), CSV inkl.
  Tageszeit und Wochen, Zurücksetzen. Im Formular Tab „Statistik“ mit
  Schalter, Diagramm-Auswahl und Vorauswahl Hörzeit/Wiedergaben.

Geprüft in der Test-Nextcloud 34.0.3 (Playwright): Update 1.7.0 → 1.8.0,
Beispieldaten über 10 Wochen, Ansicht und Zeigen im Diagramm, Zeitraum
„letzte 4 Wochen“, Einstellungen im Formular, ausgeschaltet → nichts gezählt
und Link-Seite sammelt nicht, echte Wiedergabe schreibt Stunde und Monat.

## 1.9.0: Breite von Liste und Player-Leiste einstellbar

Vorschlag von Hans (Vikunja #75, 02.12.2026), freigegeben von Henoch: Die
Breite soll man selbst ändern können – am Rand ziehen (wächst von der Mitte
aus) und zusätzlich in den Einstellungen; die Player-Leiste wächst mit.

- **CSS-Variable** `--aa-content-width` auf `#audioarchive` (Vorgabe 640 px,
  „volle Breite“ = 100 %). `.library` nutzt sie als `max-width`, die
  Player-Leiste ab 700 px Fensterbreite als `max-width` minus 20 px – wie
  bisher 640/620. Der große Player bleibt bildschirmbreit (`.is-expanded`
  ist spezifischer).
- **Griffe** (`.aa-width-grip`, von `app.js` in `#library` eingefügt) links
  und rechts, nur mit Maus/Trackpad und ab 700 px. Ziehen setzt die Breite
  auf den doppelten Abstand zur Mitte der Liste (also symmetrisch), Raster
  20 px, 480 px bis 1600 px, darüber bzw. bis an den Rand = volle Breite.
  Beim Ziehen zeigt oben eine Anzeige die Breite. Doppelklick = 640 px,
  Pfeiltasten ±20 px, Pos1/Ende = schmalste/volle Breite.
- **Schieberegler** in der Darstellung (Zahnrad, Abschnitt „Breite“) mit
  Knopf „Standard (640 px)“; wirkt und speichert sofort, unabhängig von
  „Übernehmen“.
- **Speicherort** `localStorage` (`audioarchive_content_width`), also je
  Gerät und Browser – die passende Breite hängt vom Bildschirm ab, nicht vom
  Konto. Funktioniert so auch über Links ohne Konto (dort nur per Ziehen,
  die Darstellung gibt es nur mit Konto).
- **Player-Leiste unter der Liste:** `app.js` setzt `--aa-bar-left/right`
  aus der Lage der Liste (ResizeObserver). Mit Ordnerbaum stand die Leiste
  bisher mittig im ganzen Fenster und war gegenüber der Liste versetzt.

Geprüft in der Test-Nextcloud 35.0.2 (Playwright, 1600×1000, Gestaltungen
Klassisch und Standard): Ziehen auf 1000 px, Anzeige, gespeichert und nach
Neuladen erhalten, bis an den Rand = volle Breite, Doppelklick = 640 px,
Schieberegler und „Standard“, Leiste jeweils bündig unter der Liste, keine
Skriptfehler; Handy 390 px: keine Griffe, Liste bildschirmbreit.

## 1.10.0: Schnittstelle für die Handy-App

Wunsch von Henoch (10.12.2026): eine eigene App für Android und iOS (Flutter,
eigenes Repository `audioarchive-app`). Sie nutzt die vorhandenen Endpunkte;
neu ist nur, was die Web-Oberfläche bisher als `data-`-Attribute ins
Dokument bekam.

- **`GET api/app/config`** (`AppController`): Titel, Farben, Funktionen und
  Rechte als JSON. Ohne `s` für den angemeldeten Nutzer, mit `s=<token>` für
  einen Link (dann zusätzlich `share`: offen/Passwort/persönliche Konten,
  Statistik aus, Namensmuster, schon angemeldet). Unbekannter Link: 404 mit
  Brute-Force-Drosselung wie die Link-Seite. Die Werte kommen aus
  `PlayerPage::params()` – `build()` ist dafür in `params()` und `respond()`
  geteilt, die Seite selbst ist unverändert.
- **Ordnerliste mit `shown`:** Bei Links bzw. Freigaben mit Namensmustern
  trägt jeder Eintrag den angezeigten Namen (`NameRules::applyAll`, wie
  schon die Suche). Die Web-Oberfläche rechnet weiter selbst.
- **Anmeldung der App:** Konto über Nextclouds Login-Flow v2 (App-Passwort,
  Basic-Auth). Der Kopf `OCS-APIRequest: true` lässt Nextcloud die
  CSRF-Prüfung auch bei POST überspringen – dafür war keine Änderung nötig.
  Links wie im Browser über `api/public/login` und die Sitzungs-Cookies.

Geprüft in der Test-Nextcloud 34.0.3: Einstellungen als Konto und über einen
Link mit Passwort, Namensmuster in der Liste, Login-Flow-Start; dazu die
Tests der App (`test/api_test.dart`: Ordner, Suche, Favoriten, nächster
Ordner, Kommentare, Wiedergabe mit Range, Freigabe anlegen/ändern/löschen,
Link-Anmeldung und Neuanmeldung nach Sitzungsende).

## 1.11.0: Gestaltung für die Handy-App

Rückmeldung von Henoch zur Handy-App 0.1.0 (11.12.2026): Sie soll aussehen
und sich einstellen lassen wie die Web-Oberfläche.

- **`api/app/config`** liefert zusätzlich `look`: `design`, `flat`, `style`
  (vollständige Werte bei „Vom Administrator“/„Benutzerdefiniert“),
  `themeAccent/Bar/Base`, `ncPrimary`, `iconColor`, `backgroundUrl`,
  `coverIcon`, `coverUrl`; dazu `userSettings` und `adminStyleOffered`.
  Die App rechnet daraus mit derselben Formel wie `js/style-tokens.js`
  (geprüft: gleiche Farbwerte für drei Gestaltungen).
- Die persönliche Darstellung speichert die App über die vorhandenen
  Endpunkte `api/user/settings` und `api/user/background` – sie gilt damit
  in App und Browser gleich.

Geprüft in der Test-Nextcloud 34.0.3: Werte als Konto und über einen Link,
Wechsel auf „Klassisch“ aus der App, danach im Browser dieselbe Gestaltung.

## 1.12.0: WMA

Wunsch von Henoch (20.12.2026): WMA-Dateien wurden weder angezeigt noch
abgespielt.

- **`wma` in den Formatlisten** (`AudioFolder::AUDIO_TYPES`,
  `FORMAT_TYPES` in `js/player.js`). Kein verbreiteter Browser spielt WMA
  selbst (`canPlayType('audio/x-ms-wma')` ist leer); die Titel laufen über
  die vorhandene MP3-Umwandlung (ab 0.27.0). Ohne Umwandlung stehen sie
  blass mit dem Hinweis „nicht abspielbar“ in der Liste – wie AIFF außerhalb
  von Safari.
- **ASF-Kopf lesen** (`AudioProbe::probeAsf`, erkannt am Inhalt, nicht an
  der Endung): Dauer aus File Properties (Spielzeit minus Vorlauf), Kanäle,
  Abtastrate, Bitrate und Codec (WMA, Pro, Lossless, Voice) aus dem
  Audiostrom, Titel/Künstler/Kommentar aus der Content Description, die
  WM/…-Felder (Album, Albumkünstler, Jahr, Genre, Titelnummer, Komponist)
  und WM/Picture als Cover. Ohne diese Erkennung wäre die Datei im
  MP3-Weg des MetadataReader gelandet.
- **Handy-App:** `Player.supportedHere` kennt `wma` auf Android und iOS als
  nicht abspielbar – sie nimmt dann die MP3-Fassung des Servers.

## 1.13.0: Zusatzzeile über die volle Breite, Schalter „stehen lassen“

Rückmeldung von Henoch (25.12.2026, Bildschirmfoto vom Telefon): Der Vers
unter dem Titel lief in einer schmalen Spalte neben den Knöpfen über vier
Zeilen.

- **Eigene Zeile `#topbar-line`** (nur bis 640 px Breite, darüber wie bisher
  `.topbar-subtitle` unter dem Titel). `renderSubtitleLine()` in `app.js`
  hängt sie an den Anfang von `.library-scroll` (scrollt mit, Vorgabe) oder
  in `.topbar` (bleibt stehen). Das passt für beide Fälle: ohne Ordnerbaum
  scrollt `#main-screen`, mit Baum `.library-scroll`.
- **Einstellung `subtitleFixed`** je Freigabe (Tab „Aussehen“, Vorgabe aus).
  Bewusst nicht in der Verwaltung: Darstellung gehört seit 1.3.0 in die
  Freigaben. Für „Meine Dateien“ scrollt die Zeile immer mit.
- Eine Stellenangabe in Klammern am Ende wird nicht umbrochen.
- „Klassisch“: Trennlinie unter der Zeile, nach dem Wegscrollen unter der
  Kopfzeile (`aa-line-away`); Knöpfe enger, damit der Titel mit fünf Knöpfen
  nicht ins Zahnrad ragt. „Modern“: Glasfläche wie beim Titel.
- Die Handy-App zeigt die Zusatzzeile nicht anders als bisher; beim Speichern
  einer Freigabe dort bleibt `subtitleFixed` erhalten.

Geprüft in der Test-Nextcloud 34.0.3 (Playwright, 320/390/1200 px): Link und
angemeldet mit Ordnerbaum, eingebettet und eigenständig, Klassisch und Modern,
beide Schalterstellungen, Speichern über das Formular, keine Skriptfehler.
Nicht geprüft: echtes Telefon.

## 1.14.0: Teilen in Liste und Baum, Übersicht „Meine Freigaben“, Werbeblocker

Rückmeldung von Henoch (27.12.2026): In Brave fehlte „Diesen Ordner teilen“,
obwohl das Teilen erlaubt war (`data-can-share="1"`).

- **Werbeblocker:** Die Knöpfe über der Liste hießen `.share-btn`, das
  Formular `.share-panel`. „Fanboy Social“ enthält `##.share-btn`, „AdGuard
  Social“ zusätzlich `##.share-panel` – ohne Ausnahme für eigene Server.
  Jetzt `.folder-btn`, `#folder-teilen-btn` und `#teilen-panel`. **Regel:**
  sichtbare Elemente nicht `share-btn`, `share-panel` o. Ä. nennen; neue
  Namen gegen diese Listen prüfen.
- **Teilen-Symbol** (`Shares.giveButton`): `.row-give` in der Ordner-Zeile
  (ab 641 px), `.tree-give` im Ordnerbaum (mit Maus erst beim Darüberfahren,
  auf Touch-Geräten immer). `canGive()` ist die eine Stelle für „darf geteilt
  werden“, auch für den Knopf über der Liste. Farbig, wenn der Ordner eine
  gültige eigene Freigabe hat (`sharedKeys`, gefüllt von `fetchOwn()`).
- **Übersicht** (`Shares.openOverview`, `#freigaben-panel`, Klasse
  `aa-uebersicht`): Suche, Filter, Sortierung (je Gerät gemerkt).
- **ZIP-Knopf:** `Shares.onFolderLoaded()` lief vor dem Übernehmen von
  `data.features`; nach dem Neuladen im Unterordner fehlte er deshalb.
- **Verwaltung:** `feature_download` und `feature_folder_download` haben keine
  Schalter mehr. Die Werte bleiben gespeichert, weil die einmaligen
  Übernahmen aus 1.2.0/1.3.0 sie lesen.

Geprüft in der Test-Nextcloud 34.0.3 (Playwright, 390/1400 px) mit den
Filterregeln als Stylesheet: Knöpfe, Neuladen, Teilen aus Zeile und Baum,
Übersicht, Verwaltung, Empfänger ohne Weiterteilen, keine Skriptfehler.
Nicht geprüft: Brave selbst, echter Server, echtes Telefon.

## 1.15.0: Eigene Notiz je Freigabe

Wunsch von Henoch (27.12.2026): eintragen können, an wen eine Freigabe ging
oder wofür sie da ist.

- Einstellung `note` in `SETTING_DEFAULTS` (höchstens 2000 Zeichen, reiner
  Text, Anzeige über `textContent`). Keine Datenbank-Änderung.
- **Nur für den Ersteller:** `ShareController::present()` leert sie für alle
  anderen (auch Administratoren), Link-Seite und „Mit mir geteilt“ geben nur
  einzeln genannte Einstellungen aus. In der Datenbank steht sie im Klartext.
- `POST /api/shares/{id}/note` (`share#note`) ändert nur die Notiz, auch bei
  abgelaufenen Freigaben. Beim normalen Speichern bleibt sie stehen, wenn das
  Feld fehlt (Handy-App) oder ein Administrator speichert.
- Oberfläche: `noteUi()` (Zettel hinter dem Namen, Eingabefeld darunter) in
  Übersicht und Freigabeliste, Feld im Tab „Zugang“.
- Einzeiliger gelber Zettel mit festen Farben, nur mit Symbol davor (Wunsch
  von Henoch); der ganze Text steht im `title` und im Eingabefeld. Zeilen der
  Übersicht brechen nie um.

**Ordnerbaum:** Breite über `--aa-side-width` (200–800 px, höchstens 60 % des
Fensters), Griff `.aa-side-grip`, je Gerät in `audioarchive_side_width`.
Abgeschnittene Namen zeigt `.baum-name`: eine Fläche genau über der Zeile, die
den Eintrag verlängert und sich wie er verhält (Klick, Teilen-Symbol am Ende).

Geprüft in der Test-Nextcloud 34.0.3 (Playwright, 390/1300 px): Notiz anlegen,
ändern, leeren, suchen; unsichtbar für Empfänger, zweiten Administrator,
Link-Seite und Handy-Schnittstelle; Ziehen, Merken, Zurücksetzen, ganze Namen.

## 1.16.0: Statistik sortieren, relative Hörzeit, Ordner ausblenden

Wünsche von Henoch (28.12.2026), Einzelheiten per Rückfrage geklärt.

- **Statistik, Liste „Je Aufnahme“:** Auswahl „Sortieren nach“ mit Pfeil für
  die Richtung (`sortItems()`), Unbekanntes steht immer am Ende. Solange nach
  Hörzeit oder Wiedergaben sortiert ist, folgt die Liste der Auswahl oben.
- **Relative Hörzeit** (`relative()`): Ø gehört = Hörzeit ÷ (Wiedergaben ×
  Länge), höchstens 100 %; × Länge = Hörzeit ÷ Länge; Anteil an der Hörzeit
  aller Aufnahmen im Zeitraum. Ab 700 px drei Spalten, darunter eine Zeile
  unter dem Namen. Auch in der CSV (neue Spalten hinten, Reihenfolge wie
  angezeigt).
- **Länge:** `StatsController::withDurations()` ergänzt `duration` je Aufnahme
  aus der Angaben-Tabelle, je Ordner eine Abfrage, höchstens rund 3 Sekunden;
  was fehlt, kommt beim nächsten Öffnen. Gezählt wird unverändert.
- **Ordner im Ordnerbaum:** Nutzerwert `hidden_folders`, JSON-Liste
  „quelle|pfad“ (auch `incoming|` für den ganzen Bereich). Gespeichert wird nur
  Ausgeblendetes, deshalb erscheinen neue Ordner von selbst. Wirkt nur im Baum
  (`isHidden()`), nicht in Liste, Suche und Favoriten; keine Zugriffssperre.
  Umbenannte Ordner erscheinen wieder.
- **Lange Ordnernamen:** `.baum-name` in der Fläche des Baums mit feinem Rand
  statt Akzentfarbe und Schatten.

## 1.16.1: Fehlerdurchgang und neue Store-Bilder

Auftrag von Henoch (29.12.2026): Fehler finden, verbessern, schönere Bilder
im App Store („mehr klassisch schön“, kein türkises Adventskonzert).

- **Statistik doppelt gezählt:** Beim Schließen feuern `visibilitychange` und
  `pagehide`, beide schickten dieselben Werte; dazu blieb der Stand im
  Gerätespeicher, weil die Antwort die geschlossene Seite nicht erreichte.
  Jetzt führt `sending`, was unterwegs ist; `save()` speichert nur den Rest.
  Gemessen: 11,7 s gehört, vorher 29 s gezählt, jetzt 11 s. Alte Zahlen sind
  nicht korrigierbar und bleiben zu hoch.
- **Monat der Statistik:** Obergrenze ist der Monat von morgen (UTC gegen Ortszeit).
- **`audioarchive_stats_time`** wird beim Löschen einer Freigabe geleert;
  `Version11601Date20261229160000` räumt Reste auf.
- **Passwort eines Links:** Die Sitzung merkt sich einen Fingerabdruck des
  Hashes (wie bei den Konten). Alte Sitzungen gelten nicht weiter.
- **Weiterteilen:** `sharingForbiddenByOwner()` prüft nur `SharedStorage`.
  Externe Speicher bewusst nicht – dort ist Teilen in Nextcloud oft aus.
  Bestehende Freigaben bleiben.
- **Ordnerwechsel:** `librarySeq` verwirft überholte Antworten.
- **Offline speichern:** Quelle und Pfad werden beim Klick festgehalten.
- **Offline-Seite:** Der Service Worker speichert jede eigenständige Seite
  unter ihrer Adresse (`pageKey`), die zuletzt geöffnete bleibt Rückfall.
- **Dateiname:** `filename*` nach RFC 6266. **Suche:** `fold()` entfernt
  kombinierende Zeichen (U+0300–U+036F).
- **Store-Bilder:** `docs/screenshots.py` neu, alle in „Klassisch“, gerahmt
  1600 × 1000; Bild 4 ist die Statistik statt der Verwaltung.

Geprüft in der Test-Nextcloud 35.0.4 (Playwright), jeder Fehler vorher am
Stand 1.16.0 nachgestellt (außer Monatswechsel und Offline-Speichern beim
Weiterblättern). Nicht geprüft: Firefox, Safari, echter Server mit SMB,
echtes Telefon.

## 1.17.0: Android-App anbieten, Ordner direkt anhaken

„App installieren“ zeigt auf Android zuerst die eigene App: „App laden“ (APK
aus den GitHub-Releases, Tag `app-v<version>`) und „In der App öffnen“
(`intent://open?url=…`, Schema `audioarchive`, Paket `de.audioarchive`). Android
gibt einer APK nicht weiter, von welcher Seite sie kam – deshalb zwei Schritte.
Fehlt die App, führt `browser_fallback_url` zurück auf die Seite (`#app-fehlt`).
Schalter „Android-App anbieten“ (`offer_android_app`, ab Werk an). Version und
Adresse: `Application::ANDROID_APP_VERSION`/`ANDROID_APP_URL`, bei jeder neuen
APK anpassen; `api/app/config` meldet sie als `mobileApp`.

Einstellungen → „Ordner im Ordnerbaum“: Unter einem abgewählten Ordner waren
alle Häkchen gesperrt. Jetzt lässt sich jeder Ordner direkt anhaken: Der Weg
dorthin wird mit eingeblendet, die Nachbarn kommen auf die Liste der
ausgeblendeten (`usFolders.show()` in `js/app.js`). Gespeichert wird weiter nur,
was ausgeblendet ist. Strich (`indeterminate`) = nicht alles darin sichtbar.
Geprüft mit jsdom (neun Fälle) und im Browser.

## 1.18.0: App-Installation geführt, gleich angemeldet

Ziel: Leute mit wenig Kenntnissen sollen die Android-App installieren können.

- **APK vom eigenen Server** (`GET api/app/apk?s=<token>`): `MobileApp` holt sie
  einmal je Version von GitHub (Hintergrundaufgabe `FetchMobileApp`, sonst beim
  ersten Abruf) ins Temp-Verzeichnis und prüft `ANDROID_APP_SHA256`. Nur so sieht
  die Seite den Fortschritt (GitHub erlaubt kein `fetch()` von fremden Seiten).
- **Einrichtungsdaten im Signaturblock** (`ApkSetup`, Kennung `0x41415331`):
  JSON mit `url` und ggf. `code`. Android prüft die Bereiche außerhalb des Blocks
  und übergeht unbekannte Kennungen; die Signatur (v2, v3) bleibt gültig. Der
  Block wird auf ein Vielfaches von 4096 Byte aufgefüllt. Die App liest ihn aus
  `applicationInfo.sourceDir`.
- **Einmal-Code** (`AppKeys`): nur bei Zugang zum Link, 24 Stunden, eine
  Anmeldung. `POST api/app/login` mit `code` liefert einen Geräteschlüssel, mit
  dem sich die App nach Ablauf der Sitzung neu anmeldet (`device`). Beide hängen
  am Passwort-Hash und verfallen mit neuem Passwort. Konten eines Links gehen
  ebenso; mit Nextcloud-Konto bleibt es beim Login-Flow (Wunsch).
- **Grenzen:** Keine Webseite darf die Installation starten, und Android öffnet
  die App danach nicht von selbst – zweimal „Öffnen“ bleibt.
- **Neue APK:** `ANDROID_APP_VERSION` und `ANDROID_APP_SHA256` anpassen.

Geprüft in der Test-Nextcloud 35.0.4 (Chromium, nachgestelltes Android) und im
Emulator (Android 9): Installation über 0.5.0, automatische Anmeldung,
Neuanmeldung ohne Sitzung, Update in der App. Code abgelaufen, doppelt, am
falschen Link, nach Passwortwechsel und nach Löschen der Freigabe abgelehnt.
Nicht geprüft: echtes Gerät, Chrome und Firefox auf Android, Android 10+.

## 1.19.0: Text einklappen, Zusatzzeile blendet weich aus

- **Text über den Aufnahmen:** Mit ✕ geschlossen war er nicht zurückzuholen.
  Jetzt klappt ein Pfeil ihn ein, übrig bleibt der Knopf „Text anzeigen“
  (`.notice-toggle`, `.is-folded`). Speicher und Schlüssel sind gleich
  (`audioarchive_notice_closed`), früher geschlossene Texte erscheinen also
  eingeklappt. Einstellung `noticeClosable` unverändert, nur neu beschriftet.
- **Zusatzzeile am Telefon:** Der Text bleibt beim Scrollen an seinem Platz und
  blendet aus (`updateSubtitleLine()` setzt `--aa-line-y`, `--aa-line-rest`,
  `--aa-line-p` an `#main-screen`). Mit Hintergrundbild zeichnet
  `.topbar::before` eine gemeinsame Fläche für Kopfzeile und Zeile; zwei
  durchscheinende Flächen aneinander ergaben Naht und verschiedene Töne.
- **Stolperfalle:** `overflow: hidden` lässt die Zeile als Flex-Kind auf 0
  schrumpfen, daher `flex: none`.

Geprüft in der Test-Nextcloud 34.0.3 (Chromium; 320, 390, 1200 px; Klassisch,
Modern, eigene Farben, nachgestelltes Hintergrundbild). Nicht geprüft: echtes
Gerät, Safari, Firefox.

## 1.19.1: Namen der Freigaben

- **Nummern unter „Meine Freigaben“:** `Tree.relabel()` (Live-Vorschau der
  Namensregeln, ab 1.5.0) ließ nur `shares` aus, nicht die einzelnen Zeilen
  `share`. Deren Pfad ist die Nummer der Freigabe, sie erschien als Name.
- **Falscher Ordnername bei leerem Titel:** Ist derselbe Speicherort unter zwei
  Namen eingebunden, haben beide Ordner dieselbe Datei-Nummer.
  `ShareService::rootFolder()` nahm den ersten Treffer, jetzt den mit dem
  gespeicherten Pfad der Freigabe.
- **Name beim Installieren:** Seite und Manifest holen den Titel jetzt aus
  `ShareService::pageTitle()`. Das Manifest beachtete vorher weder
  Namensregeln noch den übernommenen Administrator-Link.

Nachgestellt und geprüft in der Test-Nextcloud 34.0.3 (Chromium), mit zwei
externen Speichern auf denselben Ordner. Nicht geprüft: SMB, echtes Handy.
