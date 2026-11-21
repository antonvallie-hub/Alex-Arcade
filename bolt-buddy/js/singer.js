'use strict';
// Plays a songs.js plan with WebAudio (needs audio.js: AC, sfxG). Bright bell-ish lead + soft bass pulse + shaker so it never sounds nursery-cheap.
// SING.play(plan, {song, onNote(ev, step), onStep(step), onEnd()}) -> {stop()}; SING.now() = position in seconds while playing (for the bouncing highlight).
const SING = (() => {
  let cur = null;
  // instrument palette: [osc1 type, osc2 type, osc2 ratio, osc2 level, attack, decay seconds, sustain keep (0..1), vibrato Hz/depth]
  const INST = { sub: ['sine', 'sine', 2, .04, .012, 1, .85], glock: ['sine', 'sine', 4, .4, .004, .5, .1], toypiano: ['square', 'triangle', 3, .15, .004, .35, .1], musicbox: ['sine', 'sine', 5.04, .3, .003, .7, .05], uke: ['triangle', 'sawtooth', 2, .12, .004, .3, .15],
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
  // ---- hip-hop kit (all synthesized): 808 sub (sine + pitch glide + soft saturation), boom-bap kick, snare/clap (noise + body), swung hats + rolls, riser/drop
  let SAT = null; const sat = () => SAT || (SAT = (() => { const c = new Float32Array(257); for (let i = 0; i < 257; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); } return c; })());
  function e808(out, t, dur, f, vol) {
    const o = AC.createOscillator(), g = AC.createGain(), ws = AC.createWaveShaper(); ws.curve = sat(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 2.2, t); o.frequency.exponentialRampToValueAtTime(f, t + .07); o.frequency.exponentialRampToValueAtTime(f * .94, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(vol * .5, t + dur * .6); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(ws); ws.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .02);
  }
  function kick(out, t, vol) {
    const o = AC.createOscillator(), g = AC.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(48, t + .09);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .26); o.connect(g); g.connect(out); o.start(t); o.stop(t + .28);
    const c = AC.createOscillator(), cg = AC.createGain(); c.type = 'square'; c.frequency.value = 900; cg.gain.setValueAtTime(vol * .12, t); cg.gain.exponentialRampToValueAtTime(.001, t + .012); c.connect(cg); cg.connect(out); c.start(t); c.stop(t + .02);
  }
  function snare(out, t, vol, clap) {
    const s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = clap ? 1500 : 2600; f.Q.value = .8; const g = AC.createGain();
    if (clap) { [0, .011, .022].forEach(d => g.gain.setValueAtTime(vol, t + d)); g.gain.setValueAtTime(vol, t + .03); } else g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(.001, t + (clap ? .16 : .18)); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + .2);
    if (!clap) { const o = AC.createOscillator(), og = AC.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(150, t + .08); og.gain.setValueAtTime(vol * .6, t); og.gain.exponentialRampToValueAtTime(.001, t + .1); o.connect(og); og.connect(out); o.start(t); o.stop(t + .12); }
  }
  function hat(out, t, v, open) {
    const s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500; const g = AC.createGain();
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + (open ? .16 : .035)); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + (open ? .18 : .05));
  }
  function riser(out, t, dur, vol) {
    const s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur); const g = AC.createGain();
    g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * .95); g.gain.linearRampToValueAtTime(0, t + dur); s.connect(f); f.connect(g); g.connect(out); s.start(t, 0); s.stop(t + dur + .02);
    const o = AC.createOscillator(), og = AC.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(1600, t + dur); og.gain.setValueAtTime(.001, t); og.gain.exponentialRampToValueAtTime(vol * .25, t + dur * .95); og.gain.linearRampToValueAtTime(0, t + dur); o.connect(og); og.connect(out); o.start(t); o.stop(t + dur + .02);
  }
  // groove for one song: boom-bap (kick 1 & the "and" of 3, snare/clap on 2 & 4), swung 16th hats, hat roll fills, optional drop (riser bar, silent last beat, big 808 + crash)
  function hiphop(out, t0, spb, beats, nBars, C, rootHz) {
    const sx = spb / 4, hh = C.hip === 'hybrid' ? .6 : 1, dropBar = C.drop ? Math.max(2, Math.round(nBars * .5)) : -1; let f0 = rootHz; while (f0 > 100) f0 /= 2; while (f0 < 45) f0 *= 2;
    for (let bar = 0; bar < nBars; bar++) {
      const tb = t0 + bar * beats * spb, pre = bar === dropBar - 1, silent = (s) => pre && s >= (beats - 1) * 4;
      if (pre) riser(out, tb, beats * spb, .22);
      if (bar === dropBar) { e808(out, tb, spb * 2, f0, .75); kick(out, tb, .9); snare(out, tb, .35, true); hat(out, tb, .2, true); }
      for (let s = 0; s < beats * 4; s++) {
        if (silent(s)) continue; const sw = (s % 2 ? sx * .32 * (C.feel === 'swing' || C.hip === 'hybrid' ? 1.4 : 1) : 0), t = tb + s * sx + sw, strong = s % 4 === 0;
        const kk = s === 0 || (beats === 4 ? s === 10 || (bar % 2 && s === 7) : s === 7), sn = beats === 4 ? s === 4 || s === 12 : s === 4;
        if (kk && bar !== dropBar) { kick(out, t, .55 * hh + .25); e808(out, t, kk && s === 0 ? spb * 1.6 : spb * .9, s === 10 || s === 7 ? f0 * 1.5 : f0, .5); }
        if (sn) { snare(out, t, .32, (bar % 2) === 0 && C.hip !== 'hybrid'); if (bar % 2) snare(out, t, .16, true); }
        hat(out, t, strong ? .09 : .045, s === beats * 4 - 2 && bar % 4 === 3);
        if (s >= beats * 4 - 4 && s % 1 === 0 && bar % 4 === 3 && !pre) { const d = s - (beats * 4 - 4); if (d >= 2) hat(out, t + sx / 2, .05 + d * .015, false); } // hat roll: doubled 32nds into the bar line
      }
    }
  }
  // modern kid-pop layer for every non-hip-hop song: layered kick+clap, sub, sidechain-pumped power-chord pad, off-beat hats, bright pluck arp, chop blips, fills + risers into sections
  function pop(out, t0, spb, beats, nBars, C, rootHz, pad, mix) {
    const sx = spb / 4, f0 = rootHz, ch = [1, 1.5, 2, 3], lofi = mix === 'lofi';
    const pan = (x) => { if (!AC.createStereoPanner) return out; const p = AC.createStereoPanner(); p.pan.value = x; p.connect(out); return p; };
    const L = pan(-.35), R = pan(.35);
    const duck = (t, depth) => { pad.gain.setValueAtTime(depth, t); pad.gain.linearRampToValueAtTime(1, t + spb * .55); };
    for (let bar = 0; bar < nBars; bar++) {
      const tb = t0 + bar * beats * spb, last = bar % 4 === 3, first = bar % 4 === 0 && bar > 0, ci = Math.floor(bar / 2) % 2;
      const root = ci ? f0 * 1.335 : f0; // alternate I - IV
      if (bar % 2 === 0 || bar === 0) ch.forEach((m, j) => { const o = AC.createOscillator(), g = AC.createGain(), fl = AC.createBiquadFilter(); o.type = lofi ? 'triangle' : 'sawtooth'; o.frequency.value = root * m * 2 * (j % 2 ? 1.004 : .996); fl.type = 'lowpass'; fl.frequency.value = lofi ? 700 : 1500; g.gain.setValueAtTime(0, tb); g.gain.linearRampToValueAtTime(lofi ? .05 : .035, tb + .06); g.gain.linearRampToValueAtTime(0, tb + beats * spb * 2); o.connect(fl); fl.connect(g); g.connect(pad); o.start(tb); o.stop(tb + beats * spb * 2 + .05); });
      if (lofi) { // soft rim on 2 + brushed hat + vinyl crackle, no kick
        const t2 = tb + spb; snare(out, t2, .05, true); for (let i = 0; i < beats * 2; i++) hat(out, tb + i * spb / 2 + (i % 2 ? sx * .4 : 0), .018, false);
        for (let i = 0; i < 9; i++) shaker(out, tb + Math.random() * beats * spb, .012);
        continue;
      }
      if (first) { hat(out, tb, .22, true); snare(out, tb, .12, true); } // crash into the new section
      if (last) riser(out, tb, beats * spb, .1);
      for (let s = 0; s < beats * 4; s += 1) {
        const t = tb + s * sx + (s % 2 && /swing|bounce/.test(C.feel) ? sx * .3 : 0), d = s % 4 === 0 ? s / 4 : -1, k = beats === 4 ? (s === 0 || s === 8 || (bar % 2 && s === 6) || (s === 10 && bar % 2 === 0)) : (s === 0 || (bar % 2 && s === 7));
        const cl = beats === 4 ? (s === 4 || s === 12) : (s === 4 || (beats === 3 && s === 8 && !(last)));
        if (k) { kick(out, t, .5); kick(out, t, .18); e808(out, t, spb * .5, f0 * 2 > 100 ? f0 : f0 * 2, .3); duck(t, .25); }
        if (cl && !(last && s >= beats * 4 - 4)) { snare(out, t, .2, true); snare(out, t + .004, .1, false); }
        if (s % 2 === 0) hat(out, t + (s % 4 === 2 ? 0 : 0), s % 4 === 2 ? .06 : .03, s === beats * 4 - 2 && bar % 2 === 1);
        if (s % 2 === 0) { const arp = [2, 3, 4, 3][(s / 2 | 0) % 4] * root * 2, pn = ((s / 2 | 0) % 2) ? R : L; note(pn, t, spb * .22, arp, .045, 'pluck'); }
        if (last && s >= beats * 4 - 6 && s % 2 === 0) snare(out, t, .06 + (s - (beats * 4 - 6)) * .03, false); // snare-roll fill
        if (beats === 4 && bar % 2 === 1 && s === 13) note(R, t, .09, root * 8, .05, 'chime'), note(L, t + sx * .5, .07, root * 12, .035, 'chime'); // vocal-chop style blips
      }
      note(out, tb, spb * (beats * .9), f0, .2, 'sub'); if (beats === 4 && bar % 2) note(out, tb + spb * 2.5, spb * .4, f0 * 1.5, .14, 'sub');
    }
  }
  function play(plan, o) {
    o = o || {}; if (!AC || !sfxG) { o.onEnd && o.onEnd(); return { stop() {} }; }
    SING.stop(); const out = AC.createGain(); out.gain.value = .7; const glue = AC.createDynamicsCompressor(); glue.threshold.value = -24; glue.knee.value = 12; glue.ratio.value = 3; glue.attack.value = .012; glue.release.value = .14; const lim = AC.createDynamicsCompressor(); lim.threshold.value = -16; lim.knee.value = 8; lim.ratio.value = 6; lim.attack.value = .003; lim.release.value = .15; const trim = AC.createGain(); trim.gain.value = .65; out.connect(glue); glue.connect(lim); lim.connect(trim); trim.connect(sfxG);
    let rev = null; try { const n = Math.floor(AC.sampleRate * 1.1), ib = AC.createBuffer(2, n, AC.sampleRate); for (let c = 0; c < 2; c++) { const d = ib.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); } rev = AC.createConvolver(); rev.buffer = ib; const rg = AC.createGain(); rg.gain.value = .22; rev.connect(rg); rg.connect(glue); } catch (e) { rev = null; }
    const pad = AC.createGain(); pad.gain.value = 1; pad.connect(out); if (rev) pad.connect(rev);
    const lead = AC.createGain(); lead.gain.value = 1; lead.connect(out); if (rev) lead.connect(rev); try { const dl = AC.createDelay(1), fb = AC.createGain(), dp = AC.createStereoPanner(); dl.delayTime.value = 60 / (o.song ? o.song.bpm : 100) * .75; fb.gain.value = .28; dp.pan.value = .55; lead.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(dp); dp.connect(out); } catch (e) {}
    const t0 = AC.currentTime + .25, song = o.song, spb = 60 / song.bpm * (o.learn ? 1.6 : 1), timers = [];
    const root = song.phrases[0].notes[0][0], C = song.card || { inst: ['bells', 'pluck', 'shaker'], feel: 'straight', meter: '4/4', shift: 0 }, k = Math.pow(2, (C.shift || 0) / 12);
    for (const st of plan.steps) {
      if (st.who === 'bolt') for (const e of st.events) if (e.hz) note(lead, t0 + e.t, e.dur, e.hz, .22, C.inst[0]);
      timers.push([st.from, () => o.onStep && o.onStep(st)]);
      for (const e of st.events) timers.push([e.t, () => o.onNote && o.onNote(e, st)]);
    }
    const perc = C.inst[2], sw = /swing|bounce/.test(C.feel) ? .3 * .5 * spb : 0, rootHz = SONGS.hz(root.replace(/\d/, '2')) * k;
    if (C.hip) hiphop(out, t0, spb, song.beats, Math.floor(plan.total / spb / song.beats), C, rootHz);
    else if (C.modern !== false) pop(out, t0, spb, song.beats, Math.floor(plan.total / spb / song.beats), C, rootHz, pad, song.id === 'breathe' ? 'lofi' : 'pop');
    else for (let b = 0, n = Math.floor(plan.total / spb); b < n; b++) {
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
