# Kamera-Party 📷🫧

Bewegungsspiele für den Fernseher: **Ein Handy filmt euch**, der **TV zeigt euch gespiegelt im Spiel**.
Eine KI erkennt eure Hände und euren Körper, damit fangt und zerplatzt ihr, was über den Bildschirm fliegt.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation (gleicher Aufbau wie Quiznight).

## Spielen

1. Auf dem **Fernseher** (Fire TV/Silk, Chromecast mit Google TV, Laptop per HDMI …)
   https://ggynpwrg47-collab.github.io/cameragame/tv.html öffnen.
2. Mit **einem Handy** den QR-Code scannen (oder `…/cam.html` öffnen und den Raum-Code eingeben) und die Kamera erlauben.
3. Handy **quer** unter oder neben den Fernseher stellen, Rückkamera zu euch, **2–3 m Abstand**.
   Alle Spieler sollten von Kopf bis Hüfte im Bild sein.
4. Im **Menü** stehen die Spiele links und rechts am Rand: **eine Hand kurz auf ein Spiel halten**, bis die Karte voll ist
   (oder am Handy antippen, oder am TV mit Pfeiltasten + `Enter`).
5. Nach der Runde: Hand auf **„Nochmal“** oder **„Andere Spiele“** halten.

### 🎮 Weitere Handys als Fernbedienung

Im Menü zeigt der TV unten rechts einen kleinen QR-Code. Damit (oder über `…/remote.html` + Raum-Code) werden
beliebig viele weitere Handys zur **Fernbedienung**: Spiel aussuchen, **⏸ Pause / ▶ Weiter**, 🔁 Nochmal,
Runde abbrechen, Ton an/aus, und man sieht den Punktestand. Praktisch, wenn das Kamera-Handy schon fest steht.

**Am TV/Laptop:** Pfeiltasten + `Enter` = Spiel wählen · `P` = Pause · `Esc` = zurück ins Menü · `F` = Vollbild · `M` = Ton an/aus

## Spiele

Alle Spiele dauern 60 Sekunden, allein (Rekordjagd) oder zu zweit: 💙 Blau (links) gegen 🩷 Pink (rechts).

| Spiel | Ablauf |
|---|---|
| 🫧 **Seifenblasen-Jagd** | Blasen steigen auf, mit den Händen zerplatzen. Klein = 20, normal = 10, ⭐ Gold = 50, 💣 Bombe = −30. Schnelle Treffer geben Combo-Bonus. |
| 🍉 **Obst-Ninja** | Obst fliegt hoch und wird mit **schnellen Wischbewegungen** zerschnitten (langsam durchfassen zählt nicht). Mehrere Früchte in einem Schwung = Bonus. 💣 = −30. |
| ☄️ **Meteoritenregen** | Steine fallen vom Himmel (rote Warnung oben). Mit dem **ganzen Körper ausweichen**: Fürs Durchhalten gibt's laufend Punkte, jeder Treffer an Kopf oder Rumpf −40. ⭐ einsammeln = +25. |
| 🧤 **Torwart** | Bälle fliegen aus der Tiefe aufs Tor, ein Kreis zeigt, wo sie ankommen. Mit den Händen halten = +20, Goldball +40. Zu zweit hütet jeder seine Tor-Hälfte. |
| 👏 **Fliegen klatschen** | Insekten schwirren herum: **in die Hände klatschen**, wo eine 🐝 Biene (+15) oder 🪰 Fliege (+25) ist. 🦋 Schmetterlinge verschonen (−20)! |
| 🧱 **Mauer-Lauf** | Eine Mauer mit einem Figuren-Loch kommt aus der Tiefe auf euch zu. Rechtzeitig die Haltung einnehmen (Flugzeug, Superheld, Disco …), manchmal auch **einen Schritt zur Seite** (👉) oder **ducken**. Ein farbiger Umriss zeigt, wo ihr stehen müsst, grüne/rote Punkte zeigen, was schon passt. Perfekt = +50, knapp = +25, sonst BUMM! |
| 🕺 **Figuren-Challenge** | Eine Figur wird angesagt (Flugzeug, Superheld, Pinguin, Disco …), an jedem Spieler erscheinen zwei Zielkreise. Beide Hände rein, je schneller, desto mehr Punkte. Wer zu zweit Erster ist, bekommt +10. |

Weitere Ideen: Rhythmus-Tanz, Quiz mit dem Körper, Schere-Stein-Papier.

### Eigene Spiele

Jedes Spiel ist eine Datei in [`js/games/`](js/games/) und meldet sich mit `CamGames.register({...})` an
(Aufbau siehe [`js/games/registry.js`](js/games/registry.js)), dann in `tv.html` einbinden. Die Spiele bekommen
über `api` die Spieler mit Händen, Kopf und Rumpf, Punkte-Vergabe, Effekte und Sounds.

## Technik

- **Handy (`cam.html`)**: Kamera per `getUserMedia`, Körpererkennung mit
  [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (bis zu 2 Personen, 33 Punkte je Person).
  Die Erkennung läuft **auf dem Handy**, weil TV-Browser dafür meist zu schwach sind.
- **Verbindung** per WebRTC ([PeerJS](https://peerjs.com)). Das Handy schickt
  - das **Kamerabild** als Videostream (der TV zeigt es gespiegelt als Hintergrund),
  - die **Körperpunkte** über einen Datenkanal (~25× pro Sekunde, wenige hundert Bytes).
- **TV (`tv.html`)**: zeichnet Spiel, Hände und Effekte auf einem Canvas über dem Video, prüft Treffer und zählt Punkte.
- Alle Bibliotheken und das KI-Modell liegen in `vendor/` (PeerJS & qrcode: MIT, MediaPipe: Apache 2.0), es wird kein CDN gebraucht.
- Die Kamera geht nur über **https** (GitHub Pages) oder `localhost`.

### Testen ohne Handy

```bash
python3 -m http.server 8000
```

- `http://localhost:8000/tv.html?demo`: Die **Maus ist die Hand** (Klick = Klatschen), zum Ausprobieren. Figuren-Challenge und Mauer-Lauf brauchen einen echten Körper und fehlen hier.
- `http://localhost:8000/tv.html?local`: TV und Kamera-Seite in zwei Tabs desselben Browsers, ohne Internet
  (Laptop-Kamera, nur Skelett, kein Videobild am „TV“).

### Hinweise

- Verzögerung Handy → TV etwa 0,1–0,3 s. Für Fang- und Ausweichspiele reicht das gut.
- Samsung- (Tizen) und LG-Browser (webOS) können WebRTC-Video nicht immer anzeigen. Dann einen Laptop per HDMI,
  Fire TV oder Chromecast nehmen.
- Gutes Licht hilft der Erkennung sehr, Gegenlicht (Fenster hinter euch) stört.
