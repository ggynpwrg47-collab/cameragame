/* Kleine Soundeffekte, direkt im Browser erzeugt (keine Audiodateien nötig). */
var Sound = (function () {
  var ctx = null;
  var muted = false;

  function ac() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, type, vol, toFreq) {
    var c = ac();
    if (!c || muted) return;
    var t = c.currentTime + (start || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function noise(dur, vol, lowpass) {
    var c = ac();
    if (!c || muted) return;
    var len = Math.floor(c.sampleRate * dur);
    var buf = c.createBuffer(1, len, c.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    var src = c.createBufferSource();
    src.buffer = buf;
    var f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lowpass || 1200;
    var g = c.createGain();
    g.gain.value = vol || 0.3;
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start();
  }

  // Bei der ersten Interaktion freischalten (Browser blockieren Audio sonst)
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { ac(); }, { once: true, passive: true });
  });

  return {
    toggle: function () { muted = !muted; return !muted; },
    isOn: function () { return !muted; },
    join: function () { tone(660, 0, 0.12, 'triangle'); tone(990, 0.1, 0.18, 'triangle'); },
    pop: function (pitch) {
      var f = 500 + (pitch || Math.random()) * 600;
      tone(f, 0, 0.09, 'sine', 0.25, f * 2.2);
      noise(0.05, 0.08, 4000);
    },
    gold: function () {
      [880, 1109, 1319, 1760].forEach(function (f, i) { tone(f, i * 0.05, 0.18, 'triangle', 0.12); });
    },
    bomb: function () {
      noise(0.5, 0.5, 600);
      tone(140, 0, 0.4, 'sawtooth', 0.15, 40);
    },
    slice: function () { noise(0.12, 0.25, 6000); tone(900, 0, 0.1, 'sine', 0.08, 300); },
    save: function () { noise(0.08, 0.5, 900); tone(220, 0, 0.12, 'triangle', 0.2, 110); tone(784, 0.05, 0.15, 'triangle', 0.1); },
    goal: function () { tone(330, 0, 0.25, 'sawtooth', 0.08, 200); noise(0.6, 0.12, 2500); },
    clap: function () { noise(0.07, 0.6, 5000); },
    beep: function (high) { tone(high ? 1046 : 523, 0, high ? 0.35 : 0.15, 'square', 0.08); },
    tick: function () { tone(1200, 0, 0.04, 'square', 0.04); },
    fanfare: function () {
      [523, 523, 523, 659, 784, 659, 784, 1047].forEach(function (f, i) {
        tone(f, i * 0.14, i === 7 ? 0.8 : 0.16, 'sawtooth', 0.08);
      });
    }
  };
})();
