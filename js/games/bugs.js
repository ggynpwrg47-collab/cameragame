/* 👏 Fliegen klatschen: Insekten schwirren herum – durch Klatschen fangen.
 * Bienen und Fliegen geben Punkte, Schmetterlinge bitte verschonen! */
(function () {
  var TYPES = {
    bee: { e: '🐝', pts: 15, speed: 0.22, jitter: 1.5, size: 0.075 },
    fly: { e: '🪰', pts: 25, speed: 0.38, jitter: 4, size: 0.06 },
    butterfly: { e: '🦋', pts: -20, speed: 0.16, jitter: 1, size: 0.085 }
  };
  var bugs, rings, acc;

  function spawn(api) {
    var W = api.W, H = api.H, rand = api.rand;
    var roll = Math.random();
    var type = roll < 0.2 ? 'butterfly' : roll < 0.45 + api.progress * 0.15 ? 'fly' : 'bee';
    var side = Math.floor(Math.random() * 3); // links, rechts, oben
    var x = side === 0 ? -H * 0.05 : side === 1 ? W + H * 0.05 : rand(W * 0.1, W * 0.9);
    var y = side === 2 ? -H * 0.05 : rand(H * 0.15, H * 0.75);
    bugs.push({
      type: type, x: x, y: y, ang: Math.atan2(H * 0.45 - y, W / 2 - x) + rand(-0.5, 0.5),
      life: rand(6, 9), t: rand(0, 10), leaving: false
    });
  }

  CamGames.register({
    id: 'bugs',
    icon: '👏',
    title: 'Fliegen klatschen',
    howto: 'Klatscht in die Hände, wo eine 🐝 Biene (+15) oder 🪰 Fliege (+25) ist! 🦋 Schmetterlinge verschonen (−20).',
    duration: 60,
    start: function () { bugs = []; rings = []; acc = 1; },
    update: function (dt, api) {
      var W = api.W, H = api.H;
      var target = Math.round((2 + api.progress * 3) * (api.nPlayers === 2 ? 1.6 : 1));
      var active = bugs.filter(function (b) { return !b.leaving; }).length;
      acc += dt;
      if (active < target && acc > 0.5) { acc = 0; spawn(api); }
      for (var i = bugs.length - 1; i >= 0; i--) {
        var b = bugs[i], T = TYPES[b.type];
        b.t += dt;
        b.life -= dt;
        if (b.life <= 0) b.leaving = true;
        // herumschwirren: Richtung ändert sich zufällig, am Rand zurück zur Mitte
        b.ang += (Math.sin(b.t * 2.3) + Math.sin(b.t * 5.1 + i)) * T.jitter * dt + api.rand(-1, 1) * T.jitter * dt;
        if (!b.leaving) {
          var mx = W * 0.08, my = H * 0.12;
          if (b.x < mx || b.x > W - mx || b.y < my || b.y > H * 0.85) {
            var want = Math.atan2(H * 0.45 - b.y, W / 2 - b.x);
            var d = Math.atan2(Math.sin(want - b.ang), Math.cos(want - b.ang));
            b.ang += d * Math.min(1, dt * 4);
          }
        }
        var sp = H * T.speed * (1 + api.progress * 0.5) * (b.leaving ? 1.8 : 1);
        b.x += Math.cos(b.ang) * sp * dt;
        b.y += Math.sin(b.ang) * sp * dt;
        if (b.leaving && (b.x < -H * 0.2 || b.x > W + H * 0.2 || b.y < -H * 0.2 || b.y > H * 1.2)) bugs.splice(i, 1);
      }
      for (var j = rings.length - 1; j >= 0; j--) {
        rings[j].life -= dt * 2.5;
        if (rings[j].life <= 0) rings.splice(j, 1);
      }
    },
    onClap: function (pl, x, y, api) {
      var H = api.H;
      var reach = H * 0.12;
      rings.push({ x: x, y: y, life: 1, color: pl.color, r: reach });
      api.Sound.clap();
      var caught = 0;
      for (var i = bugs.length - 1; i >= 0; i--) {
        var b = bugs[i], T = TYPES[b.type];
        if (Math.hypot(b.x - x, b.y - y) > reach + H * T.size * 0.4) continue;
        bugs.splice(i, 1);
        caught++;
        if (T.pts < 0) {
          api.score(pl, T.pts, b.x, b.y, { text: '🦋 ' + T.pts });
          api.Sound.bomb();
          api.flash(0.3, '180,80,255');
          api.burst(b.x, b.y, H * 0.03, '#c77dff', 14);
        } else {
          api.score(pl, T.pts, b.x, b.y, { combo: true });
          api.burst(b.x, b.y, H * 0.03, b.type === 'bee' ? '#ffd166' : '#6c757d', 12);
        }
      }
      if (caught && bugs.length === 0) api.Sound.gold();
    },
    draw: function (ctx, api) {
      var H = api.H;
      rings.forEach(function (r) {
        ctx.globalAlpha = r.life;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = H * 0.012 * r.life;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (1.3 - r.life * 0.5), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '900 ' + Math.round(H * 0.045) + 'px Nunito, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('KLATSCH!', r.x, r.y - r.r * 1.3);
        ctx.globalAlpha = 1;
      });
    },
    drawOver: function (ctx, api) {
      var H = api.H;
      bugs.forEach(function (b) {
        var T = TYPES[b.type];
        var flip = Math.cos(b.ang) > 0;   // Emojis schauen nach links → bei Flug nach rechts spiegeln
        var flap = Math.sin(b.t * 30) * 0.12;
        api.emoji(ctx, T.e, b.x, b.y, H * T.size, flap, null, flip);
      });
    },
    end: function () { bugs = []; rings = []; }
  });
})();
