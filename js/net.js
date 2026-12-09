/* Verbindung zwischen TV (Host) und Kamera-Handy.
 * Standard: WebRTC über PeerJS (der öffentliche PeerJS-Dienst vermittelt nur den
 * ersten Kontakt, danach laufen Video und Daten direkt zwischen den Geräten).
 * - Datenkanal: Körperpunkte (Hände, Kopf …) und Befehle, klein und schnell
 * - Medienkanal: das Kamerabild, das der TV als Hintergrund zeigt
 * Mit ?local in der Adresse: BroadcastChannel – zum Testen in mehreren Tabs
 * desselben Browsers, ganz ohne Internet (dann ohne Videobild, nur Skelett). */
var Net = (function () {
  var PREFIX = 'camgame-v1-';
  var LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

  function isLocal() {
    return /[?&]local\b/.test(location.search);
  }

  function makeCode() {
    var s = '';
    for (var i = 0; i < 4; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return s;
  }

  function randomId() {
    return 'c' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- Host (TV) ---------- */
  function host(code, h) {
    if (isLocal()) {
      var ch = new BroadcastChannel('cg-' + code);
      ch.onmessage = function (e) {
        var m = e.data;
        if (m.to !== 'host') return;
        if (m.type === 'hello') h.onConnect(m.from);
        else if (m.type === 'bye') h.onClose(m.from);
        else h.onData(m.from, m.data);
      };
      setTimeout(h.onOpen, 0);
      return {
        send: function (cid, data) { ch.postMessage({ to: cid, data: data }); },
        close: function () { ch.close(); }
      };
    }

    var peer;
    try {
      peer = new Peer(PREFIX + code, { debug: 0 });
    } catch (e) {
      setTimeout(function () { h.onError({ type: 'init', message: String(e && e.message || e) }); }, 0);
      return { send: function () {}, close: function () {} };
    }
    var conns = {};
    var destroyed = false;
    peer.on('open', function () { h.onOpen(); });
    peer.on('error', function (err) { h.onError(err); });
    peer.on('disconnected', function () {
      // Verbindung zum Vermittlungsdienst weg – bestehende Verbindungen bleiben
      if (!destroyed) setTimeout(function () { if (!destroyed) peer.reconnect(); }, 1500);
    });
    peer.on('connection', function (conn) {
      conn.on('open', function () {
        conns[conn.peer] = conn;
        h.onConnect(conn.peer);
      });
      conn.on('data', function (d) { h.onData(conn.peer, d); });
      conn.on('close', function () {
        if (conns[conn.peer] === conn) delete conns[conn.peer];
        h.onClose(conn.peer);
      });
      conn.on('error', function () {});
    });
    // Das Handy ruft den TV mit seinem Kamerabild an – der TV nimmt nur an (sendet nichts)
    peer.on('call', function (call) {
      var got = null;
      call.answer();
      call.on('stream', function (stream) { got = stream; h.onStream(call.peer, stream); });
      call.on('close', function () { h.onStreamEnd(call.peer, got); });
      call.on('error', function () { h.onStreamEnd(call.peer, got); });
    });
    return {
      send: function (cid, data) {
        var c = conns[cid];
        if (c && c.open) c.send(data);
      },
      close: function () { destroyed = true; peer.destroy(); }
    };
  }

  /* ---------- Kamera-Handy ---------- */
  function join(code, h) {
    if (isLocal()) {
      var id = randomId();
      var ch = new BroadcastChannel('cg-' + code);
      ch.onmessage = function (e) { if (e.data.to === id) h.onData(e.data.data); };
      ch.postMessage({ to: 'host', from: id, type: 'hello' });
      window.addEventListener('pagehide', function () {
        ch.postMessage({ to: 'host', from: id, type: 'bye' });
      });
      setTimeout(function () { if (h.onStage) h.onStage('tv'); h.onOpen(); }, 0);
      return {
        send: function (data) { ch.postMessage({ to: 'host', from: id, data: data }); },
        sendStream: function () {},
        close: function () { ch.postMessage({ to: 'host', from: id, type: 'bye' }); ch.close(); }
      };
    }

    var conn = null;
    var call = null;
    var closed = false;
    var peer;
    var dummy = { send: function () {}, sendStream: function () {}, close: function () { closed = true; } };
    function fail(reason, detail) {
      if (closed) return;
      closed = true;
      h.onClose(reason, detail);
      try { peer.destroy(); } catch (e) {}
    }
    if (typeof Peer === 'undefined') {
      setTimeout(function () { fail('lib'); }, 0);
      return dummy;
    }
    if (!window.RTCPeerConnection && !window.webkitRTCPeerConnection) {
      setTimeout(function () { fail('webrtc'); }, 0);
      return dummy;
    }
    try {
      peer = new Peer({ debug: 0 });
    } catch (e) {
      setTimeout(function () { fail('lib', String(e && e.message || e)); }, 0);
      return dummy;
    }
    peer.on('open', function () {
      if (h.onStage) h.onStage('server');
      // reliable: false = ungeordneter Kanal, ein verspätetes Paket hält die neueren nicht auf
      conn = peer.connect(PREFIX + code, { reliable: false });
      conn.on('open', function () { if (h.onStage) h.onStage('tv'); h.onOpen(); });
      conn.on('data', function (d) { h.onData(d); });
      conn.on('close', function () { fail('closed'); });
      conn.on('error', function (e) { fail('error', e && (e.type || e.message)); });
    });
    peer.on('error', function (err) {
      var type = err && err.type;
      fail(type === 'peer-unavailable' ? 'not-found' : (type === 'browser-incompatible' ? 'webrtc' : 'error'), type);
    });
    return {
      send: function (data) { if (conn && conn.open) conn.send(data); },
      // Kamerabild an den TV schicken (ersetzt ein vorheriges)
      sendStream: function (stream) {
        if (closed || !peer || !peer.open) return;
        if (call) { try { call.close(); } catch (e) {} }
        call = peer.call(PREFIX + code, stream);
      },
      close: function () { closed = true; try { peer.destroy(); } catch (e) {} }
    };
  }

  return { isLocal: isLocal, makeCode: makeCode, host: host, join: join };
})();
