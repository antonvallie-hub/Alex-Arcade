'use strict';
// Bolt Buddy audio: WebAudio master bus, synthesized UI sounds, voice clips (narrator + Bolt + Jelly King), AAA music loops.
let AC = null, voxAn = null, sfxUntil = 0, master = null, musG = null, musDuckG = null, sfxG = null, voxG = null, M = null, muted = false;
const MUSIC = { // loop points from /workspace/work/music-aaa/ship_bolt.py (music.json)
  space: { url: 'music/bolt-space-aaa.mp3', loopStart: 7.741927, loopEnd: 61.935488 },
  gobble: { url: 'music/bolt-gobble-aaa.mp3', loopStart: 4.210522, loopEnd: 37.894739 },
  boss: { url: 'music/bolt-boss-aaa.mp3', loopStart: 3.428571, loopEnd: 30.857143 },
};
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const comp = AC.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .2;
  master = AC.createGain(); master.gain.value = .9; master.connect(comp); comp.connect(AC.destination);
  // music chain: track -> musG (scene level x parent setting) -> musDuckG (talk-screen ducking) -> master
  musDuckG = AC.createGain(); musDuckG.gain.value = 1; musDuckG.connect(master);
  musG = AC.createGain(); musG.gain.value = musLevel(musScene()); musG.connect(musDuckG); MZ.lv = musG.gain.value;
  sfxG = AC.createGain(); sfxG.gain.value = .7; sfxG.connect(master);
  voxG = AC.createGain(); voxG.gain.value = 1.0; voxG.connect(master);
  voxAn = AC.createAnalyser(); voxAn.fftSize = 512; voxAn.smoothingTimeConstant = .2; voxG.connect(voxAn); // mouth sync
  M = AAAMusic.create(AC, musG, { tracks: MUSIC });
  if (wantMusic) M.play(wantMusic, { fade: 1 });
}
let wantMusic = null;
// ===== music levels (v2.1: quieter so Bolt and the child can hear each other) =====
// gains are linear on the music bus (the v2.0 levels were: everywhere .55 (-5.2 dB), talk screen with mic on .14 (-17.1 dB), voice duck x.35).
// Parent corner "Music volume": off / low (default) / medium.
const MUS_LV = { off: { base: 0, game: 0, talk: 0 }, low: { base: .30, game: .30, talk: .03 }, medium: { base: .42, game: .42, talk: .06 } };
// talk-screen ducking on top of the talk bed: bed when no one is talking / mic off, quieter while the mic is open,
// near-silent while the child is talking, under Bolt's voice while he speaks
const MUS_DUCK = { bed: 1, listen: .3, hear: .08, bolt: .5 };
const MZ = { scene: 'base', duck: 'bed', lv: 0, dk: 1, log: [] };   // current targets (read by tests / debug)
const GAME_SCR = { gobble: 1, rocket: 1, hero: 1 };
function musSetting() { const v = (typeof SV !== 'undefined' && SV.music) || 'low'; return MUS_LV[v] ? v : 'low'; }
function musScene() { const s = typeof scr !== 'undefined' ? scr : 'title'; return s === 'talk' ? 'talk' : GAME_SCR[s] ? 'game' : 'base'; }
function musLevel(scene) { return MUS_LV[musSetting()][scene]; }
const toDb = g => g > 0 ? +(20 * Math.log10(g)).toFixed(1) : -120;
// called every frame: scene level follows the screen + setting; duck follows who is talking. Changes ramp smoothly:
// ducking down is quick (the child's first word), coming back up is slow and gentle (a fade, never a jump the mic could mistake for a voice)
function musicTick(duck) {
  if (!AC || !musG) return;
  const scene = musScene(), lv = musLevel(scene), dk = MUS_DUCK[duck] != null ? MUS_DUCK[duck] : 1, t = AC.currentTime;
  if (lv !== MZ.lv) { musG.gain.setTargetAtTime(lv, t, scene === MZ.scene ? .25 : .5); MZ.lv = lv; }
  MZ.scene = scene;
  if (dk !== MZ.dk) {
    const down = dk < MZ.dk; musDuckG.gain.cancelScheduledValues(t); musDuckG.gain.setValueAtTime(musDuckG.gain.value, t);
    musDuckG.gain.setTargetAtTime(dk, t, down ? (duck === 'hear' ? .04 : .12) : (duck === 'bed' ? .8 : .5));
    MZ.dk = dk; MZ.duck = duck; MZ.log.push([Math.round(now()), duck]); if (MZ.log.length > 60) MZ.log.shift();
  }
}
function musicInfo() { return { setting: musSetting(), scene: MZ.scene, duck: MZ.duck, target: +(MZ.lv * MZ.dk).toFixed(4), targetDb: toDb(MZ.lv * MZ.dk), scene_gain: musG ? +musG.gain.value.toFixed(4) : null, duck_gain: musDuckG ? +musDuckG.gain.value.toFixed(4) : null, now_gain: musG ? +(musG.gain.value * musDuckG.gain.value).toFixed(4) : null, now_db: musG ? toDb(musG.gain.value * musDuckG.gain.value) : null, log: MZ.log.slice(-20) }; }
// Anton 02:09: NO background music. Music plays ONLY while Bolt sings or dances: music(name, {song:true}) (dance party). Every other call is ignored.
function music(name, o) { if (name && !(o && (o.song || o.dance))) name = null; wantMusic = name; if (M) { if (name) M.play(name, { fade: 1.2 }); else M.stop(1); } }
let NB = null;
function noiseBuf() { if (NB) return NB; const b = AC.createBuffer(1, AC.sampleRate * 1.5, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return NB = b; }
function tone(type, f0, f1, dur, vol, t0, dest) {
  const t = AC.currentTime + (t0 || 0), o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(dest || sfxG); o.start(t); o.stop(t + dur + .05);
}
function noise(dur, vol, ft, f0, f1, q, t0) {
  const t = AC.currentTime + (t0 || 0), s = AC.createBufferSource(); s.buffer = noiseBuf(); const f = AC.createBiquadFilter(); f.type = ft; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = q || 1;
  const g = AC.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f); f.connect(g); g.connect(sfxG); s.start(t, Math.random()); s.stop(t + dur + .05);
}
let combo = 0, comboT = 0;
// how long each synth sound rings (ms) - the mic ignores everything until it is over, so Bolt never hears his own beeps
const SFX_MS = { yay: 1700, powerup: 1500, slowmo: 1300, fanfare: 1800, levelup: 1300, snore: 1200, rainbow: 700, grow: 800, whoosh: 700, hum: 1400, giggle: 700 };
function sfx(n, a) {
  if (!AC || muted) return;
  sfxUntil = Math.max(sfxUntil, now() + (SFX_MS[n] || 450));
  try {
    switch (n) {
      case 'click': tone('triangle', 520, 1100, .1, .16); break;
      case 'pop': noise(.1, .25, 'highpass', 1500, 0, 1); tone('sine', 500, 1300, .09, .2); break;
      case 'boing': tone('sine', 180, 520, .16, .26); tone('sine', 520, 260, .22, .14, .14); break;
      case 'chomp': { const p = a || 0; tone('square', 140 + p * 18, 70, .12, .12); tone('sine', 380 * Math.pow(1.06, p), 760 * Math.pow(1.06, p), .1, .2, .03); noise(.08, .15, 'lowpass', 1600, 400, 1); break; }
      case 'gulp': tone('sine', 300, 80, .3, .35); tone('triangle', 900, 200, .25, .12, .05); break;
      case 'grow': [392, 523, 659, 784, 1046].forEach((f, i) => tone('square', f, 0, .16, .06, i * .06)); tone('sine', 120, 260, .6, .3); noise(.6, .25, 'bandpass', 400, 3000, 2); break;
      case 'sparkle': [1568, 2093, 2637, 3136].forEach((f, i) => tone('sine', f, 0, .25, .07, i * .05)); break;
      case 'star': tone('triangle', 880, 1760, .2, .13); tone('sine', 1760, 2640, .25, .07, .07); break;
      case 'whoosh': noise(.6, .35, 'bandpass', 300, 2600, 2); break;
      case 'bonk': tone('sine', 220, 60, .35, .55); noise(.25, .45, 'lowpass', 2500, 200, 1); tone('square', 900, 300, .08, .08); break;
      case 'wobble': { const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(), l = AC.createOscillator(), lg = AC.createGain(); o.type = 'sine'; o.frequency.value = 200; l.frequency.value = 9; lg.gain.value = 60; l.connect(lg); lg.connect(o.frequency); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.3, t + .03); g.gain.exponentialRampToValueAtTime(.0001, t + .6); o.connect(g); g.connect(sfxG); o.start(t); l.start(t); o.stop(t + .65); l.stop(t + .65); break; }
      case 'powerup': tone('sawtooth', 110, 880, 1.2, .12); tone('square', 220, 1760, 1.2, .05); noise(1.3, .3, 'bandpass', 200, 6000, 3); [523, 659, 784, 1046, 1318].forEach((f, i) => tone('triangle', f, 0, .3, .08, .9 + i * .07)); break;
      case 'slowmo': tone('sawtooth', 400, 60, 1.2, .12); noise(1.2, .3, 'lowpass', 3000, 150, 1); break;
      case 'hit': tone('sine', 160, 40, .5, .6); noise(.5, .5, 'lowpass', 4000, 150, 1); break;
      case 'chirp': tone('square', 880, 0, .07, .07); tone('square', 1320, 0, .09, .07, .08); tone('square', 990, 0, .1, .06, .18); break;
      case 'listen': tone('sine', 660, 0, .12, .18); tone('sine', 990, 0, .2, .16, .09); break;
      case 'listenEnd': tone('sine', 990, 0, .1, .14); tone('sine', 660, 0, .18, .14, .08); break;
      case 'think': [700, 900, 760, 1000].forEach((f, i) => tone('square', f, 0, .06, .04, i * .09)); break;
      case 'snore': tone('sawtooth', 70, 55, 1.1, .05); noise(1.1, .06, 'lowpass', 500, 300, 1); break;
      case 'thrust': noise(.25, .12, 'lowpass', 900, 600, 1); break;
      case 'land': tone('sine', 140, 40, .4, .5); noise(.4, .35, 'lowpass', 1200, 150, 1); break;
      case 'fanfare': [[523, 0], [659, .12], [784, .24], [1046, .36], [784, .6], [1046, .72]].forEach(([f, t]) => { tone('square', f, 0, .22, .07, t); tone('sawtooth', f / 2, 0, .22, .05, t); }); tone('triangle', 1318, 0, .9, .1, .84); break;
      case 'levelup': [523, 659, 784, 1046, 1318, 1568, 2093].forEach((f, i) => tone('square', f, 0, .22, .06, i * .08)); noise(1, .25, 'highpass', 3000, 0, 1, .5); break;
      case 'coin': tone('square', 1320, 0, .07, .06); tone('square', 1760, 0, .15, .06, .06); break;
      case 'locked': tone('triangle', 300, 200, .15, .12); break;
      case 'yay': for (let k = 0; k < 6; k++) noise(1.2 + Math.random() * .5, .05 + Math.random() * .04, 'bandpass', 600 + k * 280, 700 + k * 300, 3, Math.random() * .2); break;
      case 'note': { const f = pick([523, 587, 659, 784, 880, 1046]); tone('triangle', f, 0, .25, .1); tone('sine', f * 2, 0, .2, .04); break; }
      case 'woof': tone('sawtooth', 300, 180, .14, .12); noise(.14, .12, 'bandpass', 700, 400, 2); break;
      case 'rainbow': [523, 587, 659, 698, 784, 880, 988, 1046].forEach((f, i) => tone('sine', f, 0, .18, .08, i * .05)); break;
      case 'hum': { const ns = pick([[523, 659, 784, 659], [587, 784, 880, 784], [659, 523, 587, 784]]); ns.forEach((f, i) => { tone('sine', f, 0, .28, .05, i * .26); tone('triangle', f * 2, 0, .2, .015, i * .26); }); break; }
      case 'servo': tone('sawtooth', 180 + Math.random() * 60, 260 + Math.random() * 80, .16, .025); break;
      case 'blip': tone('square', 1200 + Math.random() * 600, 0, .05, .04); break;
      case 'squeeze': tone('sine', 300, 600, .25, .12); tone('triangle', 900, 1500, .2, .05, .05); break;
      case 'land2': tone('sine', 110, 45, .22, .28); noise(.12, .12, 'lowpass', 900, 200, 1); break;
      case 'flip': noise(.45, .18, 'bandpass', 500, 2400, 3); tone('sine', 300, 900, .4, .08); break;
      case 'clink': tone('sine', 2200, 1500, .07, .05); tone('triangle', 3300, 2500, .06, .03, .035); tone('sine', 320, 680, .11, .06, .02); tone('sine', 1760, 0, .1, .035, .12); break;   // Bolty's "that's nuts!": little metal clink + boing, kept well under his voice
      case 'honk': tone('square', 330, 300, .25, .1); tone('square', 335, 305, .25, .08); break;
    }
  } catch (e) {}
}

