/* Kamera-Party – TV. Zeigt das Kamerabild vom Handy gespiegelt als Hintergrund,
 * bekommt die Körperpunkte der Spieler und lässt darüber die Spiele laufen.
 * Die Spiele selbst stehen in js/games/*.js und melden sich bei CamGames an.
 *
 * Testmodi:  ?demo  → ohne Handy, die Maus ist die Hand (Klick = Klatschen)
 *            ?local → Handy-Seite in einem zweiten Tab (ohne Videobild) */
(function () {
  var RESULT_MS = 20000;     // Ergebnis zeigen, dann zurück ins Menü
  var POSE_TIMEOUT_MS = 600; // ältere Körperpunkte gelten als "niemand da"
  var DWELL_S = 1.2;         // so lange eine Hand auf eine Karte halten = auswählen
  var COUNTDOWN_MS = 4000;
  var PLAYER = [
    { name: 'Blau', color: '#4cc9f0', glow: 'rgba(76,201,240,0.55)', emoji: '💙' },
    { name: 'Pink', color: '#ff5d8f', glow: 'rgba(255,93,143,0.55)', emoji: '🩷' }
  ];

  var demo = /[?&]demo\b/.test(location.search);
  var GAMES = CamGames.list.filter(function (g) { return !(demo && g.needsBody); });

  var stage = document.getElementById('stage');
  var feed = document.getElementById('feed');
  var canvas = document.getElementById('fx');
  var ctx = canvas.getContext('2d');
  var panel = document.getElementById('panel');
  var hud = document.getElementById('hud');

  var W = 0, H = 0, DPR = 1;
  var code = null;
  var net = null;
  var phase = 'connecting'; // connecting | waiting | menu | countdown | playing | result | error
  var phaseAt = performance.now();
  var cam = null;           // { cid, facing, hasVideo }
  var conns = {};           // alle verbundenen Handys: cid → 'cam' | 'remote' | null (noch unbekannt)
  var paused = false, pausedAt = 0;
  var pose = { at: 0, seq: 0, fw: 16, fh: 9, list: [] };
  var players = [newPlayer(0), newPlayer(1)];
  var nPlayers = 1;
  var game = GAMES[0];
  var particles = [];
  var floaters = [];
  var shakeT = 0, flashT = 0, flashColor = '255,40,40';
  var roundStart = 0;
  var lastSecond = -1;
  var newBest = false;
  var mouse = { x: -1, y: -1, at: 0 };
  var lastStateSent = '';
  var cards = [];           // Auswahl-Karten auf dem Bildschirm (Menü / Ergebnis)
  var keySel = 0;           // per Fernbedienung markierte Karte

  function newPlayer(i) {
    return {
      i: i, score: 0, combo: 0, lastPop: 0, cx: i ? 0.75 : 0.25, seen: 0,
      hands: [hand(), hand()], pts: null, sw: 0, apart: false, color: PLAYER[i].color, glow: PLAYER[i].glow
    };
  }
  function hand() { return { x: 0, y: 0, px: 0, py: 0, tx: 0, ty: 0, on: false, fresh: false, speed: 0, trail: [] }; }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function bestOf(id) { return +(localStorage.getItem('camgame-best-' + id) || 0); }
  function gameById(id) {
    for (var i = 0; i < GAMES.length; i++) if (GAMES[i].id === id) return GAMES[i];
    return null;
  }

  /* ================================================================ Raum / Verbindung */
  function joinUrl() {
    var base = location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, '');
    return base + 'cam.html?room=' + code + (Net.isLocal() ? '&local' : '');
  }

  function openRoom() {
    setPhase('connecting');
    if (!Net.isLocal()) {
      if (typeof Peer === 'undefined') return fail('Die Verbindungs-Bibliothek konnte nicht geladen werden.');
      if (!window.RTCPeerConnection && !window.webkitRTCPeerConnection) return fail('Dieser Browser kann kein WebRTC. Bitte Chrome, Edge, Firefox oder Safari nehmen (oder Laptop per HDMI).');
    }
    setTimeout(function () { if (phase === 'connecting') fail('Der Vermittlungsdienst antwortet nicht. Internet am TV prüfen und neu laden.'); }, 15000);
    code = Net.makeCode();
    net = Net.host(code, {
      onOpen: function () { if (phase === 'connecting') setPhase('waiting'); },
      onError: function (err) {
        var type = err && err.type;
        if (type === 'unavailable-id') { net.close(); openRoom(); }
        else if (phase === 'connecting') fail('Verbindungsfehler (' + esc(type || 'unbekannt') + ').');
        else toast('Verbindungsproblem (' + (type || 'unbekannt') + ')');
      },
      onConnect: function (cid) {
        // Rolle kommt gleich mit "hello": Kamera oder Fernbedienung
        conns[cid] = null;
      },
      onData: function (cid, msg) {
        if (!msg || !(cid in conns)) return;
        if (msg.t === 'hello') {
          var role = msg.role === 'remote' ? 'remote' : 'cam';
          var known = conns[cid];
          conns[cid] = role;
          if (role === 'cam') {
            // immer nur ein Kamera-Handy: das neueste gewinnt
            if (!cam || cam.cid !== cid) cam = { cid: cid, facing: msg.facing, hasVideo: false };
            else cam.facing = msg.facing;
            if (phase === 'waiting') setPhase('menu');
          } else if (!known) {
            toast('🎮 Fernbedienung verbunden');
          }
          if (!known) Sound.join();
          sendState(true);
          return;
        }
        if (msg.t === 'pose') { if (cam && cid === cam.cid) onPose(msg); return; }
        if (msg.t !== 'cmd') return;
        // Befehle von Kamera-Handy und Fernbedienungen
        if (msg.c === 'start') startGame(gameById(msg.game) || game);
        else if (msg.c === 'again') startGame(game);
        else if (msg.c === 'menu') toMenu();
        else if (msg.c === 'pause') setPause(!paused);
        else if (msg.c === 'sound') { toast(Sound.toggle() ? '🔊 Ton an' : '🔇 Ton aus'); sendState(true); }
      },
      onClose: function (cid) {
        var role = conns[cid];
        delete conns[cid];
        if (role === 'remote') { toast('🎮 Fernbedienung getrennt'); return; }
        if (!cam || cid !== cam.cid) return;
        cam = null;
        feed.srcObject = null;
        pose.list = [];
        if (phase === 'menu') setPhase('waiting');
        toast('📷 Kamera-Handy getrennt');
      },
      onStream: function (cid, stream) {
        if (!cam || cid !== cam.cid) return;
        cam.hasVideo = true;
        feed.srcObject = stream;
        var p = feed.play();
        if (p && p.catch) p.catch(function () { toast('▶ OK/Enter drücken, um das Kamerabild zu starten'); });
      },
      onStreamEnd: function (cid, stream) {
        // beim Kamerawechsel kommt das neue Bild evtl. vor dem Ende des alten
        if (cam && cid === cam.cid && feed.srcObject === stream) { cam.hasVideo = false; feed.srcObject = null; }
      }
    });
  }

  function fail(text) {
    if (net) { try { net.close(); } catch (e) {} net = null; }
    phase = 'error';
    panel.innerHTML = '<div class="card"><div class="big-emoji">😵</div><h2>Das hat nicht geklappt</h2><p>' + text + '</p>' +
      '<button class="btn" onclick="location.reload()">Neu laden</button></div>';
  }

  function sendState(force) {
    if (!net) return;
    var ids = Object.keys(conns).filter(function (c) { return conns[c]; });
    if (!ids.length) return;
    var msg = {
      t: 'state', phase: phase, paused: paused, sound: Sound.isOn(), camera: !!cam,
      game: { id: game.id, icon: game.icon, title: game.title },
      games: GAMES.map(function (g) { return { id: g.id, icon: g.icon, title: g.title }; }),
      time: phase === 'playing' ? Math.max(0, Math.ceil(game.duration - ((paused ? pausedAt : performance.now()) - roundStart) / 1000)) : 0,
      scores: (phase === 'playing' || phase === 'result') ? players.slice(0, nPlayers).map(function (p) { return p.score; }) : []
    };
    var key = JSON.stringify(msg);
    if (!force && key === lastStateSent) return;
    lastStateSent = key;
    ids.forEach(function (c) { net.send(c, msg); });
  }

  /* ================================================================ Körperpunkte */
  function onPose(msg) {
    // ungeordneter Kanal: ältere Pakete verwerfen
    if (msg.s <= pose.seq && msg.s > pose.seq - 1000) return;
    pose.seq = msg.s;
    pose.at = performance.now();
    if (msg.w && msg.h) { pose.fw = msg.w; pose.fh = msg.h; }
    pose.list = msg.p || [];
    applyPoses();
  }

  // Kamera-Koordinaten (0..1, ungespiegelt) → Bildschirm (gespiegelt, wie das Video mit object-fit: cover)
  function toScreen(x, y) {
    var s = Math.max(W / pose.fw, H / pose.fh);
    var ox = (W - pose.fw * s) / 2, oy = (H - pose.fh * s) / 2;
    return [ox + (1 - x) * pose.fw * s, oy + y * pose.fh * s];
  }

  function decode(a) {
    var pts = new Array(33);
    for (var i = 0; i < 33; i++) {
      var p = toScreen(a[i * 3] / 1000, a[i * 3 + 1] / 1000);
      pts[i] = { x: p[0], y: p[1], v: a[i * 3 + 2] / 9 };
    }
    return pts;
  }

  // Handfläche ≈ Mittel aus Handgelenk, Zeigefinger- und Kleinfinger-Ansatz
  function palm(pts, wrist, pinky, index) {
    var list = [pts[wrist], pts[pinky], pts[index]].filter(function (p) { return p.v >= 0.45; });
    if (!list.length || pts[wrist].v < 0.35) return null;
    var x = 0, y = 0;
    list.forEach(function (p) { x += p.x; y += p.y; });
    return { x: x / list.length, y: y / list.length };
  }

  function centerX(pts) {
    return ((pts[11].x + pts[12].x) / 2) / W;
  }

  function applyPoses() {
    var decoded = pose.list.map(decode).filter(function (pts) {
      return pts[11].v > 0.3 || pts[12].v > 0.3 || pts[0].v > 0.3;
    });
    var slots = [null, null];
    if (phase === 'playing' && nPlayers === 1) {
      // Einzelspieler: die Person, die dem bisherigen Spieler am nächsten ist
      var bestD = 9;
      decoded.forEach(function (pts) {
        var d = Math.abs(centerX(pts) - players[0].cx);
        if (d < bestD) { bestD = d; slots[0] = pts; }
      });
    } else if (decoded.length >= 2) {
      decoded.sort(function (a, b) { return centerX(a) - centerX(b); });
      slots[0] = decoded[0]; slots[1] = decoded[1];
    } else if (decoded.length === 1) {
      var cx = centerX(decoded[0]);
      if (phase === 'playing') {
        slots[Math.abs(cx - players[0].cx) <= Math.abs(cx - players[1].cx) ? 0 : 1] = decoded[0];
      } else {
        slots[0] = decoded[0];
      }
    }
    var now = performance.now();
    players.forEach(function (pl, i) {
      var pts = slots[i];
      pl.pts = pts;
      if (!pts) { pl.hands.forEach(function (h) { h.fresh = false; }); return; }
      pl.seen = now;
      pl.cx = centerX(pts);
      // Schulterbreite = Maßstab für die Körpergröße (geglättet)
      if (pts[11].v > 0.4 && pts[12].v > 0.4) {
        var sw = Math.max(H * 0.05, Math.hypot(pts[11].x - pts[12].x, pts[11].y - pts[12].y));
        pl.sw = pl.sw ? pl.sw + (sw - pl.sw) * 0.3 : sw;
      }
      setHand(pl.hands[0], palm(pts, 15, 17, 19));
      setHand(pl.hands[1], palm(pts, 16, 18, 20));
    });
  }

  function setHand(h, p) {
    if (!p) { h.fresh = false; return; }
    if (!h.on) { h.x = h.px = p.x; h.y = h.py = p.y; h.trail = []; }
    h.tx = p.x; h.ty = p.y;
    h.on = true;
    h.fresh = true;
  }

  function updateHands(now, dt) {
    var poseAlive = now - pose.at < POSE_TIMEOUT_MS;
    players.forEach(function (pl) {
      pl.hands.forEach(function (h) {
        h.px = h.x; h.py = h.y;
        if (!poseAlive || !h.fresh || now - pl.seen > POSE_TIMEOUT_MS) { h.on = false; h.speed = 0; h.trail = []; return; }
        // weich nachziehen: Punkte kommen ~25×/s, gezeichnet wird ~60×/s
        h.x += (h.tx - h.x) * 0.55;
        h.y += (h.ty - h.y) * 0.55;
      });
      if (!poseAlive || now - pl.seen > POSE_TIMEOUT_MS) pl.pts = null;
    });
    if (demo) {
      var h = players[0].hands[0];
      h.px = h.x; h.py = h.y;
      h.on = now - mouse.at < 3000 && mouse.x >= 0;
      if (h.on) { h.x = mouse.x; h.y = mouse.y; players[0].seen = now; players[0].sw = H * 0.12; }
    }
    players.forEach(function (pl) {
      pl.hands.forEach(function (h) {
        if (!h.on) return;
        var v = Math.hypot(h.x - h.px, h.y - h.py) / Math.max(dt, 0.001);
        h.speed += (v - h.speed) * 0.5;
        h.trail.push({ x: h.x, y: h.y, t: now });
        while (h.trail.length && now - h.trail[0].t > 160) h.trail.shift();
      });
      detectClap(pl, now);
    });
  }

  // Klatschen: Hände waren auseinander und kommen schnell zusammen
  function detectClap(pl, now) {
    var a = pl.hands[0], b = pl.hands[1];
    if (!a.on || !b.on || !pl.sw) return;
    var d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > pl.sw * 1.3) pl.apart = true;
    else if (pl.apart && d < pl.sw * 0.55) {
      pl.apart = false;
      onClap(pl, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }

  function onClap(pl, x, y) {
    if (phase === 'playing' && pl.i < nPlayers && game.onClap) game.onClap(pl, x, y, api);
  }

  function visiblePlayers(now) {
    return players.filter(function (pl) { return now - pl.seen < POSE_TIMEOUT_MS; }).length;
  }

  /* ================================================================ Schnittstelle für die Spiele */
  var api = {
    W: 0, H: 0, now: 0, elapsed: 0, progress: 0, players: [], demo: demo, handR: 0,
    rand: rand,
    Sound: Sound,
    segDist: segDist,
    // Punkte vergeben (mit Anzeige). opt.combo: schnelle Treffer geben Bonus, opt.silent: ohne Anzeige
    score: function (pl, pts, x, y, opt) {
      opt = opt || {};
      var now = performance.now();
      if (opt.combo && pts > 0) {
        pl.combo = now - pl.lastPop < 1000 ? pl.combo + 1 : 1;
        pl.lastPop = now;
        pts += Math.min(pl.combo - 1, 5) * 2;
      } else if (pts < 0) pl.combo = 0;
      pl.score = Math.max(0, pl.score + pts);
      if (!opt.silent) {
        floaters.push({
          x: x, y: y, life: 1, size: opt.size || 0.05,
          color: pts < 0 ? '#ff5d5d' : (nPlayers > 1 ? pl.color : '#fff'),
          text: opt.text || ((pts > 0 ? '+' : '') + pts + (opt.combo && pl.combo >= 3 && pts > 0 ? '  ×' + pl.combo : ''))
        });
      }
      return pts;
    },
    text: function (x, y, text, color, size) {
      floaters.push({ x: x, y: y, life: 1, text: text, color: color || '#fff', size: size || 0.05 });
    },
    burst: burst,
    shake: function (v) { shakeT = Math.max(shakeT, v); },
    flash: function (v, rgb) { flashT = Math.max(flashT, v); flashColor = rgb || '255,40,40'; },
    // Kopf als Kreis (oder null)
    head: function (pl) {
      if (demo && pl.i === 0) return mouse.x >= 0 ? { x: mouse.x, y: mouse.y, r: H * 0.05 } : null;
      var p = pl.pts;
      if (!p || p[0].v < 0.4) return null;
      return { x: p[0].x, y: p[0].y - (pl.sw || H * 0.1) * 0.15, r: (pl.sw || H * 0.1) * 0.6 };
    },
    // Rumpf als Rechteck (oder null)
    torso: function (pl) {
      var p = pl.pts;
      if (!p || p[11].v < 0.4 || p[12].v < 0.4) return null;
      var sw = pl.sw || H * 0.1;
      var hipsOk = p[23].v > 0.4 && p[24].v > 0.4;
      var x1 = Math.min(p[11].x, p[12].x), x2 = Math.max(p[11].x, p[12].x);
      var y1 = Math.min(p[11].y, p[12].y);
      var y2 = hipsOk ? Math.max(p[23].y, p[24].y) : y1 + sw * 1.6;
      return { x1: x1, x2: x2, y1: y1, y2: Math.min(y2, H) };
    },
    // Trifft ein Kreis (x, y, r) Kopf oder Rumpf?
    hitsBody: function (pl, x, y, r) {
      var hd = api.head(pl);
      if (hd && Math.hypot(hd.x - x, hd.y - y) < hd.r + r) return true;
      var t = api.torso(pl);
      if (!t) return false;
      var cx = Math.max(t.x1, Math.min(x, t.x2)), cy = Math.max(t.y1, Math.min(y, t.y2));
      return Math.hypot(cx - x, cy - y) < r;
    },
    // Trifft eine Hand des Spielers den Kreis? → Hand oder null
    handHit: function (pl, x, y, r) {
      for (var k = 0; k < 2; k++) {
        var h = pl.hands[k];
        if (h.on && segDist(x, y, h.px, h.py, h.x, h.y) < r + api.handR) return h;
      }
      return null;
    },
    // Schultermitte + Schulterbreite (Maßstab) oder null
    anchor: function (pl) {
      var p = pl.pts;
      if (!p || p[11].v < 0.4 || p[12].v < 0.4) return null;
      return { x: (p[11].x + p[12].x) / 2, y: (p[11].y + p[12].y) / 2, sw: pl.sw || H * 0.1 };
    },
    emoji: drawEmoji,
    emojiCanvas: emojiCanvas,
    end: function () { if (phase === 'playing') endRound(); }
  };

  function segDist(cx, cy, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
    var x = ax + t * dx - cx, y = ay + t * dy - cy;
    return Math.sqrt(x * x + y * y);
  }

  // Emojis einmal in ein kleines Canvas malen und danach nur noch kopieren (schneller auf TVs)
  var emojiCache = {};
  function emojiCanvas(ch, size) {
    var s = Math.max(8, Math.round(size / 8) * 8);
    var key = ch + '|' + s;
    var c = emojiCache[key];
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = Math.ceil(s * 1.3);
      var g = c.getContext('2d');
      g.font = s + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(ch, c.width / 2, c.height / 2 + s * 0.06);
      emojiCache[key] = c;
    }
    return c;
  }
  function drawEmoji(g, ch, x, y, size, rot, alpha, flip) {
    var c = emojiCanvas(ch, size);
    var d = c.width * (size / Math.max(8, Math.round(size / 8) * 8));
    g.save();
    g.translate(x, y);
    if (rot) g.rotate(rot);
    if (flip) g.scale(-1, 1);
    if (alpha != null) g.globalAlpha = alpha;
    g.drawImage(c, -d / 2, -d / 2, d, d);
    g.restore();
  }

  /* ================================================================ Ablauf */
  function setPhase(p) {
    phase = p;
    phaseAt = performance.now();
    cards = [];
    renderPanel();
    sendState(true);
  }

  // Pause: Spiel und Uhr anhalten; beim Weitermachen die Pausenzeit überspringen
  function setPause(on) {
    if (on === paused) return;
    if (on && phase !== 'playing' && phase !== 'countdown') return;
    var now = performance.now();
    if (on) { paused = true; pausedAt = now; }
    else { var d = now - pausedAt; roundStart += d; phaseAt += d; paused = false; last = now; }
    renderPanel();
    sendState(true);
  }

  function toMenu() {
    if (phase === 'connecting' || phase === 'error') return;
    paused = false;
    if (phase === 'playing' && game.end) game.end(api);
    setPhase(cam || demo ? 'menu' : 'waiting');
  }

  function startGame(g) {
    if (!g || (phase !== 'menu' && phase !== 'result')) return;
    if (!cam && !demo) { toast('📷 Erst ein Kamera-Handy verbinden'); return; }
    game = g;
    paused = false;
    var now = performance.now();
    nPlayers = Math.max(1, Math.min(2, visiblePlayers(now)));
    players.forEach(function (pl) { pl.score = 0; pl.combo = 0; pl.lastPop = 0; });
    particles = []; floaters = [];
    newBest = false;
    lastSecond = -1;
    syncApi(now);
    game.start(api);
    setPhase('countdown');
  }

  function startRound() {
    roundStart = performance.now();
    lastSecond = -1;
    setPhase('playing');
  }

  function endRound() {
    var top = Math.max.apply(null, players.slice(0, nPlayers).map(function (p) { return p.score; }));
    if (top > bestOf(game.id)) { newBest = true; localStorage.setItem('camgame-best-' + game.id, String(top)); }
    if (game.end) game.end(api);
    Sound.fanfare();
    setPhase('result');
  }

  function syncApi(now) {
    api.W = W; api.H = H; api.now = now;
    api.handR = H * 0.035;
    api.players = players.slice(0, nPlayers);
    api.nPlayers = nPlayers;
    api.elapsed = phase === 'playing' ? (now - roundStart) / 1000 : 0;
    api.progress = Math.min(1, api.elapsed / game.duration);
  }

  /* ================================================================ Effekte */
  function burst(x, y, r, color, n, power) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = rand(0.3, 1) * H * 0.5 * (power || 1);
      particles.push({ x: x + Math.cos(a) * r * 0.6, y: y + Math.sin(a) * r * 0.6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, size: rand(3, 8) * H / 720, color: color });
    }
  }

  function updateFx(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt * 1.6;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.94; p.vy = p.vy * 0.94 + H * 0.6 * dt;
    }
    for (var j = floaters.length - 1; j >= 0; j--) {
      var f = floaters[j];
      f.life -= dt * 0.9;
      f.y -= H * 0.12 * dt;
      if (f.life <= 0) floaters.splice(j, 1);
    }
    shakeT = Math.max(0, shakeT - dt);
    flashT = Math.max(0, flashT - dt * 1.5);
  }

  /* ================================================================ Auswahl-Karten (per Hand) */
  function layoutCards() {
    cards = [];
    if (phase === 'menu') {
      // Karten links und rechts am Rand: Die Spieler stehen in der Mitte und greifen zur Seite
      var half = Math.ceil(GAMES.length / 2);
      var cw = W * 0.19, gy = H * 0.025;
      var ch = Math.min(H * 0.2, (H * 0.7 - (half - 1) * gy) / half);  // unten bleibt Platz für den Hinweisbalken
      GAMES.forEach(function (g, i) {
        var right = i >= half, r = right ? i - half : i;
        cards.push({ x: right ? W * 0.975 - cw : W * 0.025, y: H * 0.04 + r * (ch + gy), w: cw, h: ch, icon: g.icon, title: g.title, sub: bestOf(g.id) ? '🏆 ' + bestOf(g.id) : '', dwell: 0, act: (function (gg) { return function () { startGame(gg); }; })(g) });
      });
    } else if (phase === 'result') {
      var w = W * 0.2, h = H * 0.16;
      cards.push({ x: W * 0.05, y: H * 0.06, w: w, h: h, icon: '🔁', title: 'Nochmal', sub: '', dwell: 0, act: function () { startGame(game); } });
      cards.push({ x: W * 0.95 - w, y: H * 0.06, w: w, h: h, icon: '🏠', title: 'Andere Spiele', sub: '', dwell: 0, act: toMenu });
    }
    keySel = Math.min(keySel, Math.max(0, cards.length - 1));
  }

  function updateCards(dt, now) {
    if (!cards.length) layoutCards();
    var armed = phase === 'menu' ? now - phaseAt > 800 : now - phaseAt > 2500;
    var picked = null;
    cards.forEach(function (c) {
      var inside = false;
      if (armed) {
        players.forEach(function (pl) {
          pl.hands.forEach(function (h) {
            if (h.on && h.x > c.x && h.x < c.x + c.w && h.y > c.y && h.y < c.y + c.h) inside = true;
          });
        });
      }
      if (inside) {
        if (c.dwell === 0) Sound.tick();
        c.dwell += dt;
      } else c.dwell = Math.max(0, c.dwell - dt * 2);
      if (c.dwell >= DWELL_S && !picked) picked = c;
    });
    if (picked) { Sound.join(); picked.act(); }
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function drawCards() {
    cards.forEach(function (c, i) {
      var p = Math.min(1, c.dwell / DWELL_S);
      var sel = i === keySel && keyUsed;
      ctx.save();
      roundRect(ctx, c.x, c.y, c.w, c.h, H * 0.025);
      ctx.fillStyle = 'rgba(20,12,50,0.72)';
      ctx.fill();
      if (p > 0) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = 'rgba(255,209,102,0.35)';
        ctx.fillRect(c.x, c.y + c.h * (1 - p), c.w, c.h * p);
        ctx.restore();
      }
      ctx.lineWidth = H * (p > 0 || sel ? 0.007 : 0.004);
      ctx.strokeStyle = p > 0 || sel ? '#ffd166' : 'rgba(255,255,255,0.35)';
      roundRect(ctx, c.x, c.y, c.w, c.h, H * 0.025);
      ctx.stroke();
      var s = c.h * 0.36;
      drawEmoji(ctx, c.icon, c.x + c.w / 2, c.y + c.h * 0.34, s);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + Math.round(c.h * 0.15) + 'px Nunito, system-ui, sans-serif';
      ctx.fillText(c.title, c.x + c.w / 2, c.y + c.h * 0.7, c.w * 0.92);
      if (c.sub) {
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '700 ' + Math.round(c.h * 0.1) + 'px Nunito, system-ui, sans-serif';
        ctx.fillText(c.sub, c.x + c.w / 2, c.y + c.h * 0.87);
      }
      ctx.restore();
    });
  }

  /* ================================================================ Zeichnen */
  var BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

  function draw(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (shakeT > 0) ctx.translate(rand(-1, 1) * shakeT * 30, rand(-1, 1) * shakeT * 30);

    var playing = phase === 'playing' || phase === 'countdown';
    if (playing && game.draw) game.draw(ctx, api);
    if (phase === 'menu' || phase === 'result') drawCards();

    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;

    if (phase === 'menu' || playing || phase === 'result') {
      players.forEach(function (pl, i) {
        if (phase === 'playing' && i >= nPlayers) return;
        if (pl.pts && (!playing || !cam || !cam.hasVideo)) drawSkeleton(pl);
        if (playing && game.trails) drawTrails(pl);
        drawHands(pl);
      });
    }
    if (playing && game.drawOver) game.drawOver(ctx, api);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    floaters.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life * 1.5);
      ctx.font = '900 ' + Math.round(H * f.size) + 'px Nunito, system-ui, sans-serif';
      ctx.lineWidth = H * 0.008;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;

    if (phase === 'countdown') {
      var t = now - phaseAt - (COUNTDOWN_MS - 3000);
      if (t >= 0) {
        var n = 3 - Math.floor(t / 1000);
        var frac = (t % 1000) / 1000;
        ctx.globalAlpha = 1 - frac * 0.6;
        ctx.font = '900 ' + Math.round(H * (0.3 + frac * 0.1)) + 'px Nunito, system-ui, sans-serif';
        ctx.lineWidth = H * 0.015;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.strokeText(n > 0 ? n : 'LOS!', W / 2, H * 0.45);
        ctx.fillStyle = '#ffd166';
        ctx.fillText(n > 0 ? n : 'LOS!', W / 2, H * 0.45);
        ctx.globalAlpha = 1;
      }
    }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (flashT > 0) {
      ctx.fillStyle = 'rgba(' + flashColor + ',' + (flashT * 0.5) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawSkeleton(pl) {
    var pts = pl.pts;
    ctx.strokeStyle = pl.glow;
    ctx.lineWidth = H * 0.012;
    ctx.lineCap = 'round';
    BONES.forEach(function (b) {
      var a = pts[b[0]], z = pts[b[1]];
      if (a.v < 0.4 || z.v < 0.4) return;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.stroke();
    });
    if (pts[0].v > 0.4) {
      ctx.fillStyle = pl.glow;
      ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, H * 0.045, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawTrails(pl) {
    pl.hands.forEach(function (h) {
      if (!h.on || h.trail.length < 2 || h.speed < H * 0.8) return;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineCap = 'round';
      for (var i = 1; i < h.trail.length; i++) {
        ctx.lineWidth = H * 0.02 * (i / h.trail.length);
        ctx.beginPath();
        ctx.moveTo(h.trail[i - 1].x, h.trail[i - 1].y);
        ctx.lineTo(h.trail[i].x, h.trail[i].y);
        ctx.stroke();
      }
    });
  }

  function drawHands(pl) {
    var R = H * 0.035;
    pl.hands.forEach(function (h) {
      if (!h.on) return;
      ctx.fillStyle = pl.glow;
      ctx.beginPath(); ctx.arc(h.x, h.y, R * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pl.color;
      ctx.beginPath(); ctx.arc(h.x, h.y, R * 0.75, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = R * 0.18;
      ctx.beginPath(); ctx.arc(h.x, h.y, R, 0, Math.PI * 2); ctx.stroke();
    });
  }

  /* ================================================================ HTML-Oberfläche */
  var hudKey = '';
  function updateHud(force) {
    var now = performance.now();
    var html = '';
    if (phase === 'playing' || phase === 'countdown') {
      var left = phase === 'playing' ? Math.max(0, Math.ceil(game.duration - (now - roundStart) / 1000)) : game.duration;
      html = '<div class="score p0">' + (nPlayers > 1 ? PLAYER[0].emoji + ' ' : game.icon + ' ') + players[0].score + '</div>' +
        '<div class="timer' + (left <= 10 ? ' hurry' : '') + '">' + left + '</div>' +
        (nPlayers > 1 ? '<div class="score p1">' + PLAYER[1].emoji + ' ' + players[1].score + '</div>' : '<div class="score ghost">🏆 ' + bestOf(game.id) + '</div>');
    }
    if (!force && html === hudKey) return;
    hudKey = html;
    hud.innerHTML = html;
  }

  function renderPanel() {
    stage.classList.toggle('dim', phase === 'waiting' || phase === 'connecting');
    var h = '';
    if (phase === 'connecting') {
      h = '<div class="card"><div class="big-emoji spin">📡</div><h2>Raum wird geöffnet …</h2></div>';
    } else if (phase === 'waiting') {
      var qr = qrcode(0, 'M');
      qr.addData(joinUrl());
      qr.make();
      h = '<div class="card wide">' +
        '<h1 class="logo">Kamera-Party</h1>' +
        '<div class="join">' +
        '<div class="qr">' + qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true }) + '</div>' +
        '<div class="join-text">' +
        '<p>📱 <b>Ein Handy</b> scannt den Code und wird zur Kamera.</p>' +
        '<p class="code-label">Raum-Code</p><div class="room-code">' + esc(code) + '</div>' +
        '<p class="muted small">' + esc(joinUrl()) + '</p>' +
        '</div></div>' +
        '<p class="muted">Handy quer unter oder neben den Fernseher stellen, Rückkamera zu euch. 2–3 m Abstand.<br>' +
        'Weitere Handys können danach als 🎮 Fernbedienung dazukommen.</p>' +
        '</div>';
    } else if (phase === 'menu') {
      h = '<div class="banner menu"><p id="menuHint"></p>' + (demo ? '' : remoteQr()) + '</div>';
    } else if (phase === 'countdown') {
      h = '<div class="banner howto">' +
        '<h1>' + game.icon + ' <span class="logo">' + esc(game.title) + '</span></h1>' +
        '<p>' + game.howto + '</p></div>';
    } else if (phase === 'result') {
      var ps = players.slice(0, nPlayers);
      var title, sub = '';
      if (nPlayers === 1) {
        title = ps[0].score + ' Punkte';
        sub = newBest ? '🏆 Neuer Rekord!' : 'Rekord: ' + bestOf(game.id);
      } else if (ps[0].score === ps[1].score) {
        title = 'Unentschieden!';
      } else {
        var w = ps[0].score > ps[1].score ? 0 : 1;
        title = PLAYER[w].emoji + ' ' + PLAYER[w].name + ' gewinnt!';
        if (newBest) sub = '🏆 Neuer Rekord: ' + bestOf(game.id);
      }
      h = '<div class="card result">' +
        '<div class="muted">' + game.icon + ' ' + esc(game.title) + '</div>' +
        '<h1>' + esc(title) + '</h1>' +
        (nPlayers > 1 ? '<div class="duel">' + ps.map(function (p, i) {
          return '<div class="duel-p" style="--c:' + PLAYER[i].color + '"><b>' + p.score + '</b><span>' + PLAYER[i].name + '</span></div>';
        }).join('') + '</div>' : '') +
        (sub ? '<p class="gold">' + esc(sub) + '</p>' : '') +
        '<p class="muted">✋ Hand auf „Nochmal“ oder „Andere Spiele“ halten</p>' +
        '</div>';
    }
    if (paused) {
      h = '<div class="card"><div class="big-emoji">⏸</div><h1>Pause</h1>' +
        '<p class="muted">Weiter mit ▶ auf der Fernbedienung oder Taste P</p></div>';
    }
    panel.innerHTML = h;
    hintKey = '';
    updateHud(true);
  }

  // kleiner QR-Code fürs Menü: weitere Handys als Fernbedienung
  function remoteQr() {
    var url = joinUrl().replace('cam.html', 'remote.html');
    var qr = qrcode(0, 'L');
    qr.addData(url);
    qr.make();
    return '<div class="mini-qr"><div class="qr-s">' + qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true }) + '</div>' +
      '<div>🎮 <b>Fernbedienung</b><br><span class="muted">Code ' + esc(code) + '</span></div></div>';
  }

  var hintKey = '';
  function updateMenuHint(now) {
    var el = document.getElementById('menuHint');
    if (!el) return;
    var n = visiblePlayers(now);
    var txt = demo ? '🖱️ Demo: Die Maus ist deine Hand, Klick = Klatschen. Maus auf ein Spiel halten oder anklicken.' :
      !cam ? '' :
      now - pose.at > 2000 ? '🧠 Warte auf die Körpererkennung vom Handy …' :
      n === 0 ? '🚶 Stellt euch vor die Kamera, bis eure Hände leuchten' :
      '✋ <b>Hand auf ein Spiel halten</b> zum Starten · ' + (n === 1 ? '1 Spieler' : '2 Spieler – Blau gegen Pink');
    if (txt === hintKey) return;
    hintKey = txt;
    el.innerHTML = txt;
  }

  function toast(text) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  /* ================================================================ Hauptschleife */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    updateHands(now, dt);
    if (paused) { draw(now); return; }
    syncApi(now);

    if (phase === 'menu' || phase === 'result') updateCards(dt, now);
    if (phase === 'menu') updateMenuHint(now);
    if (phase === 'countdown') {
      var sec = Math.floor((now - phaseAt - (COUNTDOWN_MS - 3000)) / 1000);
      if (sec >= 0 && sec !== lastSecond) { lastSecond = sec; Sound.beep(sec >= 3); }
      if (now - phaseAt >= COUNTDOWN_MS) startRound();
    }
    if (phase === 'playing') {
      var left = Math.ceil(game.duration - api.elapsed);
      if (left !== lastSecond) {
        lastSecond = left;
        if (left <= 5 && left > 0) Sound.tick();
        sendState();
      }
      if (api.elapsed >= game.duration) endRound();
      else game.update(dt, api);
    }
    if (phase === 'result' && now - phaseAt > RESULT_MS) toMenu();
    updateFx(dt);
    if (phase === 'playing') updateHud();
    draw(now);
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    cards = [];
  }
  window.addEventListener('resize', resize);

  /* ================================================================ Tastatur / Fernbedienung */
  var keyUsed = false;
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if ((phase === 'menu' || phase === 'result') && cards.length && /^Arrow/.test(k)) {
      keyUsed = true;
      // Menü: linke Spalte 0..half-1, rechte Spalte half..; Ergebnis: zwei Karten nebeneinander
      var half = phase === 'menu' ? Math.ceil(cards.length / 2) : 1;
      var right = keySel >= half, row = right ? keySel - half : keySel;
      if (k === 'ArrowDown') row++;
      if (k === 'ArrowUp') row--;
      if (k === 'ArrowRight') right = true;
      if (k === 'ArrowLeft') right = false;
      var n = right ? cards.length - half : half;
      row = Math.max(0, Math.min(n - 1, row));
      keySel = (right ? half : 0) + row;
      e.preventDefault();
    } else if (k === 'Enter' || k === ' ') {
      if (feed.srcObject && feed.paused) feed.play().catch(function () {});
      if ((phase === 'menu' || phase === 'result') && cards[keySel]) cards[keySel].act();
    } else if (k === 'f' || k === 'F') {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else if (k === 'm' || k === 'M') {
      toast(Sound.toggle() ? '🔊 Ton an' : '🔇 Ton aus');
    } else if (k === 'p' || k === 'P' || k === 'MediaPlayPause') {
      setPause(!paused);
    } else if (k === 'Escape' || k === 'Backspace') {
      toMenu();
    }
  });

  if (demo) {
    window.addEventListener('pointermove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now(); });
    window.addEventListener('pointerdown', function (e) {
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now();
      if (phase === 'menu' || phase === 'result') {
        cards.forEach(function (c) { if (e.clientX > c.x && e.clientX < c.x + c.w && e.clientY > c.y && e.clientY < c.y + c.h) c.act(); });
      } else onClap(players[0], e.clientX, e.clientY);
    });
  }

  resize();
  requestAnimationFrame(frame);
  if (demo) {
    code = 'DEMO';
    setPhase('menu');
  } else {
    openRoom();
  }
})();
