/* 🕺 Figuren-Challenge: Eine Figur wird angesagt, an jedem Spieler erscheinen zwei Zielkreise.
 * Wer zuerst beide Hände in den Kreisen hat, bekommt die meisten Punkte. */
(function () {
  // Zielpunkte der Hände in Schulterbreiten, gemessen von der Schultermitte
  // (x: + = rechts auf dem Bildschirm, y: + = nach unten). Der TV ist ein Spiegel:
  // was links auf dem Bildschirm ist, ist auch die linke Hand des Spielers.
  var POSES = [
    { name: 'Flugzeug', icon: '✈️', a: [-2.2, 0], b: [2.2, 0] },
    { name: 'Hände hoch!', icon: '🙌', a: [-1.1, -1.6], b: [1.1, -1.6] },
    { name: 'Muskeln zeigen', icon: '💪', a: [-1.35, -0.9], b: [1.35, -0.9] },
    { name: 'Linken Arm hoch', icon: '☝️', a: [-0.9, -1.7], b: [1.0, 1.3] },
    { name: 'Rechten Arm hoch', icon: '☝️', a: [-1.0, 1.3], b: [0.9, -1.7] },
    { name: 'Disco!', icon: '🕺', a: [-1.0, 1.3], b: [1.6, -1.5] },
    { name: 'Disco andersrum', icon: '💃', a: [-1.6, -1.5], b: [1.0, 1.3] },
    { name: 'Hände auf den Kopf', icon: '🤯', a: [-0.4, -1.0], b: [0.4, -1.0] },
    { name: 'Pinguin', icon: '🐧', a: [-1.0, 1.3], b: [1.0, 1.3] },
    { name: 'Superheld', icon: '🦸', a: [-1.75, -1.2], b: [1.75, -1.2] },
    { name: 'Beide Arme nach links', icon: '👈', a: [-2.2, -0.3], b: [-1.1, 0.2] },
    { name: 'Beide Arme nach rechts', icon: '👉', a: [1.1, 0.2], b: [2.2, -0.3] },
    { name: 'Hände vor die Brust', icon: '🙏', a: [-0.25, 0.6], b: [0.25, 0.6] }
  ];
  var HOLD_S = 0.35;
  var order, idx, cur, t, dur, state, after;

  function nextPose(api) {
    if (!order.length) order = shuffle(POSES.slice());
    cur = order.pop();
    idx++;
    t = 0;
    dur = Math.max(2.6, 4.2 - api.progress * 1.6);
    after = 0;
    state = api.players.map(function () { return { hold: 0, done: false, place: 0 }; });
    api.Sound.beep(false);
  }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  function targets(pl, api) {
    var an = api.anchor(pl);
    if (!an) return null;
    var r = Math.max(api.H * 0.045, an.sw * 0.55);
    return {
      r: r,
      p: [cur.a, cur.b].map(function (q) { return { x: an.x + q[0] * an.sw, y: an.y + q[1] * an.sw }; })
    };
  }

  // Liegen beide Hände in den Kreisen? Welche Hand wohin, ist egal.
  function fit(pl, tg) {
    var h = pl.hands;
    if (!h[0].on || !h[1].on) return [false, false];
    function inC(hh, c) { return Math.hypot(hh.x - c.x, hh.y - c.y) < tg.r; }
    var s1 = [inC(h[0], tg.p[0]), inC(h[1], tg.p[1])];
    var s2 = [inC(h[1], tg.p[0]), inC(h[0], tg.p[1])];
    return (s2[0] + s2[1] > s1[0] + s1[1]) ? s2 : s1;
  }

  CamGames.register({
    id: 'poses',
    icon: '🕺',
    title: 'Figuren-Challenge',
    howto: 'Macht die Figur nach: Beide Hände in die Kreise! Je schneller, desto mehr Punkte.',
    duration: 60,
    needsBody: true,
    start: function (api) { order = []; idx = 0; nextPose(api); },
    update: function (dt, api) {
      t += dt;
      var allDone = true;
      api.players.forEach(function (pl, i) {
        var s = state[i];
        if (!s || s.done) return;
        allDone = false;
        var tg = targets(pl, api);
        var f = tg ? fit(pl, tg) : [false, false];
        if (f[0] && f[1]) s.hold += dt; else s.hold = Math.max(0, s.hold - dt * 2);
        if (s.hold >= HOLD_S) {
          s.done = true;
          var place = state.filter(function (x) { return x.done; }).length;
          s.place = place;
          var pts = 20 + Math.round(30 * Math.max(0, 1 - t / dur)) + (api.nPlayers === 2 && place === 1 ? 10 : 0);
          var c = tg.p[0];
          api.score(pl, pts, (tg.p[0].x + tg.p[1].x) / 2, Math.min(tg.p[0].y, tg.p[1].y) - tg.r, { text: '+' + pts + (place === 1 && api.nPlayers === 2 ? ' Erster!' : '') });
          api.Sound.gold();
          api.burst(c.x, c.y, tg.r, pl.color, 10);
          api.burst(tg.p[1].x, tg.p[1].y, tg.r, pl.color, 10);
        }
      });
      if (allDone) after += dt;
      if (t >= dur || after > 0.7) {
        if (!allDone) api.Sound.pop(0.1);
        nextPose(api);
      }
    },
    draw: function (ctx, api) {
      var H = api.H, W = api.W;
      // Ansage oben mit Zeitbalken
      // (unten, damit oben Köpfe und Hände frei bleiben)
      var bw = W * 0.46, bh = H * 0.012, bx = (W - bw) / 2, top = H * 0.8, by = top + H * 0.13;
      ctx.fillStyle = 'rgba(10,6,30,0.65)';
      ctx.fillRect(bx - H * 0.02, top, bw + H * 0.04, H * 0.17);
      api.emoji(ctx, cur.icon, bx + H * 0.05, top + H * 0.065, H * 0.08);
      ctx.fillStyle = '#ffd166';
      ctx.font = '900 ' + Math.round(H * 0.065) + 'px Nunito, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(cur.name, W / 2 + H * 0.05, top + H * 0.065, bw * 0.78);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = t / dur > 0.75 ? '#ff5d73' : '#ffd166';
      ctx.fillRect(bx, by, bw * Math.max(0, 1 - t / dur), bh);

      api.players.forEach(function (pl, i) {
        var tg = targets(pl, api);
        var s = state[i];
        if (!tg || !s) return;
        var f = s.done ? [true, true] : fit(pl, tg);
        tg.p.forEach(function (c, k) {
          ctx.lineWidth = H * 0.008;
          ctx.strokeStyle = s.done ? '#9ef01a' : pl.color;
          ctx.setLineDash(s.done || f[k] ? [] : [H * 0.015, H * 0.012]);
          ctx.fillStyle = s.done ? 'rgba(158,240,26,0.35)' : f[k] ? pl.glow : 'rgba(255,255,255,0.08)';
          ctx.beginPath(); ctx.arc(c.x, c.y, tg.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.setLineDash([]);
          if (!s.done && !f[k]) api.emoji(ctx, '✋', c.x, c.y, tg.r * 0.9, 0, 0.5);
        });
        if (s.done) {
          var hd = api.head(pl);
          if (hd) api.emoji(ctx, s.place === 1 ? '🥇' : '✅', hd.x, hd.y - hd.r * 1.8, H * 0.08);
        }
      });
    }
  });
})();