// ===== voice clips =====
const CLIPS = Object.assign({}, CLIPS_BASE, EDITION.clips || {}); // id -> [text, secs]  (shared table + this edition's extra clips)
// name clips: shared clips that say "Bolty" play this edition's own recording when its robot has another name (EDITION.botNameClips[name])
const VFILE = {}; for (const [id, alt] of Object.entries(((EDITION.botNameClips || {})[EDITION.botName || 'Bolty']) || {})) if (CLIPS[id] && CLIPS[alt]) { CLIPS[id] = CLIPS[alt]; VFILE[id] = alt; }
const vBuf = {}, vLoad = {}, vRaw = {}, vUse = []; const VBUF_MAX = 90; // decoded clips kept (LRU); raw mp3 bytes kept for all
let vEnd = 0, vSrc = null, vQ = [], vOnEnd = null; const vlog = []; window.__vlog = vlog;
function vFetch(id) { if (vRaw[id]) return Promise.resolve(vRaw[id]); return fetch('voice/' + (VFILE[id] || id) + '.mp3').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(ab => vRaw[id] = ab); }
function vGet(id) {
  if (vBuf[id]) { const i = vUse.indexOf(id); if (i >= 0) vUse.splice(i, 1); vUse.push(id); return Promise.resolve(vBuf[id]); }
  if (vLoad[id]) return vLoad[id]; if (!AC) return Promise.reject(new Error('no audio'));
  const p = vFetch(id).then(ab => new Promise((res, rej) => { const q = AC.decodeAudioData(ab.slice(0), res, rej); if (q && q.then) q.then(res, rej); })).then(b => {
    vBuf[id] = b; delete vLoad[id]; vUse.push(id);
    while (vUse.length > VBUF_MAX) { const old = vUse.shift(); if (old !== id) delete vBuf[old]; }
    return b;
  });
  p.catch(() => { delete vLoad[id]; }); return vLoad[id] = p;
}
let vPre = false;
// first tap: fetch every clip's bytes (small), decode only the ones Bolt says first; talk.js pre-decodes each pool's next line
function voicePreload() { if (vPre || !AC) return; vPre = true; const q = Object.keys(CLIPS); let i = 0; const nx = () => { if (i < q.length) vFetch(q[i++]).catch(() => {}).then(nx); }; nx(); nx(); nx(); ['n_talk', 'b_hi_1', 'l_tapme', 'l_start_1'].forEach(id => vGet(id).catch(() => {})); }
const voiceBusy = () => now() < vEnd;
let bubble = null, vStartT = 0; // {text, who, t0, until}
const _vd = new Uint8Array(512); let vLevel = 0;
function voiceLevel() { if (TTS.speaking && voiceBusy()) return vLevel = .45 + .35 * Math.abs(Math.sin(now() / 70));   // browser voice cannot be analysed: flap the mouth to a steady rhythm
  if (!voxAn || !voiceBusy()) return vLevel = vLevel * .8; voxAn.getByteTimeDomainData(_vd); let m = 0; for (let i = 0; i < _vd.length; i += 4) m = Math.max(m, Math.abs(_vd[i] - 128)); return vLevel = Math.max(m / 70, vLevel * .75); }
