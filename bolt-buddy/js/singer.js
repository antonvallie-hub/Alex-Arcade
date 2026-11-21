'use strict';
// Plays a songs.js plan with WebAudio (needs audio.js: AC, sfxG). Bright bell-ish lead + soft bass pulse + shaker so it never sounds nursery-cheap.
// SING.play(plan, {song, onNote(ev, step), onStep(step), onEnd()}) -> {stop()}; SING.now() = position in seconds while playing (for the bouncing highlight).
const SING = (() => {
  let cur = null;
  function note(out, t, dur, f, vol) {
    const o1 = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain();
    o1.type = 'triangle'; o2.type = 'sine'; o1.frequency.value = f; o2.frequency.value = f * 2;
    const g2 = AC.createGain(); g2.gain.value = .25; o2.connect(g2); g2.connect(g); o1.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(Math.max(.0008, vol * .35), t + Math.min(dur, .5)); g.gain.linearRampToValueAtTime(0, t + dur + .08);
    o1.start(t); o2.start(t); o1.stop(t + dur + .1); o2.stop(t + dur + .1);
  }
  function shaker(out, t) {
    const s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6000; const g = AC.createGain();
    g.gain.setValueAtTime(.05, t); g.gain.exponentialRampToValueAtTime(.001, t + .07); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + .09);
  }
  function play(plan, o) {
    o = o || {}; if (!AC || !sfxG) { o.onEnd && o.onEnd(); return { stop() {} }; }
    SING.stop(); const out = AC.createGain(); out.gain.value = .9; out.connect(sfxG);
    const t0 = AC.currentTime + .25, song = o.song, spb = 60 / song.bpm * (o.learn ? 1.6 : 1), timers = [];
    const root = song.phrases[0].notes[0][0];
    for (const st of plan.steps) {
      if (st.who === 'bolt') for (const e of st.events) if (e.hz) note(out, t0 + e.t, e.dur, e.hz, .22);
      timers.push([st.from, () => o.onStep && o.onStep(st)]);
      for (const e of st.events) timers.push([e.t, () => o.onNote && o.onNote(e, st)]);
    }
    for (let b = 0, n = Math.floor(plan.total / spb); b < n; b++) { shaker(out, t0 + b * spb + spb / 2); if (b % song.beats === 0) note(out, t0 + b * spb, spb * .8, SONGS.hz(root.replace(/\d/, '2')), .16); }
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
