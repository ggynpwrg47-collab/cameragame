/* Kamera-Spiel – TV. Zeigt das Kamerabild vom Handy gespiegelt als Hintergrund,
 * bekommt die Körperpunkte der Spieler und lässt darüber das Spiel laufen.
 *
 * Spiel 1: Seifenblasen-Jagd – Blasen steigen auf, mit den Händen zerplatzen.
 *
 * Testmodi:  ?demo  → ohne Handy, die Maus ist die Hand
 *            ?local → Handy-Seite in einem zweiten Tab (ohne Videobild) */
(function () {
  var ROUND_S = 60;
  var HANDS_UP_MS = 900;     // so lange beide Hände hoch = Start
  var RESULT_MS = 15000;     // Ergebnis zeigen, dann zurück
  var POSE_TIMEOUT_MS = 600; // ältere Körperpunkte gelten als "niemand da"
  var PLAYER = [
    { name: 'Blau', color: '#4cc9f0', glow: 'rgba(76,201,240,0.55)', emoji: '💙' },
    { name: 'Pink', color: '#ff5d8f', glow: 'rgba(255,93,143,0.55)', emoji: '🩷' }
  ];

  var demo = /[?&]demo\b/.test(location.search);

  var stage = document.getElementById('stage');
  var feed = document.getElementById('feed');
  var canvas = document.getElementById('fx');
  var ctx = canvas.getContext('2d');
  var panel = document.getElementById('panel');
  var hud = document.getElementById('hud');

  var W = 0, H = 0, DPR = 1;
  var code = null;
  var net = null;
  var phase = 'connecting'; // connecting | waiting | ready | countdown | playing | result | error
  var phaseAt = performance.now();
  var cam = null;           // { cid, facing, hasVideo }
  var pose = { at: 0, seq: 0, fw: 16, fh: 9, list: [] };
  var players = [newPlayer(0), newPlayer(1)];
  var nPlayers = 1;
  var bubbles = [];
  var particles = [];
  var floaters = [];
  var shake = 0, flash = 0;
  var spawnAcc = 0;
  var roundStart = 0;
  var lastSecond = -1;
  var best = +(localStorage.getItem('camgame-best-bubbles') || 0);
  var newBest = false;
  var mouse = { x: -1, y: -1, at: 0 };
  var lastStateSent = '';

  function newPlayer(i) {
    return {
      i: i, score: 0, combo: 0, lastPop: 0, cx: i ? 0.75 : 0.25, seen: 0, upSince: 0,
      hands: [hand(), hand()], pts: null
    };
  }
  function hand() { return { x: 0, y: 0, px: 0, py: 0, tx: 0, ty: 0, on: false, fresh: false }; }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rand(a, b) { return a + Math.random() * (b - a); }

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
        // immer nur ein Kamera-Handy: das neueste gewinnt
        cam = { cid: cid, facing: 'environment', hasVideo: false };
        Sound.join();
        if (phase === 'waiting') setPhase('ready');
        sendState(true);
      },
      onData: function (cid, msg) {
        if (!cam || cid !== cam.cid || !msg) return;
        if (msg.t === 'pose') onPose(msg);
        else if (msg.t === 'hello') cam.facing = msg.facing;
        else if (msg.t === 'cmd' && msg.c === 'start') tryStart();
      },
      onClose: function (cid) {
        if (!cam || cid !== cam.cid) return;
        cam = null;
        feed.srcObject = null;
        pose.list = [];
        if (phase === 'ready') setPhase('waiting');
        toast('📷 Kamera-Handy getrennt');
      },
      onStream: function (cid, stream) {
        if (!cam || cid !== cam.cid) return;
        cam.hasVideo = true;
        feed.srcObject = stream;
        var p = feed.play();
        if (p && p.catch) p.catch(function () { toast('▶ OK/Enter drücken, um das Kamerabild zu starten'); });
        renderPanel();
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
    if (!net || !cam) return;
    var msg = {
      t: 'state', phase: phase,
      time: phase === 'playing' ? Math.max(0, Math.ceil(ROUND_S - (performance.now() - roundStart) / 1000)) : 0,
      scores: (phase === 'playing' || phase === 'result') ? players.slice(0, nPlayers).map(function (p) { return p.score; }) : []
    };
    var key = JSON.stringify(msg);
    if (!force && key === lastStateSent) return;
    lastStateSent = key;
    net.send(cam.cid, msg);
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
    var a = pts[11], b = pts[12];
    return ((a.x + b.x) / 2) / W;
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
      setHand(pl.hands[0], palm(pts, 15, 17, 19));
      setHand(pl.hands[1], palm(pts, 16, 18, 20));
      // Beide Hände über dem Kopf?
      var up = pts[15].v > 0.5 && pts[16].v > 0.5 && pts[0].v > 0.3 &&
        pts[15].y < pts[0].y && pts[16].y < pts[0].y;
      if (up) { if (!pl.upSince) pl.upSince = now; }
      else pl.upSince = 0;
    });
  }

  function setHand(h, p) {
    if (!p) { h.fresh = false; return; }
    if (!h.on) { h.x = h.px = p.x; h.y = h.py = p.y; }
    h.tx = p.x; h.ty = p.y;
    h.on = true;
    h.fresh = true;
  }

  function updateHands(now) {
    var poseAlive = now - pose.at < POSE_TIMEOUT_MS;
    players.forEach(function (pl) {
      pl.hands.forEach(function (h) {
        h.px = h.x; h.py = h.y;
        if (!poseAlive || !h.fresh || now - pl.seen > POSE_TIMEOUT_MS) { h.on = false; return; }
        // weich nachziehen: Punkte kommen ~25×/s, gezeichnet wird ~60×/s
        h.x += (h.tx - h.x) * 0.55;
        h.y += (h.ty - h.y) * 0.55;
      });
      if (!poseAlive || now - pl.seen > POSE_TIMEOUT_MS) { pl.pts = null; pl.upSince = 0; }
    });
    if (demo) {
      var h = players[0].hands[0];
      h.px = h.x; h.py = h.y;
      h.on = now - mouse.at < 3000 && mouse.x >= 0;
      if (h.on) { h.x = mouse.x; h.y = mouse.y; players[0].seen = now; }
    }
  }

  function visiblePlayers(now) {
    return players.filter(function (pl) { return now - pl.seen < POSE_TIMEOUT_MS; }).length;
  }

  /* ================================================================ Ablauf */
  function setPhase(p) {
    phase = p;
    phaseAt = performance.now();
    renderPanel();
    sendState(true);
  }

  function tryStart() {
    if (phase !== 'ready' && !(phase === 'result' && performance.now() - phaseAt > 2500)) return;
    var now = performance.now();
    nPlayers = Math.max(1, Math.min(2, visiblePlayers(now)));
    players.forEach(function (pl) { pl.score = 0; pl.combo = 0; pl.upSince = 0; });
    bubbles = []; particles = []; floaters = [];
    newBest = false;
    lastSecond = -1;
    setPhase('countdown');
  }

  function startRound() {
    roundStart = performance.now();
    lastSecond = -1;
    spawnAcc = 0.5;
    setPhase('playing');
  }

  function endRound() {
    var top = Math.max.apply(null, players.slice(0, nPlayers).map(function (p) { return p.score; }));
    if (top > best) { best = top; newBest = true; localStorage.setItem('camgame-best-bubbles', String(best)); }
    bubbles.forEach(function (b) { burst(b.x, b.y, b.r, colorOf(b), 6); });
    bubbles = [];
    Sound.fanfare();
    setPhase('result');
  }

  /* ================================================================ Blasen */
  function spawnBubble(progress) {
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

  function segDist(cx, cy, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
    var x = ax + t * dx - cx, y = ay + t * dy - cy;
    return Math.sqrt(x * x + y * y);
  }

  function updateGame(dt, now) {
    var elapsed = (now - roundStart) / 1000;
    var progress = Math.min(1, elapsed / ROUND_S);
    var left = Math.ceil(ROUND_S - elapsed);
    if (left !== lastSecond) {
      lastSecond = left;
      if (left <= 5 && left > 0) Sound.tick();
      sendState();
    }
    if (elapsed >= ROUND_S) return endRound();

    // mehr Blasen mit der Zeit; zu zweit etwas mehr
    var rate = (1.3 + progress * 2.2) * (nPlayers === 2 ? 1.5 : 1);
    spawnAcc += dt * rate;
    while (spawnAcc >= 1) { spawnAcc -= 1; spawnBubble(progress); }

    var handR = H * 0.035;
    for (var i = bubbles.length - 1; i >= 0; i--) {
      var b = bubbles[i];
      b.t += dt;
      b.y -= b.vy * dt;
      b.x = b.bx + Math.sin(b.t * b.wob * 2 + b.ph) * b.amp;
      if (b.y < -b.r) { bubbles.splice(i, 1); continue; }
      if (b.y > H - b.r * 0.2) continue; // erst treffbar, wenn sichtbar
      var hit = null;
      for (var p = 0; p < nPlayers && !hit; p++) {
        var pl = players[p];
        for (var k = 0; k < 2; k++) {
          var h = pl.hands[k];
          if (!h.on) continue;
          if (segDist(b.x, b.y, h.px, h.py, h.x, h.y) < b.r + handR) { hit = pl; break; }
        }
      }
      if (hit) { pop(b, hit, now); bubbles.splice(i, 1); }
    }
  }

  function pop(b, pl, now) {
    var pts;
    if (b.type === 'bomb') {
      pts = -30;
      pl.combo = 0;
      shake = 0.45; flash = 0.5;
      Sound.bomb();
      burst(b.x, b.y, b.r, '#ff6b35', 26);
    } else {
      pl.combo = now - pl.lastPop < 900 ? pl.combo + 1 : 1;
      pl.lastPop = now;
      pts = b.type === 'gold' ? 50 : b.type === 'small' ? 20 : 10;
      pts += Math.min(pl.combo - 1, 5) * 2;   // Combo-Bonus
      if (b.type === 'gold') Sound.gold(); else Sound.pop(1 - b.r / (H * 0.09));
      burst(b.x, b.y, b.r, colorOf(b), b.type === 'gold' ? 22 : 12);
    }
    pl.score = Math.max(0, pl.score + pts);
    floaters.push({
      x: b.x, y: b.y, life: 1, color: pts < 0 ? '#ff5d5d' : (nPlayers > 1 ? PLAYER[pl.i].color : '#fff'),
      text: (pts > 0 ? '+' : '') + pts + (pl.combo >= 3 && pts > 0 ? '  ×' + pl.combo : '')
    });
    updateHud(true);
  }

  function burst(x, y, r, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = rand(0.3, 1) * H * 0.5;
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
    shake = Math.max(0, shake - dt);
    flash = Math.max(0, flash - dt * 1.5);
  }

  /* ================================================================ Zeichnen */
  function draw(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (shake > 0) ctx.translate(rand(-1, 1) * shake * 30, rand(-1, 1) * shake * 30);

    bubbles.forEach(drawBubble);

    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;

    var showBodies = phase === 'ready' || phase === 'countdown' || phase === 'playing' || phase === 'result';
    if (showBodies) {
      players.forEach(function (pl, i) {
        if (phase === 'playing' && i >= nPlayers) return;
        if (pl.pts && (phase !== 'playing' || !cam || !cam.hasVideo)) drawSkeleton(pl);
        drawHands(pl, now);
        if ((phase === 'ready' || phase === 'result') && pl.upSince && pl.pts) drawHandsUp(pl, now);
      });
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    floaters.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life * 1.5);
      ctx.font = '900 ' + Math.round(H * 0.05) + 'px Nunito, system-ui, sans-serif';
      ctx.lineWidth = H * 0.008;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;

    if (phase === 'countdown') {
      var n = 3 - Math.floor((now - phaseAt) / 1000);
      var frac = ((now - phaseAt) % 1000) / 1000;
      ctx.globalAlpha = 1 - frac * 0.6;
      ctx.font = '900 ' + Math.round(H * (0.3 + frac * 0.1)) + 'px Nunito, system-ui, sans-serif';
      ctx.lineWidth = H * 0.015;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.strokeText(n > 0 ? n : 'LOS!', W / 2, H / 2);
      ctx.fillStyle = '#ffd166';
      ctx.fillText(n > 0 ? n : 'LOS!', W / 2, H / 2);
      ctx.globalAlpha = 1;
    }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (flash > 0) {
      ctx.fillStyle = 'rgba(255,40,40,' + (flash * 0.5) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawBubble(b) {
    var x = b.x, y = b.y, r = b.r;
    if (b.type === 'bomb') {
      var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      g.addColorStop(0, '#666'); g.addColorStop(1, '#111');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ff4040'; ctx.lineWidth = r * 0.12;
      ctx.stroke();
      // Zündschnur mit Funken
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
    // Glanzpunkt
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.11, -0.7, 0, Math.PI * 2); ctx.fill();
    if (gold) {
      ctx.font = '900 ' + Math.round(r * 0.75) + 'px Nunito, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#a66a00';
      ctx.fillText('★', x, y + r * 0.05);
    }
  }

  var BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

  function drawSkeleton(pl) {
    var pts = pl.pts;
    ctx.strokeStyle = PLAYER[pl.i].glow;
    ctx.lineWidth = H * 0.012;
    ctx.lineCap = 'round';
    BONES.forEach(function (b) {
      var a = pts[b[0]], z = pts[b[1]];
      if (a.v < 0.4 || z.v < 0.4) return;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.stroke();
    });
    if (pts[0].v > 0.4) {
      ctx.fillStyle = PLAYER[pl.i].glow;
      ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, H * 0.045, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawHands(pl, now) {
    var c = PLAYER[pl.i];
    var R = H * 0.035;
    pl.hands.forEach(function (h) {
      if (!h.on) return;
      ctx.fillStyle = c.glow;
      ctx.beginPath(); ctx.arc(h.x, h.y, R * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(h.x, h.y, R * 0.75, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = R * 0.18;
      ctx.beginPath(); ctx.arc(h.x, h.y, R, 0, Math.PI * 2); ctx.stroke();
    });
  }

  function drawHandsUp(pl, now) {
    var head = pl.pts[0];
    var p = Math.min(1, (now - pl.upSince) / HANDS_UP_MS);
    var R = H * 0.09;
    ctx.lineWidth = H * 0.014;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(head.x, head.y, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(head.x, head.y, R, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
  }

  /* ================================================================ HTML-Oberfläche */
  var hudKey = '';
  function updateHud(force) {
    var now = performance.now();
    var html = '';
    if (phase === 'playing' || phase === 'countdown') {
      var left = phase === 'playing' ? Math.max(0, Math.ceil(ROUND_S - (now - roundStart) / 1000)) : ROUND_S;
      html = '<div class="score p0">' + (nPlayers > 1 ? PLAYER[0].emoji + ' ' : '🫧 ') + players[0].score + '</div>' +
        '<div class="timer' + (left <= 10 ? ' hurry' : '') + '">' + left + '</div>' +
        (nPlayers > 1 ? '<div class="score p1">' + PLAYER[1].emoji + ' ' + players[1].score + '</div>' : '<div class="score ghost">🏆 ' + best + '</div>');
    }
    if (!force && html === hudKey) return;
    hudKey = html;
    hud.innerHTML = html;
  }

  function renderPanel() {
    stage.classList.toggle('dim', phase === 'waiting' || phase === 'connecting' || phase === 'result');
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
        '<p class="muted">Handy quer unter oder neben den Fernseher stellen, Rückkamera zu euch. 2–3 m Abstand.</p>' +
        '</div>';
    } else if (phase === 'ready') {
      h = '<div class="banner">' +
        '<h1>🫧 <span class="logo">Seifenblasen-Jagd</span></h1>' +
        '<p id="readyHint"></p>' +
        '</div>';
    } else if (phase === 'result') {
      var ps = players.slice(0, nPlayers);
      var title, sub = '';
      if (nPlayers === 1) {
        title = ps[0].score + ' Punkte';
        sub = newBest ? '🏆 Neuer Rekord!' : 'Rekord: ' + best;
      } else if (ps[0].score === ps[1].score) {
        title = 'Unentschieden!';
      } else {
        var w = ps[0].score > ps[1].score ? 0 : 1;
        title = PLAYER[w].emoji + ' ' + PLAYER[w].name + ' gewinnt!';
        if (newBest) sub = '🏆 Neuer Rekord: ' + best;
      }
      h = '<div class="card">' +
        '<div class="big-emoji">🏁</div><h1>' + esc(title) + '</h1>' +
        (nPlayers > 1 ? '<div class="duel">' + ps.map(function (p, i) {
          return '<div class="duel-p" style="--c:' + PLAYER[i].color + '"><b>' + p.score + '</b><span>' + PLAYER[i].name + '</span></div>';
        }).join('') + '</div>' : '') +
        (sub ? '<p class="gold">' + esc(sub) + '</p>' : '') +
        '<p class="muted">✋ Beide Hände hoch für die nächste Runde</p>' +
        '</div>';
    }
    panel.innerHTML = h;
    hintKey = '';
    updateHud(true);
  }

  var hintKey = '';
  function updateReadyHint(now) {
    var el = document.getElementById('readyHint');
    if (!el) return;
    var n = visiblePlayers(now);
    var txt = demo ? '🖱️ Demo: Die Maus ist deine Hand. Klicken oder Enter zum Starten.' :
      !cam ? '' :
      now - pose.at > 2000 ? '🧠 Warte auf die Körpererkennung vom Handy …' :
      n === 0 ? '🚶 Stellt euch vor die Kamera, bis eure Hände leuchten' :
      '✋ <b>Beide Hände hoch</b> zum Starten · ' + (n === 1 ? '1 Spieler' : '2 Spieler – Blau gegen Pink');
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
    updateHands(now);

    if (phase === 'ready' || (phase === 'result' && now - phaseAt > 2500)) {
      for (var i = 0; i < 2; i++) {
        if (players[i].upSince && now - players[i].upSince > HANDS_UP_MS) { tryStart(); break; }
      }
    }
    if (phase === 'ready') updateReadyHint(now);
    if (phase === 'countdown') {
      var sec = Math.floor((now - phaseAt) / 1000);
      if (sec !== lastSecond) { lastSecond = sec; Sound.beep(sec >= 3); }
      if (now - phaseAt >= 3600) startRound();
    }
    if (phase === 'playing') updateGame(dt, now);
    if (phase === 'result' && now - phaseAt > RESULT_MS) setPhase(cam || demo ? 'ready' : 'waiting');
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
  }
  window.addEventListener('resize', resize);

  /* ================================================================ Tastatur / Fernbedienung */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      if (feed.srcObject && feed.paused) feed.play().catch(function () {});
      tryStart();
    } else if (e.key === 'f' || e.key === 'F') {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      toast(Sound.toggle() ? '🔊 Ton an' : '🔇 Ton aus');
    } else if (e.key === 'Escape' && (phase === 'playing' || phase === 'countdown' || phase === 'result')) {
      bubbles = [];
      setPhase(cam || demo ? 'ready' : 'waiting');
    }
  });

  if (demo) {
    window.addEventListener('pointermove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.at = performance.now(); });
    window.addEventListener('pointerdown', function () { if (phase === 'ready' || phase === 'result') tryStart(); });
  }

  resize();
  requestAnimationFrame(frame);
  if (demo) {
    code = 'DEMO';
    setPhase('ready');
  } else {
    openRoom();
  }
})();
