/* ☄️ Meteoritenregen: Steine fallen vom Himmel – mit dem ganzen Körper ausweichen.
 * Wer steht, sammelt laufend Punkte. Sterne mit Kopf, Körper oder Händen einsammeln. */
(function () {
  var rocks, stars, acc, st;

  function spawn(api) {
    var W = api.W, H = api.H, rand = api.rand, p = api.progress;
    if (Math.random() < 0.16) {
      var r = H * 0.045;
      stars.push({ x: rand(W * 0.08, W * 0.92), y: -r, r: r, vy: H * rand(0.22, 0.3), rot: 0 });
      return;
    }
    var rr = H * rand(0.045, 0.08);
    rocks.push({
      x: rand(W * 0.05, W * 0.95), y: -rr * 1.2, r: rr,
      vx: W * rand(-0.03, 0.03), vy: H * rand(0.38, 0.52) * (1 + p * 0.8),
      rot: rand(0, 6.28), vr: rand(-2, 2), warn: 0.75, seed: Math.random() * 1000
    });
  }

  function drawRock(ctx, m, H) {
    // Feuerschweif nach oben
    var len = m.r * 3.2;
    var g = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 0.25, m.y - len);
    g.addColorStop(0, 'rgba(255,170,60,0.85)');
    g.addColorStop(0.4, 'rgba(255,90,40,0.45)');
    g.addColorStop(1, 'rgba(255,60,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(m.x - m.r * 0.9, m.y);
    ctx.lineTo(m.x - m.vx * 0.25, m.y - len);
    ctx.lineTo(m.x + m.r * 0.9, m.y);
    ctx.closePath();
    ctx.fill();
    // Stein mit Kratern
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.rot);
    var rg = ctx.createRadialGradient(-m.r * 0.3, -m.r * 0.3, m.r * 0.1, 0, 0, m.r);
    rg.addColorStop(0, '#a08070'); rg.addColorStop(1, '#4a3328');
    ctx.fillStyle = rg;
    ctx.beginPath();
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * Math.PI * 2;
      var rr = m.r * (0.85 + 0.15 * Math.sin(m.seed + i * 2.3));
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = m.r * 0.08;
    ctx.stroke();
    ctx.fillStyle = 'rgba(40,25,20,0.55)';
    [[0.3, -0.2, 0.22], [-0.35, 0.25, 0.16], [0.1, 0.4, 0.12]].forEach(function (c) {
      ctx.beginPath(); ctx.arc(c[0] * m.r, c[1] * m.r, c[2] * m.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }

  CamGames.register({
    id: 'meteors',
    icon: '☄️',
    title: 'Meteoritenregen',
    howto: 'Weicht den Steinen mit dem ganzen Körper aus! Jeder Treffer kostet 40 Punkte. ⭐ einsammeln = +25.',
    duration: 60,
    start: function () { rocks = []; stars = []; acc = 0.3; st = [{ inv: 0, acc: 0 }, { inv: 0, acc: 0 }]; },
    update: function (dt, api) {
      var H = api.H, now = api.now;
      acc += dt * (0.9 + api.progress * 2.3) * (api.nPlayers === 2 ? 1.35 : 1);
      while (acc >= 1) { acc -= 1; spawn(api); }

      // Fürs Durchhalten gibt's laufend Punkte (10 pro Sekunde, nicht während man getroffen blinkt)
      api.players.forEach(function (pl) {
        var s = st[pl.i];
        if (now < s.inv || now - pl.seen > 600) return;
        s.acc += dt * 10;
        if (s.acc >= 1) { var n = Math.floor(s.acc); s.acc -= n; api.score(pl, n, 0, 0, { silent: true }); }
      });

      for (var i = rocks.length - 1; i >= 0; i--) {
        var m = rocks[i];
        if (m.warn > 0) { m.warn -= dt; continue; }
        m.y += m.vy * dt; m.x += m.vx * dt; m.rot += m.vr * dt;
        if (m.y > H + m.r * 2) { rocks.splice(i, 1); continue; }
        for (var p = 0; p < api.players.length; p++) {
          var pl = api.players[p], s = st[pl.i];
          if (now < s.inv) continue;
          if (api.hitsBody(pl, m.x, m.y, m.r * 0.8)) {
            s.inv = now + 1500;
            api.score(pl, -40, m.x, m.y - m.r);
            api.Sound.bomb();
            api.shake(0.4); api.flash(0.45);
            api.burst(m.x, m.y, m.r, '#ff8a3d', 24);
            rocks.splice(i, 1);
            break;
          }
        }
      }
      for (var j = stars.length - 1; j >= 0; j--) {
        var s2 = stars[j];
        s2.y += s2.vy * dt; s2.rot += dt * 2;
        if (s2.y > H + s2.r) { stars.splice(j, 1); continue; }
        for (var q = 0; q < api.players.length; q++) {
          var pq = api.players[q];
          if (api.hitsBody(pq, s2.x, s2.y, s2.r) || api.handHit(pq, s2.x, s2.y, s2.r)) {
            api.score(pq, 25, s2.x, s2.y);
            api.Sound.gold();
            api.burst(s2.x, s2.y, s2.r, '#ffd166', 16);
            stars.splice(j, 1);
            break;
          }
        }
      }
    },
    draw: function (ctx, api) {
      var H = api.H;
      // Warnung oben, wo gleich ein Stein kommt
      rocks.forEach(function (m) {
        if (m.warn <= 0) return;
        var a = 0.5 + 0.5 * Math.sin(api.now / 70);
        ctx.fillStyle = 'rgba(255,70,50,' + (0.45 + a * 0.5) + ')';
        ctx.beginPath();
        ctx.moveTo(m.x - H * 0.03, H * 0.012);
        ctx.lineTo(m.x + H * 0.03, H * 0.012);
        ctx.lineTo(m.x, H * 0.06);
        ctx.closePath();
        ctx.fill();
      });
      stars.forEach(function (s) { api.emoji(ctx, '⭐', s.x, s.y, s.r * 2, Math.sin(s.rot) * 0.4); });
      rocks.forEach(function (m) { if (m.warn <= 0) drawRock(ctx, m, H); });
    },
    drawOver: function (ctx, api) {
      // getroffene Spieler blinken rot
      api.players.forEach(function (pl) {
        if (api.now >= st[pl.i].inv || Math.floor(api.now / 120) % 2) return;
        var hd = api.head(pl);
        if (!hd) return;
        ctx.strokeStyle = 'rgba(255,60,60,0.9)';
        ctx.lineWidth = api.H * 0.012;
        ctx.beginPath(); ctx.arc(hd.x, hd.y, hd.r * 1.2, 0, Math.PI * 2); ctx.stroke();
      });
    },
    end: function (api) {
      rocks.forEach(function (m) { if (m.warn <= 0) api.burst(m.x, m.y, m.r, '#ff8a3d', 6); });
      rocks = []; stars = [];
    }
  });
})();
