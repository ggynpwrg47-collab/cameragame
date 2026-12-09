/* 🫧 Seifenblasen-Jagd: Blasen steigen auf und werden mit den Händen zerplatzt. */
(function () {
  var bubbles, acc;

  function spawn(api) {
    var W = api.W, H = api.H, rand = api.rand, progress = api.progress;
    var roll = Math.random();
    var type = 'normal';
    if (roll < 0.06) type = 'gold';
    else if (roll < 0.06 + (progress > 0.08 ? 0.11 : 0)) type = 'bomb';
    else if (roll < 0.45) type = 'small';
    var r = type === 'small' ? H * rand(0.035, 0.045) : type === 'gold' ? H * 0.05 : type === 'bomb' ? H * 0.058 : H * rand(0.06, 0.085);
    var speed = H * rand(0.15, 0.23) * (1 + progress * 0.9) * (type === 'gold' ? 1.45 : 1);
    bubbles.push({
      type: type, r: r, bx: rand(W * 0.07, W * 0.93), x: 0, y: H + r, vy: speed,
      wob: rand(0.7, 1.6), ph: rand(0, 6.28), amp: W * rand(0.008, 0.025), hue: rand(0, 360), t: 0
    });
  }

  function colorOf(b) {
    return b.type === 'gold' ? '#ffd166' : b.type === 'bomb' ? '#ff4040' : 'hsl(' + b.hue + ',90%,70%)';
  }

  function pop(b, pl, api) {
    if (b.type === 'bomb') {
      api.score(pl, -30, b.x, b.y);
      api.shake(0.45); api.flash(0.5);
      api.Sound.bomb();
      api.burst(b.x, b.y, b.r, '#ff6b35', 26);
    } else {
      api.score(pl, b.type === 'gold' ? 50 : b.type === 'small' ? 20 : 10, b.x, b.y, { combo: true });
      if (b.type === 'gold') api.Sound.gold(); else api.Sound.pop(1 - b.r / (api.H * 0.09));
      api.burst(b.x, b.y, b.r, colorOf(b), b.type === 'gold' ? 22 : 12);
    }
  }

  function drawBubble(ctx, b, rand) {
    var x = b.x, y = b.y, r = b.r;
    if (b.type === 'bomb') {
      var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      g.addColorStop(0, '#666'); g.addColorStop(1, '#111');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ff4040'; ctx.lineWidth = r * 0.12;
      ctx.stroke();
      ctx.strokeStyle = '#c9a26b'; ctx.lineWidth = r * 0.1;
      ctx.beginPath(); ctx.moveTo(x + r * 0.5, y - r * 0.75); ctx.quadraticCurveTo(x + r * 0.9, y - r * 1.3, x + r * 0.6, y - r * 1.45); ctx.stroke();
      ctx.fillStyle = Math.random() < 0.5 ? '#ffd166' : '#ff6b35';
      ctx.beginPath(); ctx.arc(x + r * 0.6, y - r * 1.45, r * rand(0.12, 0.22), 0, Math.PI * 2); ctx.fill();
      ctx.font = '900 ' + Math.round(r * 0.9) + 'px Nunito, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ff4040';
      ctx.fillText('✕', x, y + r * 0.05);
      return;
    }
    var gold = b.type === 'gold';
    var g2 = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    if (gold) {
      g2.addColorStop(0, 'rgba(255,255,230,0.95)');
      g2.addColorStop(0.5, 'rgba(255,209,102,0.75)');
      g2.addColorStop(1, 'rgba(230,150,20,0.9)');
    } else {
      g2.addColorStop(0, 'rgba(255,255,255,0.55)');
      g2.addColorStop(0.6, 'hsla(' + b.hue + ',90%,75%,0.18)');
      g2.addColorStop(0.92, 'hsla(' + ((b.hue + 60) % 360) + ',95%,70%,0.55)');
      g2.addColorStop(1, 'hsla(' + ((b.hue + 120) % 360) + ',95%,80%,0.8)');
    }
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = gold ? '#fff3c4' : 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.11, -0.7, 0, Math.PI * 2); ctx.fill();
    if (gold) {
      ctx.font = '900 ' + Math.round(r * 0.75) + 'px Nunito, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#a66a00';
      ctx.fillText('★', x, y + r * 0.05);
    }
  }

  CamGames.register({
    id: 'bubbles',
    icon: '🫧',
    title: 'Seifenblasen-Jagd',
    howto: 'Zerplatzt die Blasen mit den Händen! ⭐ = 50 Punkte, 💣 Bomben meiden!',
    duration: 60,
    start: function () { bubbles = []; acc = 0.5; },
    update: function (dt, api) {
      var H = api.H;
      var rate = (1.3 + api.progress * 2.2) * (api.nPlayers === 2 ? 1.5 : 1);
      acc += dt * rate;
      while (acc >= 1) { acc -= 1; spawn(api); }
      for (var i = bubbles.length - 1; i >= 0; i--) {
        var b = bubbles[i];
        b.t += dt;
        b.y -= b.vy * dt;
        b.x = b.bx + Math.sin(b.t * b.wob * 2 + b.ph) * b.amp;
        if (b.y < -b.r * 2) { bubbles.splice(i, 1); continue; }
        if (b.y > H - b.r * 0.2) continue; // erst treffbar, wenn sichtbar
        for (var p = 0; p < api.players.length; p++) {
          if (api.handHit(api.players[p], b.x, b.y, b.r)) { pop(b, api.players[p], api); bubbles.splice(i, 1); break; }
        }
      }
    },
    draw: function (ctx, api) {
      bubbles.forEach(function (b) { drawBubble(ctx, b, api.rand); });
    },
    end: function (api) {
      bubbles.forEach(function (b) { api.burst(b.x, b.y, b.r, colorOf(b), 6); });
      bubbles = [];
    }
  });
})();
