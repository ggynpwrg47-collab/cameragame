/* 🍉 Obst-Ninja: Obst fliegt hoch – mit schnellen Handbewegungen zerschneiden. */
(function () {
  var FRUITS = [
    { e: '🍉', c: '#ff4d6d' }, { e: '🍎', c: '#e63946' }, { e: '🍊', c: '#ff9f1c' }, { e: '🍋', c: '#ffe066' },
    { e: '🍍', c: '#ffd166' }, { e: '🥝', c: '#80b918' }, { e: '🍑', c: '#ffadad' }, { e: '🍐', c: '#b5e48c' }, { e: '🥥', c: '#f1f1f1' }
  ];
  var fruits, halves, acc, G;

  function volley(api) {
    var W = api.W, H = api.H, rand = api.rand;
    var n = 1 + Math.floor(Math.random() * (1.5 + api.progress * 2.5)) + (api.nPlayers === 2 ? 1 : 0);
    for (var i = 0; i < n; i++) {
      var bomb = api.progress > 0.08 && Math.random() < 0.13;
      var f = bomb ? { e: '💣', c: '#ff6b35' } : FRUITS[Math.floor(Math.random() * FRUITS.length)];
      var x = rand(W * 0.15, W * 0.85);
      var r = H * (bomb ? 0.06 : rand(0.06, 0.075));
      fruits.push({
        e: f.e, c: f.c, bomb: bomb, x: x, y: H + r, r: r,
        vx: (W / 2 - x) * rand(0.15, 0.45) + W * rand(-0.05, 0.05),
        vy: -H * rand(1.25, 1.5), rot: rand(0, 6), vr: rand(-3, 3), delay: i * rand(0.05, 0.25)
      });
    }
  }

  function slice(f, pl, h, api) {
    if (f.bomb) {
      api.score(pl, -30, f.x, f.y);
      api.Sound.bomb();
      api.shake(0.5); api.flash(0.5);
      api.burst(f.x, f.y, f.r, '#ff6b35', 28);
      return;
    }
    // mehrere Früchte in einem Schwung → Bonus
    var now = api.now;
    h.swipeN = now - (h.swipeAt || 0) < 350 ? (h.swipeN || 0) + 1 : 1;
    h.swipeAt = now;
    var pts = 10 + (h.swipeN - 1) * 5;
    api.score(pl, pts, f.x, f.y, { text: '+' + pts + (h.swipeN >= 2 ? '  ' + h.swipeN + '× Schnitt!' : '') });
    api.Sound.slice();
    api.burst(f.x, f.y, f.r, f.c, 16, 0.8);
    // Schnittrichtung = Handbewegung
    var ang = Math.atan2(h.y - h.py, h.x - h.px);
    var nx = -Math.sin(ang), ny = Math.cos(ang);
    [-1, 1].forEach(function (side) {
      halves.push({
        e: f.e, x: f.x, y: f.y, r: f.r, rot: f.rot, cut: ang - f.rot, side: side,
        vx: f.vx * 0.5 + nx * side * api.H * 0.35, vy: Math.min(f.vy, 0) * 0.3 + ny * side * api.H * 0.35,
        vr: side * 3, life: 1.2
      });
    });
  }

  CamGames.register({
    id: 'ninja',
    icon: '🍉',
    title: 'Obst-Ninja',
    howto: 'Zerschneidet das Obst mit schnellen Wischbewegungen! Mehrere auf einmal = Bonus. 💣 nicht berühren!',
    duration: 60,
    trails: true,
    start: function (api) { fruits = []; halves = []; acc = 0.6; },
    update: function (dt, api) {
      var H = api.H;
      G = H * 1.5;
      acc += dt / Math.max(0.75, 1.5 - api.progress * 0.75);
      if (acc >= 1) { acc = 0; volley(api); }
      var minSpeed = H * 1.3;   // so schnell muss die Hand sein, damit es schneidet
      for (var i = fruits.length - 1; i >= 0; i--) {
        var f = fruits[i];
        if (f.delay > 0) { f.delay -= dt; continue; }
        f.vy += G * dt;
        f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vr * dt;
        if (f.y > H + f.r * 2 && f.vy > 0) { fruits.splice(i, 1); continue; }
        var done = false;
        for (var p = 0; p < api.players.length && !done; p++) {
          var pl = api.players[p];
          for (var k = 0; k < 2; k++) {
            var h = pl.hands[k];
            if (!h.on || h.speed < minSpeed) continue;
            if (api.segDist(f.x, f.y, h.px, h.py, h.x, h.y) < f.r + api.handR * 0.5) {
              slice(f, pl, h, api);
              fruits.splice(i, 1);
              done = true;
              break;
            }
          }
        }
      }
      for (var j = halves.length - 1; j >= 0; j--) {
        var hv = halves[j];
        hv.vy += G * dt;
        hv.x += hv.vx * dt; hv.y += hv.vy * dt; hv.rot += hv.vr * dt;
        hv.life -= dt;
        if (hv.life <= 0 || hv.y > H + hv.r * 2) halves.splice(j, 1);
      }
    },
    draw: function (ctx, api) {
      halves.forEach(function (hv) {
        var c = api.emojiCanvas(hv.e, hv.r * 2);
        var d = c.width * (hv.r * 2) / Math.max(8, Math.round(hv.r * 2 / 8) * 8);
        ctx.save();
        ctx.translate(hv.x, hv.y);
        ctx.rotate(hv.rot + hv.cut);
        ctx.globalAlpha = Math.min(1, hv.life * 2);
        // nur eine Hälfte (oberhalb bzw. unterhalb der Schnittlinie) zeigen
        ctx.beginPath();
        ctx.rect(-d, hv.side < 0 ? -d : 0, d * 2, d);
        ctx.clip();
        ctx.rotate(-hv.cut);
        ctx.drawImage(c, -d / 2, -d / 2, d, d);
        ctx.restore();
      });
      fruits.forEach(function (f) {
        if (f.delay > 0) return;
        api.emoji(ctx, f.e, f.x, f.y, f.r * 2, f.rot);
      });
    },
    end: function (api) {
      fruits.forEach(function (f) { if (f.delay <= 0) api.burst(f.x, f.y, f.r, f.c, 6); });
      fruits = []; halves = [];
    }
  });
})();
