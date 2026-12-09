/* 🧤 Torwart: Bälle fliegen aus der Tiefe aufs Tor – mit den Händen halten.
 * Zu zweit hat jeder seine Tor-Hälfte (Blau links, Pink rechts). */
(function () {
  var balls, acc, turn, R;

  function spawn(api) {
    var W = api.W, H = api.H, rand = api.rand;
    var owner = api.nPlayers === 2 ? (turn++ % 2) : 0;
    var x1 = api.nPlayers === 2 ? (owner === 0 ? 0.08 : 0.54) : 0.1;
    var x2 = api.nPlayers === 2 ? (owner === 0 ? 0.46 : 0.92) : 0.9;
    var gold = Math.random() < 0.1;
    balls.push({
      owner: owner, gold: gold,
      sx: W * rand(0.42, 0.58), sy: H * 0.3,
      tx: W * rand(x1, x2), ty: H * rand(0.2, 0.82),
      t: 0, dur: Math.max(0.85, 1.7 - api.progress * 0.85) * (gold ? 0.75 : 1),
      state: 'fly', x: 0, y: 0, r: 0, vx: 0, vy: 0, life: 1, spin: rand(-6, 6), rot: 0
    });
  }

  function pos(b) {
    var k = Math.min(1, b.t / b.dur);
    var p = k * k;                        // Perspektive: wird zum Ende hin schneller
    b.x = b.sx + (b.tx - b.sx) * p;
    b.y = b.sy + (b.ty - b.sy) * p - Math.sin(k * Math.PI) * R * 1.2; // leichter Bogen
    b.r = R * (0.12 + 0.88 * p);
    return k;
  }

  CamGames.register({
    id: 'goalie',
    icon: '🧤',
    title: 'Torwart',
    howto: 'Haltet die Bälle mit den Händen, bevor sie ins Tor gehen! Zu zweit: Blau hütet links, Pink rechts.',
    duration: 60,
    start: function (api) { balls = []; acc = 0.4; turn = Math.random() < 0.5 ? 0 : 1; },
    update: function (dt, api) {
      R = api.H * 0.075;
      var every = Math.max(0.7, 1.6 - api.progress * 0.8) / (api.nPlayers === 2 ? 1.4 : 1);
      acc += dt / every;
      if (acc >= 1) { acc = 0; spawn(api); }
      for (var i = balls.length - 1; i >= 0; i--) {
        var b = balls[i];
        b.rot += b.spin * dt;
        if (b.state === 'fly') {
          b.t += dt;
          var k = pos(b);
          var pl = api.players[b.owner];
          // erst kurz vorm Tor haltbar (vorher ist der Ball noch "weit weg")
          var h = pl && k > 0.7 ? api.handHit(pl, b.x, b.y, b.r * 1.1) : null;
          if (h) {
            b.state = 'saved';
            b.vx = (b.x - h.x) * 6 + api.rand(-1, 1) * api.H * 0.3;
            b.vy = -api.H * 0.9;
            api.score(pl, b.gold ? 40 : 20, b.x, b.y - b.r, { combo: true });
            api.Sound.save();
            api.burst(b.x, b.y, b.r, b.gold ? '#ffd166' : '#fff', 14);
          } else if (k >= 1) {
            b.state = 'goal';
            api.text(b.x, b.y - b.r, 'TOR!', '#ff5d5d', 0.06);
            api.Sound.goal();
            api.shake(0.15);
          }
        } else if (b.state === 'saved') {
          b.vy += api.H * 2 * dt;
          b.x += b.vx * dt; b.y += b.vy * dt;
          b.life -= dt * 1.2;
          if (b.life <= 0) balls.splice(i, 1);
        } else {
          // ins Netz: wird kleiner und verschwindet
          b.r *= 1 - dt * 2.5;
          b.life -= dt * 2;
          if (b.life <= 0) balls.splice(i, 1);
        }
      }
    },
    draw: function (ctx, api) {
      var W = api.W, H = api.H;
      // Tor: Pfosten, Latte und Netz
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (var x = W * 0.04; x < W * 0.96; x += H * 0.06) { ctx.beginPath(); ctx.moveTo(x, H * 0.06); ctx.lineTo(x, H); ctx.stroke(); }
      for (var y = H * 0.06; y < H; y += H * 0.06) { ctx.beginPath(); ctx.moveTo(W * 0.04, y); ctx.lineTo(W * 0.96, y); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = H * 0.018;
      ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(W * 0.04, H); ctx.lineTo(W * 0.04, H * 0.06); ctx.lineTo(W * 0.96, H * 0.06); ctx.lineTo(W * 0.96, H); ctx.stroke();
      if (api.nPlayers === 2) {
        ctx.setLineDash([H * 0.02, H * 0.02]);
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = H * 0.005;
        ctx.beginPath(); ctx.moveTo(W / 2, H * 0.06); ctx.lineTo(W / 2, H); ctx.stroke();
        ctx.setLineDash([]);
      }
      // Zielmarkierung: hier kommt der Ball an
      balls.forEach(function (b) {
        if (b.state !== 'fly') return;
        var k = b.t / b.dur;
        if (k < 0.25) return;
        var col = api.nPlayers === 2 ? api.players[b.owner].color : '#ffffff';
        ctx.globalAlpha = Math.min(0.8, (k - 0.25) * 1.5);
        ctx.strokeStyle = col;
        ctx.lineWidth = H * 0.006;
        ctx.beginPath(); ctx.arc(b.tx, b.ty, R * (1.4 - k * 0.4), 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.tx - R * 0.3, b.ty); ctx.lineTo(b.tx + R * 0.3, b.ty); ctx.moveTo(b.tx, b.ty - R * 0.3); ctx.lineTo(b.tx, b.ty + R * 0.3); ctx.stroke();
        ctx.globalAlpha = 1;
      });
    },
    drawOver: function (ctx, api) {
      balls.forEach(function (b) {
        if (b.r <= 1) return;
        var a = b.state === 'fly' ? 1 : Math.max(0, b.life);
        if (b.gold) {
          ctx.globalAlpha = a * 0.6;
          ctx.fillStyle = '#ffd166';
          ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.35, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
        // Schatten
        ctx.fillStyle = 'rgba(0,0,0,' + (0.25 * a) + ')';
        ctx.beginPath(); ctx.ellipse(b.x + b.r * 0.15, b.y + b.r * 0.95, b.r * 0.8, b.r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
        api.emoji(ctx, '⚽', b.x, b.y, b.r * 2, b.rot, a);
      });
    },
    end: function () { balls = []; }
  });
})();
