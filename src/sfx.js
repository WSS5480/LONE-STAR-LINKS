// Lone Star Links — sound. WebAudio synth only (no files): club impacts by club, whoosh, landings, splash, leaves, trunk,
// cup rattle, gallery applause / groan, birds + wind ambience. Nothing plays until unlock() runs from a tap.
(function () {
  var AC = null, master = null, comp = null, verb = null, amb = null, muted = false, last = {};
  function now() { return AC ? AC.currentTime : 0; }
  var nbuf = null;
  function noiseBuf() { if (nbuf) return nbuf; var n = AC.sampleRate * 2; nbuf = AC.createBuffer(1, n, AC.sampleRate); var d = nbuf.getChannelData(0); for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; return nbuf; }
  function out(wet) { var g = AC.createGain(); g.connect(master); if (wet) { var s = AC.createGain(); s.gain.value = wet; g.connect(s); s.connect(verb); } return g; }
  function noise(dur, freq, gain, type, o) {
    o = o || {}; var t = now() + (o.at || 0);
    var s = AC.createBufferSource(); s.buffer = noiseBuf(); s.loop = true;
    var f = AC.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(freq, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur); f.Q.value = o.q || 0.8;
    var g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + (o.atk || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out(o.wet)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function tone(f0, f1, dur, gain, type, o) {
    o = o || {}; var t = now() + (o.at || 0);
    var osc = AC.createOscillator(), g = AC.createGain(); osc.type = type || 'sine';
    osc.frequency.setValueAtTime(f0, t); osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + (o.atk || 0.002)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var dst = out(o.wet); if (o.bp) { var f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = o.bp; f.Q.value = o.q || 4; osc.connect(f); f.connect(g); } else osc.connect(g);
    g.connect(dst); osc.start(t); osc.stop(t + dur + 0.05);
  }
  function gate(k, ms) { var n = performance.now(); if (last[k] && n - last[k] < ms) return false; last[k] = n; return true; }
  function startAmbience() {
    if (amb) return; amb = {};
    // breeze: looped noise through a slowly wandering low-pass
    var s = AC.createBufferSource(); s.buffer = noiseBuf(); s.loop = true; var f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.5;
    var g = AC.createGain(); g.gain.value = 0.05; var lfo = AC.createOscillator(), lg = AC.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    s.connect(f); f.connect(g); g.connect(master); s.start(); amb.wind = g; amb.windF = f;
    // birds: mockingbird / grackle-ish chirps at random
    (function bird() { if (!muted && AC.state === 'running') { var n = 2 + Math.floor(Math.random() * 4), base = 2400 + Math.random() * 1800; for (var i = 0; i < n; i++) tone(base * (1 + Math.random() * 0.3), base * (0.7 + Math.random() * 0.6), 0.06 + Math.random() * 0.07, 0.018, 'sine', { at: i * 0.11, wet: 0.5 }); if (Math.random() < 0.25) { for (var k = 0; k < 3; k++) noise(0.05, 3800, 0.012, 'bandpass', { at: 0.5 + k * 0.09, q: 6 }); } } setTimeout(bird, 1800 + Math.random() * 4200); })();
  }
  function unlock() {
    if (!AC) {
      try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      comp = AC.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
      master = AC.createGain(); master.gain.value = 0.9; master.connect(comp); comp.connect(AC.destination);
      // open-air reverb: two short slap-backs off the tree line
      verb = AC.createDelay(1); verb.delayTime.value = 0.09; var fb = AC.createGain(); fb.gain.value = 0.3; var lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; verb.connect(lp); lp.connect(fb); fb.connect(verb); var v2 = AC.createDelay(1); v2.delayTime.value = 0.23; lp.connect(v2); var g2 = AC.createGain(); g2.gain.value = 0.4; v2.connect(g2); g2.connect(master); lp.connect(master);
    }
    if (AC.state === 'suspended') AC.resume();
    startAmbience();
  }
  var S = {
    unlock: unlock,
    mute: function (m) { muted = m; if (master) master.gain.value = m ? 0 : 0.9; },
    get muted() { return muted; },
    wind: function (mph) { if (amb) { amb.wind.gain.setTargetAtTime(0.03 + Math.min(20, mph) * 0.006, now(), 0.5); amb.windF.frequency.setTargetAtTime(260 + mph * 25, now(), 0.5); } },
    whoosh: function (p) { if (!AC) return; p = p || 1; noise(0.28, 500, 0.12 * p, 'bandpass', { f1: 2600, q: 1.4, atk: 0.12 }); },
    // club impact: driver = hot titanium crack, irons = crisp compressed click + thump, wedge softer, putter = tock
    impact: function (club, q) {
      if (!AC || !gate('imp', 60)) return; q = q == null ? 1 : q;
      if (club === 'PT') { tone(1250, 900, 0.07, 0.28, 'triangle', { bp: 1300, q: 3 }); noise(0.03, 3000, 0.08, 'bandpass'); return; }
      if (/DR|3W|5W/.test(club)) { noise(0.025, 6500, 0.55 * q, 'highpass'); tone(3200, 2100, 0.09, 0.22 * q, 'triangle', { bp: 3000, q: 2 }); tone(1650, 1300, 0.14, 0.18 * q, 'sine'); tone(170, 70, 0.12, 0.35 * q, 'sine'); noise(0.35, 1400, 0.1, 'bandpass', { wet: 0.8, at: 0.01 }); return; }
      var w = /PW|SW|LW/.test(club);
      noise(0.018, 5200, 0.5 * q, 'highpass'); noise(0.06, w ? 1500 : 2200, 0.35 * q, 'bandpass', { q: 1.2 }); tone(w ? 140 : 190, 60, 0.1, 0.4 * q, 'sine'); tone(2600, 1800, 0.05, 0.08 * q, 'triangle'); noise(0.25, 900, 0.08, 'lowpass', { wet: 0.8, at: 0.01 });
    },
    turf: function () { if (!AC) return; noise(0.16, 700, 0.25, 'lowpass', { f1: 200 }); noise(0.1, 2500, 0.08, 'bandpass', { at: 0.02 }); },
    land: function (surf, sp) {
      if (!AC || !gate('land', 50)) return; var v = Math.min(1, (sp || 10) / 30);
      if (surf === 'sand') { noise(0.25, 1200, 0.35 * v + 0.1, 'lowpass', { f1: 300 }); noise(0.3, 4000, 0.06, 'highpass', { at: 0.02 }); return; }
      if (surf === 'path') { tone(900, 700, 0.05, 0.25 * v + 0.05, 'triangle', { bp: 1100 }); noise(0.03, 3500, 0.1, 'bandpass'); return; }
      tone(120, 60, 0.09, 0.3 * v + 0.05, 'sine'); noise(0.06, 900, 0.12 * v + 0.03, 'lowpass');
    },
    splash: function () { if (!AC) return; noise(0.5, 1800, 0.45, 'lowpass', { f1: 400 }); noise(0.9, 4500, 0.12, 'highpass', { at: 0.05 }); for (var i = 0; i < 6; i++) tone(500 + Math.random() * 700, 900 + Math.random() * 900, 0.06, 0.05, 'sine', { at: 0.1 + Math.random() * 0.5 }); },
    leaves: function () { if (!AC) return; for (var i = 0; i < 9; i++) noise(0.09, 3500 + Math.random() * 2000, 0.09, 'bandpass', { at: i * 0.05 + Math.random() * 0.04, q: 1.5 }); noise(0.6, 1800, 0.08, 'highpass'); },
    trunk: function () { if (!AC) return; tone(380, 260, 0.12, 0.4, 'triangle', { bp: 420, q: 5 }); noise(0.05, 1500, 0.2, 'bandpass'); },
    pin: function () { if (!AC) return; tone(2100, 2000, 0.4, 0.15, 'sine', { wet: 0.4 }); tone(3300, 3250, 0.25, 0.06, 'sine'); },
    cup: function () { if (!AC) return; tone(700, 500, 0.06, 0.3, 'triangle', { bp: 800 }); tone(1900, 1500, 0.08, 0.12, 'sine', { at: 0.07 }); tone(600, 420, 0.07, 0.25, 'triangle', { at: 0.13, bp: 700 }); noise(0.05, 2500, 0.1, 'bandpass', { at: 0.2 }); },
    lipout: function () { if (!AC) return; tone(1500, 900, 0.12, 0.18, 'triangle'); tone(800, 600, 0.06, 0.15, 'triangle', { at: 0.08 }); },
    // the gallery: claps are short filtered noise ticks scattered over a few seconds
    applause: function (lvl) { if (!AC) return; lvl = lvl || 1; var n = Math.round(40 + 90 * lvl), dur = 1.6 + lvl * 1.6; for (var i = 0; i < n; i++) { var at = Math.pow(Math.random(), 1.6) * dur; noise(0.03, 1400 + Math.random() * 1800, 0.05 + Math.random() * 0.05, 'bandpass', { at: at, q: 1.2, wet: 0.4 }); } noise(dur, 900, 0.06 * lvl, 'bandpass', { atk: 0.2, q: 0.6, wet: 0.5 }); if (lvl > 1.2) { tone(1800, 2600, 0.35, 0.05, 'sine', { at: 0.3 }); tone(2400, 1700, 0.4, 0.04, 'sine', { at: 0.8 }); } },
    groan: function () { if (!AC) return; for (var v = 0; v < 6; v++) { var f = 150 + Math.random() * 90; tone(f, f * 0.72, 1.1, 0.04, 'sawtooth', { bp: 600 + Math.random() * 300, q: 3, at: Math.random() * 0.12, atk: 0.12, wet: 0.5 }); } noise(1, 600, 0.05, 'bandpass', { atk: 0.15 }); },
    ooh: function () { if (!AC) return; for (var v = 0; v < 6; v++) { var f = 180 + Math.random() * 120; tone(f, f * 1.25, 0.9, 0.035, 'sawtooth', { bp: 500 + Math.random() * 250, q: 3, at: Math.random() * 0.1, atk: 0.15, wet: 0.5 }); } },
    stinger: function (big) { if (!AC) return; var n = big ? [523, 659, 784, 1046] : [659, 988]; n.forEach(function (f, i) { tone(f, f, 0.5, 0.07, 'triangle', { at: i * 0.07, wet: 0.6 }); }); },
    click: function () { if (!AC) return; tone(900, 1300, 0.04, 0.06, 'triangle'); },
    tick: function () { if (!AC || !gate('tick', 40)) return; tone(1600, 1600, 0.02, 0.03, 'square', { bp: 1600 }); },
    swingBack: function () { if (!AC || !gate('sb', 300)) return; noise(0.4, 300, 0.03, 'bandpass', { f1: 700, atk: 0.2 }); }
  };
  window.SFX = S;
})();