const botBusy = () => voiceBusy() || now() < sfxUntil;
// say(id, {who, interrupt, onEnd}) - plays a clip, shows a speech bubble, ducks music
function say(id, o) {
  o = o || {}; if (Array.isArray(id)) return sayLine(id, o); if (id && id[0] === '@') return sayNamed(id, o);   // '@N:<clip>' = the child's name (browser voice) + a pre-recorded clip
  if (!CLIPS[id]) return;
  const who = o.who || (id[0] === 'n' ? 'n' : id[0] === 'j' ? 'j' : 'b');
  if (!o.interrupt && voiceBusy()) { if (o.queue !== false) vQ.push([id, o]); return; }
  const t0 = o.inLine && bubble && bubble.tok === lineTok ? bubble.t0 : now();   // inside a spoken line the bubble stays up (no re-pop per part)
  if (o.inLine) stopClip(); else stopVoice();
  vlog.push(id);
  const secs = CLIPS[id][1];
  vEnd = now() + secs * 1000 + 120; bubble = { text: o.text || CLIPS[id][0], who, t0, until: vEnd + 500, tok: lineTok };
  if (o.onEnd) vOnEnd = o.onEnd; else vOnEnd = null;
  if (M && (typeof scr === 'undefined' || scr !== 'talk')) M.duckFor(secs + .2);   // the talk screen has its own ducking (musicTick)
  if (!AC || muted) return;
  vGet(id).then(b => {
    if (!vlog.length || vlog[vlog.length - 1] !== id) return;
    const s = AC.createBufferSource(); s.buffer = b; const g = AC.createGain(); g.gain.value = 1; s.connect(g); g.connect(voxG); s.start(); vSrc = s;
    vEnd = now() + b.duration * 1000 + 80; if (bubble) bubble.until = vEnd + 500; vStartT = now(); (window.__vlogT = window.__vlogT || []).push([id, vStartT]); if (o.onStart) o.onStart(vStartT);
  }).catch(() => {});
}
function stopClip() { if (vSrc) { try { vSrc.stop(); } catch (e) {} vSrc = null; } vEnd = 0; }
function stopVoice() { lineTok++; TTS.speaking = false; stopClip(); if (TTS.ok) { try { if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel(); } catch (e) {} } }
function voiceTick() {
  if (!voiceBusy()) {
    if (vOnEnd) { const f = vOnEnd; vOnEnd = null; f(); }
    if (vQ.length) { const [id, o] = vQ.shift(); say(id, Object.assign({}, o, { interrupt: true })); }
  }
}
function clearVoiceQ() { vQ.length = 0; }
// name-aware picks: lines with the child's name only once a name is known; "Bolt" lines only when the robot is Bolt
const PRAISE_IDS = ['n_awesome', 'n_amazing', 'n_wayto', 'n_superstar', 'n_hooray', 'n_woohoo', 'n_youdidit'], PRAISE_R = rotor(PRAISE_IDS);
const PRAISE = () => { const c = PRAISE_R(); return kidName() && Math.random() < .6 ? '@N:' + c : c; };   // 'Mia! Awesome!' about 3 times in 5
const hiClip = () => { const e = edClips('hi'); return kidName() ? pick(['@N:b_hi_1', '@N:g_hi_4', '@N:g_hi_5', '@N:b_hi_1', 'b_hi_2'].concat(e, e)) : pick(['b_hi_1', 'b_hi_2', 'b_hi_3']); };
const hiLine = () => { const e = edClips('hi'); return kidName() ? pick(['@N:b_hi_1', '@N:g_hi_4', '@N:g_hi_5'].concat(e, e)) : 'b_hi_3'; };

