'use strict';
// Plays a songs.js plan with WebAudio (needs audio.js: AC, sfxG). Bright bell-ish lead + soft bass pulse + shaker so it never sounds nursery-cheap.
// SING.play(plan, {song, onNote(ev, step), onStep(step), onEnd()}) -> {stop()}; SING.now() = position in seconds while playing (for the bouncing highlight).
const SING = (() => {
  let cur = null;
  // instrument palette: [osc1 type, osc2 type, osc2 ratio, osc2 level, attack, decay seconds, sustain keep (0..1), vibrato Hz/depth]
  const INST = { glock: ['sine', 'sine', 4, .4, .004, .5, .1], toypiano: ['square', 'triangle', 3, .15, .004, .35, .1], musicbox: ['sine', 'sine', 5.04, .3, .003, .7, .05], uke: ['triangle', 'sawtooth', 2, .12, .004, .3, .15],
    steel: ['sine', 'triangle', 2.76, .5, .006, .45, .2], banjo: ['sawtooth', 'square', 2, .1, .002, .22, .05], whistle: ['sine', 'sine', 2, .06, .05, 1, .9, 5, .012], kazoo: ['sawtooth', 'square', 2, .3, .02, 1, .8, 6, .02],
    bells: ['sine', 'sine', 3.5, .45, .003, .8, .2], marimba: ['sine', 'sine', 4, .2, .003, .28, .05], pad: ['triangle', 'sine', 2, .2, .15, 1, .8], pluck: ['triangle', 'sine', 2, .1, .003, .25, .1], chime: ['sine', 'sine', 2.4, .3, .004, .9, .1], synth: ['square', 'sawtooth', 1.005, .3, .02, .6, .5] };
  function note(out, t, dur, f, vol, inst) {
    const P = INST[inst] || ['triangle', 'sine', 2, .25, .012, .5, .35]; const o1 = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain();
    o1.type = P[0]; o2.type = P[1]; o1.frequency.value = f; o2.frequency.value = f * P[2];
    if (P[7]) { const lf = AC.createOscillator(), lg = AC.createGain(); lf.frequency.value = P[7]; lg.gain.value = f * P[8]; lf.connect(lg); lg.connect(o1.frequency); lf.start(t); lf.stop(t + dur + .1); }
    const g2 = AC.createGain(); g2.gain.value = P[3]; o2.connect(g2); g2.connect(g); o1.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (P[3] > .4 ? .8 : 1), t + P[4]); g.gain.exponentialRampToValueAtTime(Math.max(.0008, vol * P[6]), t + Math.min(dur, P[5])); g.gain.linearRampToValueAtTime(0, t + dur + .08);
    o1.start(t); o2.start(t); o1.stop(t + dur + .1); o2.stop(t + dur + .1);
  }
  function shaker(out, t, v) {
    const s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6000; const g = AC.createGain();
    g.gain.setValueAtTime(v || .05, t); g.gain.exponentialRampToValueAtTime(.001, t + .07); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + .09);
  }
  function play(plan, o) {
    o = o || {}; if (!AC || !sfxG) { o.onEnd && o.onEnd(); return { stop() {} }; }
    SING.stop(); const out = AC.createGain(); out.gain.value = .9; out.connect(sfxG);
    const t0 = AC.currentTime + .25, song = o.song, spb = 60 / song.bpm * (o.learn ? 1.6 : 1), timers = [];
    const root = song.phrases[0].notes[0][0], C = song.card || { inst: ['bells', 'pluck', 'shaker'], feel: 'straight', meter: '4/4', shift: 0 }, k = Math.pow(2, (C.shift || 0) / 12);
    for (const st of plan.steps) {
      if (st.who === 'bolt') for (const e of st.events) if (e.hz) note(out, t0 + e.t, e.dur, e.hz, .22, C.inst[0]);
      timers.push([st.from, () => o.onStep && o.onStep(st)]);
      for (const e of st.events) timers.push([e.t, () => o.onNote && o.onNote(e, st)]);
    }
    const perc = C.inst[2], sw = /swing|bounce/.test(C.feel) ? .3 * .5 * spb : 0, rootHz = SONGS.hz(root.replace(/\d/, '2')) * k;
    for (let b = 0, n = Math.floor(plan.total / spb); b < n; b++) {
      const bar = b % song.beats === 0, tt = t0 + b * spb;
      if (perc !== 'none') { // percussion by instrument; march = snare on the beat, shaker/drip on the off-beat
        if (perc === 'snare') shaker(out, tt + (b % 2 ? 0 : 0), b % 2 ? .06 : .09); else if (perc === 'drip') { if (b % 3 === 1 || b % 3 === 2) note(out, tt + sw, .1, 1400 + (b % 3) * 300, .05, 'chime'); } else if (perc === 'sleighbells') { shaker(out, tt, .08); shaker(out, tt + spb / 2 + sw, .05); } else shaker(out, tt + spb / 2 + sw, .05);
      }
      if (C.inst[1] !== 'none' && (bar || (C.feel === 'waltz' && b % 3 > 0 && C.inst[1] === 'pluck') || (C.feel === 'march' && b % 2 === 0)))
        note(out, tt, spb * (C.feel === 'float' ? 3 : .8), bar ? rootHz : rootHz * 1.5, .15, C.inst[1]);
    }
    const h = { stop() { clearInterval(iv); try { out.gain.cancelScheduledValues(AC.currentTime); out.gain.setTargetAtTime(0, AC.currentTime, .05); } catch (e) {} if (cur === h) cur = null; }, t0 };
    const fired = new Set(); const iv = setInterval(() => {
      const p = AC.currentTime - t0;
      timers.forEach((x, i) => { if (!fired.has(i) && p >= x[0]) { fired.add(i); x[1](); } });
      if (p >= plan.total + .3) { h.stop(); o.onEnd && o.onEnd(); }
    }, 40);
    cur = h; return h;
  }
  return { play, stop() { if (cur) cur.stop(); }, now() { return cur && AC ? AC.currentTime - cur.t0 : -1; } };
})();
if (typeof window !== 'undefined') window.SING = SING;
