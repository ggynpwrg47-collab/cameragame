# Kamera-Party 📷🫧

Bewegungsspiele für den Fernseher: **Ein Handy filmt euch**, der **TV zeigt euch gespiegelt im Spiel**.
Eine KI erkennt eure Hände und euren Körper, damit fangt und zerplatzt ihr, was über den Bildschirm fliegt.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation (gleicher Aufbau wie Quiznight).

## Spielen

1. Auf dem **Fernseher** (Fire TV/Silk, Chromecast mit Google TV, Laptop per HDMI …)
   `https://<github-name>.github.io/cameragame/tv.html` öffnen.
2. Mit **einem Handy** den QR-Code scannen (oder `…/cam.html` öffnen und den Raum-Code eingeben) und die Kamera erlauben.
3. Handy **quer** unter oder neben den Fernseher stellen, Rückkamera zu euch, **2–3 m Abstand**.
   Alle Spieler sollten von Kopf bis Hüfte im Bild sein.
4. **Beide Hände hoch** halten, bis der Ring voll ist, dann geht die Runde los (oder „▶ Runde starten“ am Handy, oder `Enter` am TV).

**Am TV/Laptop:** `Enter` = Start · `Esc` = Runde abbrechen · `F` = Vollbild · `M` = Ton an/aus

## Spiele

| Spiel | Ablauf |
|---|---|
| 🫧 **Seifenblasen-Jagd** | 60 Sekunden lang steigen Blasen auf, die man mit den Händen zerplatzt. Klein = 20, normal = 10, ⭐ Gold = 50, 💣 Bombe = −30 Punkte. Schnell hintereinander gibt's Combo-Bonus. Allein auf Rekordjagd oder zu zweit: 💙 Blau (links) gegen 🩷 Pink (rechts). |

Ideen für weitere Spiele: Obst-Ninja, Loch in der Wand, Meteoritenregen, Torwart, Spiegel-Duell, Rhythmus-Tanz, Quiz mit dem Körper.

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

- `http://localhost:8000/tv.html?demo`: Die **Maus ist die Hand**, zum Ausprobieren des Spiels.
- `http://localhost:8000/tv.html?local`: TV und Kamera-Seite in zwei Tabs desselben Browsers, ohne Internet
  (Laptop-Kamera, nur Skelett, kein Videobild am „TV“).

### Hinweise

- Verzögerung Handy → TV etwa 0,1–0,3 s. Für Fang- und Ausweichspiele reicht das gut.
- Samsung- (Tizen) und LG-Browser (webOS) können WebRTC-Video nicht immer anzeigen. Dann einen Laptop per HDMI,
  Fire TV oder Chromecast nehmen.
- Gutes Licht hilft der Erkennung sehr, Gegenlicht (Fenster hinter euch) stört.
