// Lone Star Links — sound. WebAudio only, no files: crowd, strikes and cup are pre-rendered once from physical-ish models: club impacts by club, whoosh, landings, splash, leaves, trunk,
// cup rattle, gallery applause / groan, birds + wind ambience. Nothing plays until unlock() runs from a tap.
(function () {
  var AC = null, master = null, comp = null, verb = null, amb = null, muted = false, last = {}, rkt = null;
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
      // open air: a generated impulse response (early reflections off the tree line + a soft 1.2 s tail) in a convolver
      verb = AC.createGain(); verb.gain.value = 0.55; var cv = AC.createConvolver(); cv.buffer = toBuf(GEN(AC.sampleRate).ir()); verb.connect(cv); cv.connect(master);
      setTimeout(makeBufs, 30); // pre-render the crowd and strike sounds once, off the tap that unlocked audio
    }
    if (AC.state === 'suspended') AC.resume();
    startAmbience();
  }
  // ---------------- pre-rendered sounds: made once in plain JS sample by sample (physical-ish models), played as buffers
  var BUF = {};
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function GEN(SR) {
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function Res(f, q, sr) { this.sr = sr; this.y1 = 0; this.y2 = 0; this.set(f, q); }
  Res.prototype.set = function (f, q) { var w = 2 * Math.PI * f / this.sr, r = Math.exp(-w / (2 * q)); this.a1 = 2 * r * Math.cos(w); this.a2 = -r * r; this.g = 1 - r; };
  Res.prototype.p = function (x) { var y = this.g * x + this.a1 * this.y1 + this.a2 * this.y2; this.y2 = this.y1; this.y1 = y; return y; };
  function mkBuf(sec, fn, peak) {
    var sr = SR, n = Math.ceil(sr * sec), L = new Float32Array(n), R = new Float32Array(n); fn(L, R, sr, n);
    var m = 1e-9, i; for (i = 0; i < n; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i])); var k = (peak || 0.9) / m; for (i = 0; i < n; i++) { L[i] *= k; R[i] *= k; }
    return { L: L, R: R };
  }
  function outdoorIR() {
    return mkBuf(1.4, function (L, R, sr, n) {
      var refl = [[0.043, 0.5], [0.071, 0.35], [0.112, 0.28], [0.167, 0.2], [0.23, 0.14]];
      refl.forEach(function (e, j) { var i = Math.floor(e[0] * sr); L[i] += e[1] * (j % 2 ? 0.6 : 1); R[i + Math.floor(sr * 0.004)] += e[1] * (j % 2 ? 1 : 0.6); });
      var lpL = 0, lpR = 0; for (var i = Math.floor(sr * 0.02); i < n; i++) { var t = i / sr, d = Math.exp(-t / 0.32), c = 0.08 + 0.5 * Math.exp(-t / 0.25); lpL += c * ((Math.random() * 2 - 1) - lpL); lpR += c * ((Math.random() * 2 - 1) - lpR); L[i] += lpL * d * 0.35; R[i] += lpR * d * 0.35; }
    }, 0.6);
  }
  // a gallery of people clapping: each clapper has their own hand resonances, tempo, distance and place in the stereo field,
  // claps are ~2 ms bursts rung through two resonators; they join in, peak, then drop out one by one
  function applauseBuf(lvl) {
    var dur = 2.4 + lvl * 2.2, people = Math.round(8 + 34 * lvl);
    return mkBuf(dur + 0.6, function (L, R, sr, n) {
      for (var p = 0; p < people; p++) {
        var dist = rnd(0.3, 1), pan = rnd(-0.9, 0.9), gl = Math.sqrt(0.5 * (1 - pan)) * dist, gr = Math.sqrt(0.5 * (1 + pan)) * dist;
        var r1 = new Res(rnd(650, 1700), rnd(2.5, 6), sr), r2 = new Res(rnd(2000, 4200), rnd(2, 4), sr), lpk = 0.25 + dist * 0.6, lp = 0;
        var rate = rnd(3.3, 5.8), start = Math.pow(Math.random(), 2.2) * 0.45, stop = dur * rnd(0.45, 1), t = start, cup = rnd(0.2, 0.8);
        while (t < stop) {
          var env = Math.min(1, (t - start) / 0.3) * Math.min(1, (stop - t) / 0.9), amp = env * rnd(0.55, 1), i0 = Math.floor(t * sr), dc = sr * rnd(0.0012, 0.0026), len = Math.floor(sr * 0.016);
          for (var k = 0; k < len && i0 + k < n; k++) {
            var x = (Math.random() * 2 - 1) * Math.exp(-k / dc), y = r1.p(x) * cup + r2.p(x) * (1 - cup) + x * 0.35; lp += lpk * (y - lp);
            L[i0 + k] += lp * amp * gl; R[i0 + k] += lp * amp * gr;
          }
          t += (1 / rate) * rnd(0.88, 1.12); if (Math.random() < 0.03) t += 1 / rate; // the odd skipped beat
        }
      }
      // low crowd hum under the clapping, plus a couple of finger whistles on big moments
      var h = 0; for (var i = 0; i < n; i++) { var u = i / sr, e = Math.min(1, u / 0.4) * Math.max(0, Math.min(1, (dur - u) / 1.2)); h += 0.02 * ((Math.random() * 2 - 1) - h); L[i] += h * e * 0.9 * lvl; R[i] += h * e * 0.9 * lvl; }
      for (var w = 0; lvl > 1.05 && w < Math.round(lvl * 2); w++) {
        var ws = rnd(0.25, 1.4), wl = rnd(0.45, 0.8), f0 = rnd(2100, 2600), f1 = f0 * rnd(1.15, 1.35), ph = 0, wp = rnd(-0.7, 0.7);
        for (var k2 = 0, m = Math.floor(wl * sr); k2 < m; k2++) { var u2 = k2 / m, f = u2 < 0.3 ? f0 + (f1 - f0) * (u2 / 0.3) : f1 - (f1 - f0) * 0.4 * ((u2 - 0.3) / 0.7); ph += 2 * Math.PI * f * (1 + 0.006 * Math.sin(k2 / sr * 2 * Math.PI * 7)) / sr; var a = Math.sin(ph) * Math.min(1, u2 / 0.08) * Math.min(1, (1 - u2) / 0.2) * 0.05, j = Math.floor(ws * sr) + k2; if (j < n) { L[j] += a * (1 - wp) ; R[j] += a * (1 + wp); } }
      }
    });
  }
  // a crowd voice reaction: 18 voices (men and women), glottal pulses through moving vowel formants; 'aww' falls, 'ooh' rises
  function crowdBuf(kind) {
    var dur = kind === 'ooh' ? 1.3 : 1.7;
    var V = kind === 'ooh' ? [[330, 760, 2350], [470, 900, 2450]] : [[760, 1180, 2500], [560, 860, 2400]];
    return mkBuf(dur + 0.5, function (L, R, sr, n) {
      for (var v = 0; v < 18; v++) {
        var male = Math.random() < 0.6, f0 = male ? rnd(100, 150) : rnd(185, 255), sc = male ? 1 : 1.17, pan = rnd(-0.85, 0.85), gl = Math.sqrt(0.5 * (1 - pan)), gr = Math.sqrt(0.5 * (1 + pan));
        var st = rnd(0, 0.2), len = Math.floor((dur - st) * sr * rnd(0.7, 1)), i0 = Math.floor(st * sr), vol = rnd(0.5, 1);
        var fr = [new Res(V[0][0] * sc, 5, sr), new Res(V[0][1] * sc, 7, sr), new Res(V[0][2] * sc, 9, sr)], ph = 0, vib = rnd(4.5, 6.5), lp = 0, breath = rnd(0.18, 0.32);
        for (var k = 0; k < len && i0 + k < n; k++) {
          var u = k / len;
          if ((k & 63) === 0) for (var q = 0; q < 3; q++) fr[q].set((V[0][q] + (V[1][q] - V[0][q]) * u) * sc, [5, 7, 9][q]);
          var pitch = (kind === 'ooh' ? f0 * (1 + 0.45 * Math.sin(Math.min(1, u * 1.4) * Math.PI / 2)) : f0 * (1.2 - 0.4 * u)) * (1 + 0.014 * Math.sin(2 * Math.PI * vib * k / sr));
          ph += pitch / sr; if (ph >= 1) ph -= 1;
          var src = (ph < 0.55 ? Math.sin(Math.PI * ph / 0.55) : 0) - 0.35 + (Math.random() * 2 - 1) * breath; // breathy, not buzzy
          var y = fr[0].p(src) * 1.0 + fr[1].p(src) * 0.55 + fr[2].p(src) * 0.18; lp += 0.5 * (y - lp);
          var env = Math.min(1, u / 0.1) * Math.min(1, (1 - u) / 0.4) * vol;
          L[i0 + k] += lp * env * gl; R[i0 + k] += lp * env * gr;
        }
      }
    });
  }
  // ball strikes: a hard transient plus the club's own ringing modes, a body thump and (irons) the turf
  function strikeBuf(kind) {
    var P = {
      driver: { modes: [[2870, 0.07, 1], [4350, 0.045, 0.6], [6100, 0.03, 0.35], [1680, 0.09, 0.45]], thump: [170, 0.035, 0.7], click: 0.9, turf: 0 },
      iron: { modes: [[3150, 0.018, 0.6], [5200, 0.012, 0.3], [1250, 0.03, 0.8]], thump: [210, 0.03, 0.8], click: 1, turf: 0.55 },
      wedge: { modes: [[2700, 0.014, 0.45], [1050, 0.026, 0.7]], thump: [190, 0.03, 0.7], click: 0.7, turf: 0.7 },
      putter: { modes: [[1080, 0.05, 1], [2480, 0.02, 0.45], [4100, 0.01, 0.2]], thump: [0, 0, 0], click: 0.35, turf: 0 },
      cup: { modes: [[920, 0.06, 1], [2150, 0.03, 0.5], [3400, 0.015, 0.25]], thump: [140, 0.05, 0.5], click: 0.3, turf: 0, bounces: [0.09, 0.15, 0.19] }
    }[kind];
    return mkBuf(0.7, function (L, R, sr, n) {
      var hits = [0].concat(P.bounces || []);
      hits.forEach(function (t0, hi) {
        var g = Math.pow(0.45, hi), o = Math.floor(t0 * sr);
        for (var k = 0; k < Math.floor(0.6 * sr) && o + k < n; k++) {
          var t = k / sr, y = 0;
          if (k < sr * 0.0015) y += (Math.random() * 2 - 1) * P.click * (1 - k / (sr * 0.0015));
          P.modes.forEach(function (m) { y += Math.sin(2 * Math.PI * m[0] * t) * Math.exp(-t / m[1]) * m[2] * 0.5; });
          if (P.thump[0]) y += Math.sin(2 * Math.PI * P.thump[0] * t * (1 - t * 2)) * Math.exp(-t / P.thump[1]) * P.thump[2];
          if (P.turf && t < 0.12) y += (Math.random() * 2 - 1) * Math.exp(-t / 0.035) * P.turf * 0.5;
          y *= g; L[o + k] += y; R[o + k] += y * 0.96;
        }
      });
    });
  }
    return { ir: outdoorIR, applause: applauseBuf, crowd: crowdBuf, strike: strikeBuf };
  }
  function toBuf(a) { var b = AC.createBuffer(2, a.L.length, AC.sampleRate); b.getChannelData(0).set(a.L); b.getChannelData(1).set(a.R); return b; }
  var JOBS = [['driver', 'strike', 'driver'], ['iron', 'strike', 'iron'], ['wedge', 'strike', 'wedge'], ['putter', 'strike', 'putter'], ['cupB', 'strike', 'cup'],
    ['ap1', 'applause', 0.5], ['ap2', 'applause', 1.0], ['ap3', 'applause', 1.6], ['aww', 'crowd', 'aww'], ['ooh', 'crowd', 'ooh']];
  // render in a background worker so the game never stutters; if workers are unavailable, one sound per frame on the page
  function makeBufs() {
    if (!AC || BUF.ready) return; BUF.ready = true; var sr = AC.sampleRate;
    try {
      var url = URL.createObjectURL(new Blob(['var GEN=' + GEN.toString() + ';onmessage=function(e){var G=GEN(e.data.sr);e.data.jobs.forEach(function(j){var a=G[j[1]](j[2]);postMessage({k:j[0],L:a.L,R:a.R},[a.L.buffer,a.R.buffer]);});close();};'], { type: 'text/javascript' }));
      var w = new Worker(url), got = 0;
      w.onmessage = function (e) { BUF[e.data.k] = toBuf(e.data); if (++got === JOBS.length) URL.revokeObjectURL(url); };
      w.onerror = function () { URL.revokeObjectURL(url); inPage(); };
      w.postMessage({ sr: sr, jobs: JOBS });
    } catch (e) { inPage(); }
    function inPage() { var G = GEN(sr), q = JOBS.filter(function (j) { return !BUF[j[0]]; }); (function next() { var j = q.shift(); if (!j) return; try { BUF[j[0]] = toBuf(G[j[1]](j[2])); } catch (er) {} setTimeout(next, 16); })(); }
  }
  function play(b, gain, o) {
    if (!b || !AC) return false; o = o || {};
    var s = AC.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate || 1;
    var g = AC.createGain(); g.gain.value = gain; s.connect(g); g.connect(out(o.wet)); s.start(now() + (o.at || 0)); return true;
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
      var bk = club === 'PT' ? 'putter' : /DR|3W|5W/.test(club) ? 'driver' : /PW|SW|LW/.test(club) ? 'wedge' : 'iron';
      if (play(BUF[bk], (bk === 'putter' ? 0.55 : 0.9) * (0.55 + 0.45 * q), { rate: rnd(0.97, 1.03), wet: bk === 'putter' ? 0.15 : 0.35 })) { if (bk !== 'putter') noise(0.22, 600, 0.05 * q, 'bandpass', { f1: 2400, q: 1, at: 0.005 }); return; }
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
    flagPull: function () { if (!AC) return; noise(0.16, 2400, 0.03, 'bandpass', { q: 2, f1: 3600 }); tone(1250, 1700, 0.1, 0.02, 'triangle', { bp: 1500, q: 4, at: 0.03 }); },
    pin: function () { if (!AC) return; tone(2100, 2000, 0.4, 0.15, 'sine', { wet: 0.4 }); tone(3300, 3250, 0.25, 0.06, 'sine'); },
    cup: function () { if (!AC) return; if (play(BUF.cupB, 0.7, { rate: rnd(0.96, 1.04), wet: 0.15 })) return; tone(700, 500, 0.06, 0.3, 'triangle', { bp: 800 }); tone(1900, 1500, 0.08, 0.12, 'sine', { at: 0.07 }); tone(600, 420, 0.07, 0.25, 'triangle', { at: 0.13, bp: 700 }); noise(0.05, 2500, 0.1, 'bandpass', { at: 0.2 }); },
    lipout: function () { if (!AC) return; tone(1500, 900, 0.12, 0.18, 'triangle'); tone(800, 600, 0.06, 0.15, 'triangle', { at: 0.08 }); },
    // the gallery: claps are short filtered noise ticks scattered over a few seconds
    applause: function (lvl) { if (!AC) return; lvl = lvl || 1; if (play(lvl >= 1.3 ? BUF.ap3 : lvl >= 0.8 ? BUF.ap2 : BUF.ap1, 0.75, { rate: rnd(0.97, 1.03), wet: 0.3 })) return; var n = Math.round(40 + 90 * lvl), dur = 1.6 + lvl * 1.6; for (var i = 0; i < n; i++) { var at = Math.pow(Math.random(), 1.6) * dur; noise(0.03, 1400 + Math.random() * 1800, 0.05 + Math.random() * 0.05, 'bandpass', { at: at, q: 1.2, wet: 0.4 }); } noise(dur, 900, 0.06 * lvl, 'bandpass', { atk: 0.2, q: 0.6, wet: 0.5 }); if (lvl > 1.2) { tone(1800, 2600, 0.35, 0.05, 'sine', { at: 0.3 }); tone(2400, 1700, 0.4, 0.04, 'sine', { at: 0.8 }); } },
    groan: function () { if (!AC) return; if (play(BUF.aww, 0.5, { rate: rnd(0.96, 1.04), wet: 0.35 })) return; for (var v = 0; v < 6; v++) { var f = 150 + Math.random() * 90; tone(f, f * 0.72, 1.1, 0.04, 'sawtooth', { bp: 600 + Math.random() * 300, q: 3, at: Math.random() * 0.12, atk: 0.12, wet: 0.5 }); } noise(1, 600, 0.05, 'bandpass', { atk: 0.15 }); },
    ooh: function () { if (!AC) return; if (play(BUF.ooh, 0.5, { rate: rnd(0.96, 1.04), wet: 0.35 })) return; for (var v = 0; v < 6; v++) { var f = 180 + Math.random() * 120; tone(f, f * 1.25, 0.9, 0.035, 'sawtooth', { bp: 500 + Math.random() * 250, q: 3, at: Math.random() * 0.1, atk: 0.15, wet: 0.5 }); } },
    stinger: function (big) { if (!AC) return; var n = big ? [523, 659, 784, 1046] : [659, 988]; n.forEach(function (f, i) { tone(f, f, 0.5, 0.07, 'triangle', { at: i * 0.07, wet: 0.6 }); }); },
    // the returning booster's double sonic boom: two sharp cracks with a deep thud under each, rolling away over the water
    boom: function (lv) { if (!AC || !gate('boom', 4000)) return; [0, 0.24].forEach(function (at, i) { var k = lv * (i ? 0.66 : 0.78); noise(0.09, 2600, 0.9 * k, 'lowpass', { at: at, f1: 500, wet: 0.7, atk: 0.002 }); noise(0.5, 420, 1.1 * k, 'lowpass', { at: at, f1: 120, wet: 0.8, atk: 0.004 }); tone(120, 38, 0.45, 0.9 * k, 'sine', { at: at, atk: 0.004 }); tone(260, 90, 0.2, 0.4 * k, 'triangle', { at: at, atk: 0.003 }); }); noise(2.6, 260, 0.3 * lv, 'lowpass', { at: 0.35, f1: 90, atk: 0.2, wet: 0.9 }); },
    // the rocket at Laguna Madre: call every frame with 0..1. A deep roar, a mid layer a phone speaker can play, and crackle. If the calls stop (app put away) it dies out by itself.
    rocket: function (lv) {
      if (!AC || (!rkt && !(lv > 0.003))) return; var t = now();
      if (!rkt) { rkt = AC.createGain(); rkt.gain.value = 0.0001; rkt.connect(master); var w = AC.createGain(); w.gain.value = 0.35; rkt.connect(w); w.connect(verb);
        [['lowpass', 110, 0.7, 1.5, 0], ['bandpass', 330, 0.6, 0.85, 0], ['bandpass', 1500, 0.7, 0.3, 1]].forEach(function (d) { var s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = noiseBuf(); s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.3; f.type = d[0]; f.frequency.value = d[1]; f.Q.value = d[2]; g.gain.value = d[3]; s.connect(f); f.connect(g);
          if (d[4]) { var m = AC.createBufferSource(), mb = AC.createBuffer(1, AC.sampleRate * 3, AC.sampleRate), x = mb.getChannelData(0), v = 0; for (var i = 0; i < x.length; i++) { if (Math.random() < 38 / AC.sampleRate) v = 0.4 + Math.random() * 1.6; v *= 0.9994; x[i] = v; } m.buffer = mb; m.loop = true; var c = AC.createGain(); c.gain.value = 0.12; m.connect(c.gain); g.connect(c); c.connect(rkt); m.start(); } else g.connect(rkt); // the crackle: random pops on the top layer
          s.start(0, Math.random()); }); }
      var p = rkt.gain; p.cancelScheduledValues(t); p.setTargetAtTime(Math.max(0.0001, lv * 0.75), t, 0.12); p.setTargetAtTime(0.0001, t + 0.7, 0.25);
    },
    click: function () { if (!AC) return; tone(900, 1300, 0.04, 0.06, 'triangle'); },
    tick: function () { if (!AC || !gate('tick', 40)) return; tone(1600, 1600, 0.02, 0.03, 'square', { bp: 1600 }); },
    ready: function () { return ['driver', 'iron', 'wedge', 'putter', 'cupB', 'ap1', 'ap2', 'ap3', 'aww', 'ooh'].filter(function (k) { return !!BUF[k]; }).length; },
    swingBack: function () { if (!AC || !gate('sb', 300)) return; noise(0.4, 300, 0.03, 'bandpass', { f1: 700, atk: 0.2 }); }
  };
  window.SFX = S;
})();
