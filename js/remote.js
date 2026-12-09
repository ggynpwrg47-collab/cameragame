/* Fernbedienung: ein weiteres Handy steuert die Kamera-Party –
 * Spiel auswählen, Pause, Nochmal, zurück ins Menü, Ton. Beliebig viele Handys möglich. */
(function () {
  var app = document.getElementById('app');
  var params = new URLSearchParams(location.search);
  var code = (params.get('room') || localStorage.getItem('camgame-room') || '').toUpperCase();
  var link = null;
  var connected = false;
  var st = null;            // letzter Zustand vom TV

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function send(msg) { if (link && connected) link.send(msg); }
  function buzz() { if (navigator.vibrate) navigator.vibrate(15); }

  function renderJoin(err) {
    app.innerHTML =
      '<div class="center">' +
      '<div class="big-emoji">🎮</div>' +
      '<h1 class="logo">Fernbedienung</h1>' +
      '<p class="muted">Mit diesem Handy steuerst du die Kamera-Party. Gib den Code vom Fernseher ein.</p>' +
      '<input id="code" class="code-input" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="' + esc(code) + '">' +
      '<div class="err" id="err">' + esc(err || '') + '</div>' +
      '<button class="btn" id="go">Verbinden</button>' +
      '<a class="muted small" href="cam.html">📷 Stattdessen dieses Handy als Kamera nehmen</a>' +
      '</div>';
    $('go').onclick = function () {
      code = $('code').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) { $('err').textContent = 'Der Code hat 4 Buchstaben.'; return; }
      localStorage.setItem('camgame-room', code);
      connect();
    };
    $('code').onkeydown = function (e) { if (e.key === 'Enter') $('go').onclick(); };
  }

  function connect() {
    if (link) link.close();
    connected = false;
    st = null;
    app.innerHTML = '<div class="center"><div class="big-emoji spin">📡</div><h2>Verbinde mit Raum ' + esc(code) + ' …</h2></div>';
    var opened = false;
    var timer = setTimeout(function () {
      if (!opened) { if (link) link.close(); link = null; renderJoin('Keine Verbindung zum Fernseher. Läuft das Spiel dort und stimmt der Code?'); }
    }, 15000);
    link = Net.join(code, {
      onOpen: function () {
        opened = true;
        clearTimeout(timer);
        connected = true;
        send({ t: 'hello', role: 'remote' });
        render();
      },
      onData: function (msg) {
        if (msg && msg.t === 'state') { st = msg; render(); }
      },
      onClose: function (reason) {
        clearTimeout(timer);
        link = null;
        connected = false;
        if (reason === 'not-found') return renderJoin('Raum ' + code + ' nicht gefunden. Läuft das Spiel auf dem TV? Code richtig?');
        if (!opened) return renderJoin('Keine Verbindung zum Fernseher (' + reason + ').');
        app.innerHTML = '<div class="center"><div class="big-emoji">🔌</div><h2>Verbindung getrennt</h2>' +
          '<button class="btn" id="re">Neu verbinden</button><button class="btn ghost" id="other">Anderer Raum</button></div>';
        $('re').onclick = connect;
        $('other').onclick = function () { renderJoin(); };
      }
    });
  }

  var lastHtml = '';
  function render() {
    if (!connected) return;
    var html;
    if (!st) {
      html = '<div class="center"><div class="big-emoji spin">📡</div><h2>Warte auf den Fernseher …</h2></div>';
    } else {
      var g = st.game || { icon: '🎮', title: '' };
      var running = st.phase === 'playing' || st.phase === 'countdown';
      var head;
      if (!st.camera) head = '<div class="pill bad">📷 Noch kein Kamera-Handy verbunden – QR-Code am TV mit einem anderen Handy scannen</div>';
      else if (st.paused) head = '<div class="pill">⏸ Pause · ' + g.icon + ' ' + esc(g.title) + '</div>';
      else if (st.phase === 'playing') head = '<div class="pill ok">' + g.icon + ' ' + esc(g.title) + ' · noch ' + st.time + ' s</div>';
      else if (st.phase === 'countdown') head = '<div class="pill ok">⏳ Gleich geht\'s los: ' + g.icon + ' ' + esc(g.title) + '</div>';
      else if (st.phase === 'result') head = '<div class="pill">🏁 ' + g.icon + ' ' + esc(g.title) + ' vorbei</div>';
      else head = '<div class="pill">👇 Spiel aussuchen</div>';

      var scores = st.scores && st.scores.length
        ? '<div class="remote-scores">' + st.scores.map(function (s, i) {
          return '<div class="rs" style="--c:' + (i ? 'var(--p1)' : 'var(--p0)') + '"><b>' + s + '</b><span>' + (st.scores.length > 1 ? (i ? '🩷 Pink' : '💙 Blau') : 'Punkte') + '</span></div>';
        }).join('') + '</div>' : '';

      var body = '';
      if (running) {
        body = '<button class="btn big" data-cmd="pause">' + (st.paused ? '▶ Weiter' : '⏸ Pause') + '</button>' +
          '<button class="btn ghost" data-cmd="menu">🏠 Runde abbrechen</button>';
      } else {
        if (st.phase === 'result') body += '<button class="btn big" data-cmd="again">🔁 Nochmal ' + g.icon + '</button>';
        body += '<div class="games">' + (st.games || []).map(function (x) {
          return '<button class="btn ghost" data-game="' + esc(x.id) + '">' + x.icon + ' ' + esc(x.title) + '</button>';
        }).join('') + '</div>';
        if (st.phase === 'result') body += '<button class="btn ghost" data-cmd="menu">🏠 Zum Menü</button>';
      }

      html = '<div class="cam-wrap">' +
        '<div class="remote-head"><span class="logo">🎮 Fernbedienung</span><span class="muted">Raum ' + esc(code) + '</span></div>' +
        head + scores + body +
        '<div class="row"><button class="btn ghost small" data-cmd="sound">' + (st.sound ? '🔊 Ton an' : '🔇 Ton aus') + '</button>' +
        '<button class="btn ghost small" id="leave">Trennen</button></div>' +
        '</div>';
    }
    if (html === lastHtml) return;
    lastHtml = html;
    app.innerHTML = html;
    var lv = $('leave');
    if (lv) lv.onclick = function () { if (link) link.close(); link = null; connected = false; lastHtml = ''; renderJoin(); };
  }

  app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-cmd],[data-game]');
    if (!b) return;
    buzz();
    if (b.hasAttribute('data-game')) send({ t: 'cmd', c: 'start', game: b.getAttribute('data-game') });
    else send({ t: 'cmd', c: b.getAttribute('data-cmd') });
  });

  renderJoin();
  if (code && params.get('room')) connect();   // per QR-Code gekommen → direkt los
})();
