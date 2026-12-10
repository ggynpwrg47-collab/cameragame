/* 🧱 Mauer-Lauf: Eine Mauer mit einem Figuren-Loch kommt auf euch zu.
 * Rechtzeitig die passende Haltung einnehmen (manchmal auch zur Seite gehen oder ducken),
 * damit Kopf, Schultern, Arme und Hüfte durchs Loch passen. */
(function () {
  var R_ARM = 0.42;          // Armbreite im Loch (in Schulterbreiten)
  var TOL = 0.15;            // etwas Spielraum beim Prüfen
  var CHECK = [0, 11, 12, 13, 14, 15, 16, 23, 24]; // Nase, Schultern, Ellbogen, Handgelenke, Hüfte

  // Arm als Kette von der Schulter (±0.5, 0) über die angegebenen Punkte
  function arm(side, pts) {
    var segs = [], x = side * 0.5, y = 0;
    pts.forEach(function (p) { segs.push({ x1: x, y1: y, x2: p[0], y2: p[1], r: R_ARM }); x = p[0]; y = p[1]; });
    return segs;
  }
  function both(pts) { // symmetrisch: pts gelten für rechts, links gespiegelt
    return arm(1, pts).concat(arm(-1, pts.map(function (p) { return [-p[0], p[1]]; })));
  }

  // Koordinaten in Schulterbreiten ab Schultermitte (x: + = rechts auf dem Bildschirm, y: + = unten)
  var SHAPES = [
    { name: 'Flugzeug', icon: '✈️', arms: both([[2.2, 0]]) },
    { name: 'Hände hoch', icon: '🙌', arms: both([[1.1, -1.6]]) },
    { name: 'Muskeln', icon: '💪', arms: both([[1.35, 0.05], [1.35, -0.9]]) },
    { name: 'Linker Arm hoch', icon: '☝️', arms: arm(-1, [[-0.9, -1.7]]).concat(arm(1, [[0.9, 1.3]])) },
    { name: 'Rechter Arm hoch', icon: '☝️', arms: arm(1, [[0.9, -1.7]]).concat(arm(-1, [[-0.9, 1.3]])) },
    { name: 'Superheld', icon: '🦸', arms: both([[1.75, -1.2]]) },
    { name: 'Pinguin', icon: '🐧', arms: both([[0.95, 1.3]]) },
    { name: 'Hände auf den Kopf', icon: '🤯', arms: both([[1.25, -0.55], [0.4, -1.05]]) },
    { name: 'Disco', icon: '🕺', arms: arm(-1, [[-0.9, 1.3]]).concat(arm(1, [[1.6, -1.5]])) },
    { name: 'Disco andersrum', icon: '💃', arms: arm(1, [[0.9, 1.3]]).concat(arm(-1, [[-1.6, -1.5]])) },
    { name: 'Ducken!', icon: '🦆', duck: true, arms: both([[0.95, 1.3]]) }
  ];

  var walls, gap, baseline;

  function shapesOf(s) {
    // Kopf und Rumpf gehören immer dazu
    return [
      { cx: 0, cy: -0.95, r: 0.6 },
      { x1: 0, y1: -0.1, x2: 0, y2: 1.3, r: 0.85 }
    ].concat(s.arms);
  }

  function spawn(api) {
    var W = api.W, H = api.H, rand = api.rand;
    var pool = SHAPES.filter(function (s) { return !s.duck || api.elapsed > 6; });
    var shape = pool[Math.floor(Math.random() * pool.length)];
    var step = !shape.duck && api.elapsed > 4 && Math.random() < 0.35;
    var holes = api.players.map(function (pl, i) {
      var an = api.anchor(pl);
      var sw = an ? an.sw : H * 0.12;
      var x = an ? an.x : (api.nPlayers === 2 ? (i ? 0.75 : 0.25) : 0.5) * W;
      var y = baseline[pl.i] != null ? baseline[pl.i] : (an ? an.y : H * 0.4);
      var dir = 0;
      if (step) {
        // zur Seite, wo mehr Platz ist (zu zweit: innerhalb der eigenen Hälfte)
        var lo = api.nPlayers === 2 && i === 1 ? W / 2 : 0, hi = api.nPlayers === 2 && i === 0 ? W / 2 : W;
        dir = (x - lo) > (hi - x) ? -1 : 1;
        x += dir * sw * 1.8;
      }
      if (shape.duck) y += sw * 1.1;
      var ext = sw * 2.6;
      var lo2 = api.nPlayers === 2 && i === 1 ? W / 2 + ext * 0.6 : ext * 0.6;
      var hi2 = api.nPlayers === 2 && i === 0 ? W / 2 - ext * 0.6 : W - ext * 0.6;
      x = Math.max(lo2, Math.min(hi2, x));
      return { pl: pl, x: x, y: y, sw: sw, dir: dir, result: null };
    });
    var wall = { shape: shape, holes: holes, t: 0, dur: Math.max(2.4, 4.2 - api.progress * 1.8), done: false, crash: false };
    renderWall(wall, api);
    walls.push(wall);
  }

  // Shape-Teil in Bildschirmkoordinaten zeichnen (für Loch und Umriss)
  function tracePart(g, p, hole, grow) {
    var s = hole.sw, r = (p.r + (grow || 0)) * s;
    g.beginPath();
    if (p.cx != null) {
      g.arc(hole.x + p.cx * s, hole.y + p.cy * s, r, 0, Math.PI * 2);
      g.fill();
    } else {
      g.lineWidth = r * 2;
      g.lineCap = 'round';
      g.moveTo(hole.x + p.x1 * s, hole.y + p.y1 * s);
      g.lineTo(hole.x + p.x2 * s, hole.y + p.y2 * s);
      g.stroke();
    }
  }

  // Mauer einmal pro Wand in ein eigenes Canvas malen: Ziegel, dann Löcher ausstanzen
  function renderWall(wall, api) {
    var W = api.W, H = api.H;
    var c = document.createElement('canvas');
    c.width = Math.round(W / 2); c.height = Math.round(H / 2);  // halbe Auflösung reicht
    var g = c.getContext('2d');
    g.scale(0.5, 0.5);
    g.fillStyle = '#9c4a2f';
    g.fillRect(0, 0, W, H);
    var bh = H / 14, bw = bh * 2.2;
    g.strokeStyle = 'rgba(60,25,15,0.9)';
    g.lineWidth = bh * 0.12;
    for (var row = 0; row * bh < H; row++) {
      var off = row % 2 ? bw / 2 : 0;
      for (var x = -off; x < W; x += bw) {
        g.fillStyle = 'hsl(' + (12 + ((row * 7 + Math.round(x)) % 9)) + ',' + (45 + (row % 3) * 5) + '%,' + (36 + ((row + Math.round(x / bw)) % 4) * 3) + '%)';
        g.fillRect(x, row * bh, bw, bh);
        g.strokeRect(x, row * bh, bw, bh);
      }
    }
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000'; g.strokeStyle = '#000';
    wall.holes.forEach(function (h) { shapesOf(wall.shape).forEach(function (p) { tracePart(g, p, h); }); });
    wall.canvas = c;
  }

  function inside(px, py, hole, shape) {
    var s = hole.sw;
    return shapesOf(shape).some(function (p) {
      var r = (p.r + TOL) * s;
      if (p.cx != null) return Math.hypot(px - (hole.x + p.cx * s), py - (hole.y + p.cy * s)) < r;
      return segDist(px, py, hole.x + p.x1 * s, hole.y + p.y1 * s, hole.x + p.x2 * s, hole.y + p.y2 * s) < r;
    });
  }
  function segDist(cx, cy, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
    return Math.hypot(ax + t * dx - cx, ay + t * dy - cy);
  }

  // Welche Körperpunkte liegen im Loch? → [{x, y, ok}]
  function check(hole, shape) {
    var pts = hole.pl.pts;
    if (!pts) return [];
    var idx = shape.duck ? [0, 11, 12] : CHECK;
    return idx.filter(function (i) { return pts[i].v > 0.5; }).map(function (i) {
      return { x: pts[i].x, y: pts[i].y, ok: inside(pts[i].x, pts[i].y, hole, shape) };
    });
  }

  function arrive(wall, api) {
    wall.done = true;
    wall.holes.forEach(function (h) {
      var res = check(h, wall.shape);
      var good = res.filter(function (r) { return r.ok; }).length;
      var frac = res.length ? good / res.length : 0;
      var lbl = { x: h.x, y: Math.max(api.H * 0.22, h.y - h.sw * 1.8) };  // nicht hinter der Uhr
      if (res.length >= 3 && frac >= 0.9) {
        h.result = 'perfect';
        api.score(h.pl, 50, lbl.x, lbl.y, { combo: true, text: 'Perfekt! +50' });
        api.Sound.gold();
      } else if (res.length >= 3 && frac >= 0.8) {
        h.result = 'ok';
        api.score(h.pl, 25, lbl.x, lbl.y, { text: 'Knapp! +25' });
        api.Sound.save();
      } else {
        h.result = 'crash';
        wall.crash = true;
        api.text(lbl.x, lbl.y, 'BUMM!', '#ff5d5d', 0.07);
        api.Sound.bomb();
        api.shake(0.4);
        h.pl.combo = 0;
        for (var k = 0; k < 4; k++) api.burst(h.x + api.rand(-1, 1) * h.sw * 1.5, h.y + api.rand(-1, 1.5) * h.sw, h.sw * 0.5, '#9c4a2f', 8, 1.2);
      }
    });
  }

  CamGames.register({
    id: 'wall',
    icon: '🧱',
    title: 'Mauer-Lauf',
    howto: 'Eine Mauer mit Loch kommt auf euch zu! Nehmt die Haltung des Lochs ein, geht zur Seite oder duckt euch, damit ihr durchpasst.',
    duration: 60,
    needsBody: true,
    start: function () { walls = []; gap = 0.3; baseline = [null, null]; },
    update: function (dt, api) {
      // Schulterhöhe im Stehen merken (nur nach oben schnell, nach unten langsam → Ducken zählt nicht mit)
      api.players.forEach(function (pl) {
        var an = api.anchor(pl);
        if (!an) return;
        var b = baseline[pl.i];
        if (b == null) baseline[pl.i] = an.y;
        else if (an.y < b) baseline[pl.i] = b + (an.y - b) * 0.2;
        else if (an.y < b + an.sw * 0.4) baseline[pl.i] = b + (an.y - b) * 0.02;
      });
      var active = walls.filter(function (w) { return !w.done; }).length;
      if (!active) {
        gap -= dt;
        if (gap <= 0) { spawn(api); gap = 0.7; }
      }
      for (var i = walls.length - 1; i >= 0; i--) {
        var w = walls[i];
        w.t += dt;
        if (!w.done && w.t >= w.dur) arrive(w, api);
        if (w.t > w.dur + 0.5) walls.splice(i, 1);
      }
    },
    draw: function (ctx, api) {
      var W = api.W, H = api.H;
      walls.forEach(function (w) {
        var k = w.t / w.dur;
        // Ziel-Umriss an der echten Stelle: hier müsst ihr am Ende stehen
        if (!w.done) {
          w.holes.forEach(function (h) {
            // Umriss = Form etwas größer in Spielerfarbe, Inneres wieder ausgestanzt
            ctx.save();
            ctx.globalAlpha = 0.45 + 0.45 * Math.min(1, k * 1.5);
            ctx.fillStyle = ctx.strokeStyle = h.pl.color;
            shapesOf(w.shape).forEach(function (p) { tracePart(ctx, p, h, 0.08); });
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'destination-out';
            shapesOf(w.shape).forEach(function (p) { tracePart(ctx, p, h, 0); });
            ctx.restore();
            if (h.dir) api.emoji(ctx, h.dir > 0 ? '👉' : '👈', h.x, h.y - h.sw * 2.1, H * 0.07, 0, 0.9);
          });
        }
        // Mauer kommt aus der Tiefe: wächst vom Fluchtpunkt bis bildschirmfüllend (danach noch weiter, dann weg)
        var s = 0.15 + 0.85 * Math.pow(Math.min(k, 1.2), 2);
        var vx = W / 2, vy = H * 0.45;
        var alpha = w.done ? Math.max(0, 1 - (w.t - w.dur) * 2.5) * 0.85 : 0.4 + 0.45 * k;
        if (w.done && w.crash) alpha *= 0.6;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(vx, vy);
        ctx.scale(s, s);
        ctx.translate(-vx, -vy);
        ctx.drawImage(w.canvas, 0, 0, W, H);
        ctx.restore();
      });
    },
    drawOver: function (ctx, api) {
      var W = api.W, H = api.H;
      var w = walls.filter(function (x) { return !x.done; })[0] || walls[walls.length - 1];
      if (!w) return;
      var k = w.t / w.dur;
      // Hilfe: grüne Punkte passen schon, rote noch nicht
      if (!w.done && k > 0.35) {
        w.holes.forEach(function (h) {
          check(h, w.shape).forEach(function (p) {
            ctx.fillStyle = p.ok ? '#9ef01a' : '#ff4d4d';
            ctx.beginPath(); ctx.arc(p.x, p.y, H * 0.012, 0, Math.PI * 2); ctx.fill();
          });
        });
      }
      // Ansage unten mit Zeitbalken
      var bw = W * 0.46, top = H * 0.8, bx = (W - bw) / 2;
      ctx.fillStyle = 'rgba(10,6,30,0.65)';
      ctx.fillRect(bx - H * 0.02, top, bw + H * 0.04, H * 0.17);
      api.emoji(ctx, w.shape.icon, bx + H * 0.05, top + H * 0.065, H * 0.08);
      ctx.fillStyle = '#ffd166';
      ctx.font = '900 ' + Math.round(H * 0.06) + 'px Nunito, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var step = w.holes.some(function (h) { return h.dir; });
      ctx.fillText(w.shape.name + (step ? ' + zur Seite!' : ''), W / 2 + H * 0.05, top + H * 0.065, bw * 0.78);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(bx, top + H * 0.13, bw, H * 0.012);
      ctx.fillStyle = k > 0.75 ? '#ff5d73' : '#ffd166';
      ctx.fillRect(bx, top + H * 0.13, bw * Math.max(0, 1 - Math.min(1, k)), H * 0.012);
    },
    end: function () { walls = []; }
  });
})();