// ===== saying the child's name =====
// Only a few clips were ever recorded, so the name itself comes from the browser's speechSynthesis, spoken between/before
// the pre-recorded clips ('Mia!' + 'Hello hello! Beep beep!'), pitch/rate matched to Bolt's clips as well as we can.
// No network: only a voice the device reports as local (localService) is used, else TTS counts as unavailable and Bolt says the
// same line without the name - the speech bubble still shows it.
const TTS = { ok: typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined', voice: null, pitch: 1.3, rate: 1, speaking: false };
let lineTok = 0;
function ttsPick() {
  if (!TTS.ok) return; let vs = []; try { vs = speechSynthesis.getVoices() || []; } catch (e) {} if (!vs.length) return;
  const en = vs.filter(v => /^en([-_]|$)/i.test(v.lang || '') && v.localService === true);
  TTS.voice = en.find(v => /^en[-_]US/i.test(v.lang)) || en[0] || null;
  // pace: match Bolt's clips (characters per second of his own lines) against a typical voice (~14 chars/s at rate 1)
  const c = Object.keys(CLIPS).filter(k => k[0] === 'b' && CLIPS[k][1] > .8).map(k => CLIPS[k][0].length / CLIPS[k][1]).sort((a, b) => a - b);
  if (c.length) TTS.rate = clamp(c[c.length >> 1] / 14, .85, 1.15);
}
if (TTS.ok) { ttsPick(); try { speechSynthesis.addEventListener('voiceschanged', ttsPick); } catch (e) {} }
const ttsReady = () => !!(TTS.ok && TTS.voice);
const cleanName = n => String(n || '').replace(/[^\p{L}\p{M}' -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
function namedParts(id) { // '@N:b_hi_1' -> [name, 'b_hi_1'] ; no name set -> just the clip. The name is a recorded clip when this edition has one for it, else the browser voice
  const clip = id.slice(3), nm = cleanName(kidName()), out = []; if (nm) out.push(nameClipPart(nm)); if (CLIPS[clip]) out.push(clip); return out;
}
const nameClipPart = nm => (EDITION.nameClip && CLIPS[EDITION.nameClip] && recordedName()) ? EDITION.nameClip : { say: nm, name: true };
function sayNamed(id, o) { return sayLine(namedParts(id), o); }
// sayLine(parts, o): parts = clip ids and {say: text} (spoken by the browser voice). The bubble shows the whole line either way.
function sayLine(parts, o) {
  o = o || {}; if (!parts.length) return;
  if (!o.interrupt && voiceBusy()) { if (o.queue !== false) vQ.push([parts, o]); return; }
  const text = o.text || parts.map(p => typeof p === 'string' ? (CLIPS[p] || [''])[0] : p.say).filter(Boolean).join(' ');
  const play = parts.filter(p => typeof p === 'string' ? CLIPS[p] : (ttsReady() && !muted && p.say));   // no voice -> the same line without the spoken part
  const who = o.who || 'b';
  if (!play.length) { stopVoice(); lineTok++; const ms = 600 + text.length * 70; vEnd = now() + ms; bubble = { text, who, t0: now(), until: vEnd + 500, tok: lineTok }; vOnEnd = o.onEnd || null; return; }
  stopVoice(); const tok = lineTok; vOnEnd = null;
  const step = i => {
    if (tok !== lineTok) return; const p = play[i], last = i === play.length - 1, end = last ? o.onEnd : () => step(i + 1);
    if (typeof p === 'string') say(p, { interrupt: true, inLine: true, who, text, onEnd: end, onStart: i === 0 ? o.onStart : null });
    else speakTTS(p.say, text, who, end, tok, i === 0 ? o.onStart : null);
  };
  step(0);
}
function speakTTS(word, text, who, onEnd, tok, onStart) {
  const est = 500 + word.length * 110, t0 = bubble && bubble.tok === tok ? bubble.t0 : now();
  stopClip(); vEnd = now() + est + 1500; vOnEnd = onEnd || null; bubble = { text, who, t0, until: vEnd + 1200, tok };
  if (M && (typeof scr === 'undefined' || scr !== 'talk')) M.duckFor(est / 1000 + .5);
  if (!AC || muted) { vEnd = now() + est; return; }
  let done = false; const fin = () => { if (done || tok !== lineTok) return; done = true; TTS.speaking = false; vEnd = now() + 80; if (bubble) bubble.until = vEnd + 500; };
  try {
    const u = new SpeechSynthesisUtterance(word); u.voice = TTS.voice; u.lang = TTS.voice.lang; u.pitch = TTS.pitch; u.rate = TTS.rate; u.volume = 1;
    u.onstart = () => { vStartT = now(); if (onStart) onStart(vStartT); }; u.onend = fin; u.onerror = fin;
    TTS.speaking = true; speechSynthesis.speak(u);
  } catch (e) { vEnd = now() + 50; }
}
