/* Kamera-Handy: filmt die Spieler, erkennt per KI (MediaPipe) die Körperpunkte
 * und schickt beides an den Fernseher – das Bild als Video, die Punkte als Daten. */
(function () {
  var app = document.getElementById('app');
  var params = new URLSearchParams(location.search);

  var code = (params.get('room') || localStorage.getItem('camgame-room') || '').toUpperCase();
  var link = null;
  var connected = false;
  var facing = localStorage.getItem('camgame-facing') || 'environment'; // Rückkamera = bessere Qualität
  var stream = null;
  var video = null;          // <video> mit dem Kamerabild
  var landmarker = null;
  var aiState = 'idle';      // idle | loading | ready | error
  var aiError = '';
  var seq = 0;
  var lastVideoTime = -1;
  var running = false;
  var tvState = null;        // letzter Zustand vom TV (Phase, Zeit, Punkte)
  var wakeLock = null;
  var fps = 0, fpsCount = 0, fpsAt = performance.now();
  var lastPoses = [];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------ 1. Raum-Code */
  function renderJoin(err) {
    stopCamera();
    app.innerHTML =
      '<div class="center">' +
      '<div class="big-emoji">📷</div>' +
      '<h1 class="logo">Kamera-Handy</h1>' +
      '<p class="muted">Dieses Handy wird die Kamera fürs Spiel. Gib den Code vom Fernseher ein.</p>' +
      '<input id="code" class="code-input" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="' + esc(code) + '">' +
      '<div class="err" id="err">' + esc(err || '') + '</div>' +
      '<button class="btn" id="go">Verbinden</button>' +
      '</div>';
    $('go').onclick = function () {
      code = $('code').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) { $('err').textContent = 'Der Code hat 4 Buchstaben.'; return; }
      localStorage.setItem('camgame-room', code);
      start();
    };
    $('code').onkeydown = function (e) { if (e.key === 'Enter') $('go').onclick(); };
  }

  /* ------------------------------------------------------------ 2. Verbinden + Kamera */
  function start() {
    // Kamera und KI schon starten, während die Verbindung aufgebaut wird
    loadAI();
    renderMain();
    startCamera().then(connect);
  }

  function connect() {
    if (link) link.close();
    connected = false;
    setStatus('📡 Verbinde mit dem Fernseher …');
    var opened = false;
    var timer = setTimeout(function () {
      if (!opened) { if (link) link.close(); link = null; renderJoin('Keine Verbindung zum Fernseher. Läuft das Spiel dort und stimmt der Code?'); }
    }, 15000);
    link = Net.join(code, {
      onStage: function (st) { if (st === 'server') setStatus('📡 Suche den Fernseher …'); },
      onOpen: function () {
        opened = true;
        clearTimeout(timer);
        connected = true;
        send({ t: 'hello', role: 'cam', facing: facing });
        if (stream) link.sendStream(stream);
        setStatus('');
        renderInfo();
      },
      onData: function (msg) {
        if (msg && msg.t === 'state') { tvState = msg; renderInfo(); }
      },
      onClose: function (reason) {
        clearTimeout(timer);
        link = null;
        connected = false;
        if (reason === 'not-found') return renderJoin('Raum ' + code + ' nicht gefunden. Läuft das Spiel auf dem TV? Code richtig?');
        if (!opened) return renderJoin('Keine Verbindung zum Fernseher (' + reason + ').');
        setStatus('🔌 Verbindung getrennt. <button class="btn small" id="re">Neu verbinden</button>');
        $('re').onclick = connect;
      }
    });
  }

  function send(msg) { if (link && connected) link.send(msg); }

  function startCamera() {
    stopCamera();
    if (!window.isSecureContext) {
      setStatus('⚠️ Die Kamera geht nur über eine https-Adresse.');
      return Promise.resolve();
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('⚠️ Dieser Browser erlaubt keinen Kamera-Zugriff. Bitte Chrome oder Safari nehmen.');
      return Promise.resolve();
    }
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
    }).then(function (s) {
      stream = s;
      video.srcObject = s;
      video.classList.toggle('mirror', facing === 'user');
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      if (link && connected) link.sendStream(s);
      requestWakeLock();
      if (!running) { running = true; requestAnimationFrame(loop); }
    }).catch(function (e) {
      var name = e && e.name;
      setStatus(name === 'NotAllowedError'
        ? '⚠️ Kamera-Zugriff wurde verweigert. In den Browser-Einstellungen für diese Seite die Kamera erlauben und neu laden.'
        : '⚠️ Kamera konnte nicht gestartet werden (' + esc(name || e) + ').');
    });
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
  }

  function requestWakeLock() {
    // Bildschirm soll nicht ausgehen, solange das Handy filmt
    if (!navigator.wakeLock || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l;
      l.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && stream) requestWakeLock();
  });

  /* ------------------------------------------------------------ 3. KI laden */
  function loadAI() {
    if (aiState !== 'idle' && aiState !== 'error') return;
    aiState = 'loading';
    var base = location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, '') + 'vendor/mediapipe/';
    import(base + 'vision_bundle.js').then(function (mp) {
      return mp.FilesetResolver.forVisionTasks(base + 'wasm').then(function (files) {
        function create(delegate) {
          return mp.PoseLandmarker.createFromOptions(files, {
            baseOptions: { modelAssetPath: base + 'pose_landmarker_lite.task', delegate: delegate },
            runningMode: 'VIDEO',
            numPoses: 2,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          });
        }
        // Grafikchip ist viel schneller; falls er nicht mag: Prozessor
        return create('GPU').catch(function () { return create('CPU'); });
      });
    }).then(function (lm) {
      landmarker = lm;
      aiState = 'ready';
      renderInfo();
    }).catch(function (e) {
      aiState = 'error';
      aiError = String(e && e.message || e);
      renderInfo();
    });
  }

  /* ------------------------------------------------------------ 4. Erkennen + senden */
  function loop() {
    if (!stream) { running = false; return; }
    requestAnimationFrame(loop);
    if (!landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    var res;
    try {
      res = landmarker.detectForVideo(video, performance.now());
    } catch (e) { return; }
    var poses = (res && res.landmarks) || [];
    lastPoses = poses;
    var w = video.videoWidth, h = video.videoHeight;
    // kompakt: pro Person 33 Punkte × (x, y, Sichtbarkeit) als ganze Zahlen
    var packed = poses.map(function (lms) {
      var a = new Array(lms.length * 3);
      for (var i = 0; i < lms.length; i++) {
        var l = lms[i];
        a[i * 3] = Math.round(l.x * 1000);
        a[i * 3 + 1] = Math.round(l.y * 1000);
        a[i * 3 + 2] = Math.round((l.visibility == null ? 1 : l.visibility) * 9);
      }
      return a;
    });
    send({ t: 'pose', s: ++seq, w: w, h: h, f: facing, p: packed });
    drawPreview(poses);
    fpsCount++;
    var now = performance.now();
    if (now - fpsAt > 1000) {
      fps = Math.round(fpsCount * 1000 / (now - fpsAt));
      fpsCount = 0; fpsAt = now;
      updateDetect();
    }
  }

  var BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  var COLORS = ['#4cc9f0', '#ff5d8f'];

  function drawPreview(poses) {
    var c = $('skel');
    if (!c) return;
    var W = c.clientWidth, H = c.clientHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    // Video füllt die Box mit object-fit: contain → gleiche Umrechnung
    var vw = video.videoWidth, vh = video.videoHeight;
    var s = Math.min(W / vw, H / vh);
    var ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    var mirror = facing === 'user';
    function pt(l) { return [ox + (mirror ? 1 - l.x : l.x) * vw * s, oy + l.y * vh * s]; }
    poses.forEach(function (lms, i) {
      ctx.strokeStyle = COLORS[i % 2];
      ctx.lineWidth = 3;
      BONES.forEach(function (b) {
        var a = lms[b[0]], z = lms[b[1]];
        if ((a.visibility || 0) < 0.4 || (z.visibility || 0) < 0.4) return;
        var p = pt(a), q = pt(z);
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
      });
      ctx.fillStyle = '#fff';
      [15, 16].forEach(function (k) {
        if ((lms[k].visibility || 0) < 0.4) return;
        var p = pt(lms[k]);
        ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, Math.PI * 2); ctx.fill();
      });
    });
  }

  /* ------------------------------------------------------------ Oberfläche */
  function renderMain() {
    app.innerHTML =
      '<div class="cam-wrap">' +
      '<div class="preview"><video id="vid" playsinline muted autoplay></video><canvas id="skel"></canvas>' +
      '<div class="detect" id="detect"></div></div>' +
      '<div class="status" id="status"></div>' +
      '<div id="info"></div>' +
      '<div class="games" id="games"></div>' +
      '<div class="row">' +
      '<button class="btn ghost" id="toMenu">🏠 Menü</button>' +
      '<button class="btn ghost" id="flip">🔄 Kamera wechseln</button>' +
      '</div>' +
      '<p class="tip">📐 Handy <b>quer</b> hinstellen (z. B. unter den Fernseher), 2–3 m Abstand. ' +
      'Alle Spieler sollten von Kopf bis Hüfte im Bild sein. Bildschirm an lassen.</p>' +
      '<button class="btn ghost small" id="leave">Anderer Raum</button>' +
      '</div>';
    video = $('vid');
    $('flip').onclick = function () {
      facing = facing === 'user' ? 'environment' : 'user';
      localStorage.setItem('camgame-facing', facing);
      startCamera().then(function () { send({ t: 'hello', role: 'cam', facing: facing }); });
    };
    $('toMenu').onclick = function () { send({ t: 'cmd', c: 'menu' }); };
    $('games').onclick = function (e) {
      var b = e.target.closest('[data-game]');
      if (b) send({ t: 'cmd', c: 'start', game: b.getAttribute('data-game') });
    };
    $('leave').onclick = function () { if (link) link.close(); link = null; renderJoin(); };
    renderInfo();
  }

  function setStatus(html) {
    var el = $('status');
    if (el) el.innerHTML = html;
  }

  function updateDetect() {
    var el = $('detect');
    if (!el) return;
    var n = lastPoses.length;
    el.textContent = n === 0 ? '🙈 Niemand erkannt' : (n === 1 ? '🙋 1 Person' : '🙋🙋 2 Personen') + ' · ' + fps + ' fps';
    el.className = 'detect' + (n ? ' ok' : '');
  }

  function renderInfo() {
    var el = $('info');
    if (!el) return;
    var parts = [];
    if (aiState === 'loading') parts.push('<div class="pill">🧠 Körpererkennung wird geladen …</div>');
    if (aiState === 'error') parts.push('<div class="pill bad">⚠️ Körpererkennung startet nicht: ' + esc(aiError.slice(0, 120)) + '</div>');
    if (connected) parts.push('<div class="pill ok">📺 Mit Fernseher verbunden · Raum ' + esc(code) + '</div>');
    if (tvState) {
      var t = tvState;
      var g = t.game || { icon: '🎮', title: '' };
      var txt = t.phase === 'playing' ? g.icon + ' ' + esc(g.title) + ' – noch ' + t.time + ' s'
        : t.phase === 'countdown' ? '⏳ Gleich geht\'s los: ' + g.icon + ' ' + esc(g.title)
        : t.phase === 'result' ? '🏁 Runde vorbei'
        : '✋ Am TV eine Hand auf ein Spiel halten – oder hier antippen';
      parts.push('<div class="pill">' + txt + (t.scores && t.scores.length ? ' · ' + t.scores.map(function (s, i) { return (i ? '🩷 ' : '💙 ') + s; }).join('  ') : '') + '</div>');
    }
    el.innerHTML = parts.join('');
    var gm = $('games');
    if (gm) {
      var pick = tvState && (tvState.phase === 'menu' || tvState.phase === 'result') && tvState.games;
      var html = pick ? tvState.games.map(function (x) {
        return '<button class="btn ghost' + (tvState.phase === 'result' && x.id === tvState.game.id ? ' cur' : '') + '" data-game="' + esc(x.id) + '">' + x.icon + ' ' + esc(x.title) + '</button>';
      }).join('') : '';
      if (gm.innerHTML !== html) gm.innerHTML = html;
    }
  }

  renderJoin();
  if (code && params.get('room')) start();   // per QR-Code gekommen → direkt los
})();
