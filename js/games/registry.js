/* Jedes Spiel meldet sich hier an. Aufbau eines Spiels:
 *  id, icon, title, howto (Text im Countdown), duration (Sekunden)
 *  needsBody: braucht echte Körpererkennung (im Maus-Demo ausgeblendet)
 *  trails:    Wischspuren der Hände zeichnen
 *  start(api)            – neue Runde vorbereiten
 *  update(dt, api)       – Spiellogik pro Bild
 *  draw(ctx, api)        – unter den Händen zeichnen
 *  drawOver(ctx, api)    – über den Händen zeichnen (optional)
 *  onClap(pl, x, y, api) – Spieler hat geklatscht (optional)
 *  end(api)              – Runde vorbei (optional)
 * Was api bietet, steht in js/tv.js ("Schnittstelle für die Spiele"). */
var CamGames = { list: [], register: function (g) { this.list.push(g); } };
