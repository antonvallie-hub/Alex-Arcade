'use strict';
// Bolt Buddy v2 talk screen: hands-free conversation with Bolt.
//   Tap Bolt (or the big talk button) once -> the mic stays open; turn.js finds when the child starts/stops talking; vosk-browser
//   (small English model, GRAMMAR mode over brain.js's word list) runs on this tablet; brain.js picks the intent; Bolt answers
//   with a pre-rendered clip + a move. The mic is ignored while Bolt makes any sound, sleeps after ~20 s of quiet (mic off),
//   and "hold to talk" (v1 behaviour) is still available in the parent corner. Nothing is recorded, stored or sent anywhere.
const WARP = .85;   // vocal-tract warp: vosk is told the sample rate is 0.85x the real one, which slides a child's higher
                    // pitch/formants down toward the adult voices it was trained on (+16% intent matches on synthetic toddler audio)
const GUARD = new Set(['bye', 'sleep']);         // these switch the mic off, so they need a confident final result
const TK = { rig: BotRig(), listenT: 0, fxMode: null, fxT: 0, seen: false, lastKey: null, bolt: { x: 0, y: 0, s: 1 }, conv: false, turn: null, lat: [], heard: [], tint: null, choiceT: 0, hum: 0, pend: [] };
const LS = { on: false, lastText: '' };          // v1 compat (screens.js)
// ---------------- speech engine (vosk) ----------------
const VOSK = { state: 'idle', prog: 0, model: null, err: '', t0: 0, rec: null, recSig: '', failT: 0, tries: 0 };
const MODEL_BYTES = 41204980;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('script ' + src)); document.head.appendChild(s); }); }
// a failed download is retryable (tap Bolt / the mic button again, or re-enter the talk screen), at most once every 4 s
async function voskLoad() {
  if (VOSK.state === 'failed' && now() - VOSK.failT > 4000) { VOSK.state = 'idle'; VOSK.prog = 0; }
  if (VOSK.state !== 'idle') return; VOSK.state = 'loading'; VOSK.t0 = now(); VOSK.tries++;
  try {
    if (typeof Vosk === 'undefined') await loadScript('vosk/vosk.js');
    VOSK.prog = .05;
    const r = await fetch('vosk/model.tar.gz'); if (!r.ok) throw new Error('model HTTP ' + r.status);
    const total = +r.headers.get('content-length') || MODEL_BYTES; let blob;
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader(), parts = []; let got = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; VOSK.prog = .05 + .8 * Math.min(1, got / total); }
      blob = new Blob(parts, { type: 'application/gzip' });
    } else blob = await r.blob();
    VOSK.prog = .88;
    const url = URL.createObjectURL(blob);
    const model = await Promise.race([Vosk.createModel(url, -2), new Promise((_, rej) => setTimeout(() => rej(new Error('model init timeout')), 60000))]);
    VOSK.model = model; VOSK.state = 'ready'; VOSK.prog = 1;
    window.__voskReadyMs = Math.round(now() - VOSK.t0);
    recEnsure(); recWarm();
  } catch (e) { VOSK.state = 'failed'; VOSK.failT = now(); VOSK.prog = 0; VOSK.err = String(e && e.message || e); try { console.warn('Vosk unavailable, picture buttons only:', VOSK.err); } catch (x) {} }
}
// one long-lived recognizer (re-created only if the names change); after each final result vosk resets it for the next turn
function recEnsure() {
  if (VOSK.state !== 'ready' || !AC) return null;
  const mode = NAMEF.active && NAMEF.step === 'ask' ? 'name' : 'talk', sig = mode + '|' + SV.kid + '|' + SV.bot;
  if (VOSK.rec && VOSK.recSig === sig) return VOSK.rec;
  if (VOSK.rec) try { VOSK.rec.remove(); } catch (e) {}
  const rec = new VOSK.model.KaldiRecognizer(Math.round(AC.sampleRate * WARP), JSON.stringify(mode === 'name' ? NAMEBOOK.NAME_GRAMMAR : BRAIN.grammarPhrases(kidName().toLowerCase(), SV.bot.trim().toLowerCase())));
  try { rec.setWords(true); } catch (e) {}
  rec.on('partialresult', m => onPartial(m && m.result && m.result.partial || ''));
  rec.on('result', m => onResult(m && m.result || {}));
  VOSK.rec = rec; VOSK.recSig = sig; return rec;
}
// warm-up: run half a second of near-silence through the decoder at load so the child's first word isn't the slow one
function recWarm() { workletReady(); const rec = recEnsure(); if (!rec) return; TK.warming = true; const n = Math.round(AC.sampleRate * .5), b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = (Math.random() - .5) * 1e-4; try { rec.acceptWaveformFloat(b, Math.round(AC.sampleRate * WARP)); rec.retrieveFinalResult(); } catch (e) {} setTimeout(() => { TK.warming = false; }, 400); }
function feed(buf) { const rec = VOSK.rec; if (!rec) return; try { rec.acceptWaveformFloat(buf, Math.round(AC.sampleRate * WARP)); } catch (e) {} }
// ---------------- microphone + turn engine ----------------
const MIC = { openP: null, stream: null, src: null, proc: null, sink: null, on: false, opening: false, feeding: false, pre: [], level: 0, denied: false, sim: null, hold: false };
const ENG = TurnEngine({}, (n, d) => engEvent(n, d));
function engCfg() { const w = { short: [420, 340], normal: [600, 450], long: [800, 600] }[SV.talkWait || 'normal'] || [600, 450]; ENG.o.hang = w[0]; ENG.o.fastHang = w[1]; }
// double-tap while the permission prompt is up returns the SAME pending promise (not 'false'), so both callers wait for the real answer.
// If the child left the talk screen while the prompt was open, the stream is released the moment it is granted - the mic never stays open off-screen.
function micOpen() {
  if (MIC.on) return Promise.resolve(true); if (MIC.opening && MIC.openP) return MIC.openP;
  initAudio(); MIC.opening = true;
  return MIC.openP = (async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      MIC.opening = false; MIC.openP = null;
      if (scr !== 'talk') { st.getTracks().forEach(t => t.stop()); return false; }
      MIC.stream = st; MIC.denied = false; micAttach(AC.createMediaStreamSource(st)); return true;
    } catch (e) { MIC.opening = false; MIC.openP = null; MIC.denied = true; return false; }
  })();
}
// capture: an AudioWorklet on the audio thread packs 1024-sample frames (~21 ms) and posts them, so a busy frame on the main
// thread delays audio but never drops it; ScriptProcessor is the fallback for browsers without worklets
const WORKLET_SRC = `class BoltCap extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inp) { const c = inp[0] && inp[0][0]; if (c) { for (let i = 0; i < c.length; i++) { this.b[this.n++] = c[i]; if (this.n === 1024) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(1024); this.n = 0; } } } return true; } }
registerProcessor('bolt-cap', BoltCap);`;
let workletP = null;
function workletReady() { if (!workletP) workletP = (AC.audioWorklet ? AC.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }))).then(() => true) : Promise.resolve(false)).catch(() => false); return workletP; }
function micAttach(srcNode) {
  MIC.src = srcNode; MIC.sink = AC.createGain(); MIC.sink.gain.value = 0; MIC.sink.connect(AC.destination);
  MIC.on = true; MIC.pre = []; LS.on = true; engCfg(); ENG.wake(now());
  const sp = () => { MIC.proc = AC.createScriptProcessor(1024, 1, 1); MIC.proc.onaudioprocess = e => onFrame(e.inputBuffer.getChannelData(0)); srcNode.connect(MIC.proc); MIC.proc.connect(MIC.sink); MIC.kind = 'scriptprocessor'; };
  workletReady().then(ok => {
    if (!MIC.on || MIC.src !== srcNode) return;
    if (!ok) { sp(); return; }
    try { MIC.proc = new AudioWorkletNode(AC, 'bolt-cap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' }); MIC.proc.port.onmessage = e => onFrame(e.data); srcNode.connect(MIC.proc); MIC.proc.connect(MIC.sink); MIC.kind = 'worklet'; }
    catch (e) { sp(); }
  });
}
function micClose() {
  MIC.on = false; MIC.feeding = false; LS.on = false;
  try { if (MIC.src) MIC.src.disconnect(); if (MIC.proc) { MIC.proc.disconnect(); MIC.proc.onaudioprocess = null; if (MIC.proc.port) MIC.proc.port.onmessage = null; } if (MIC.sink) MIC.sink.disconnect(); } catch (e) {}
  if (MIC.stream) MIC.stream.getTracks().forEach(t => t.stop());   // the tablet's mic light goes off
  if (MIC.sim) { try { MIC.sim.stop(); } catch (e) {} MIC.sim = null; }
  MIC.stream = null; MIC.src = null; MIC.proc = null; MIC.sink = null; MIC.pre = [];
  if (TK.leak) { try { voxG.disconnect(TK.leak); } catch (e) {} TK.leak = null; }
  if (TK.mleak) { try { musDuckG.disconnect(TK.mleak); } catch (e) {} TK.mleak = null; }
}
const endCapture = micClose;
function onFrame(d) {
  if (!MIC.on) return; let s = 0, pk = 0;
  for (let i = 0; i < d.length; i++) { const v = d[i]; s += v * v; if (v > pk) pk = v; else if (-v > pk) pk = -v; }
  const rms = Math.sqrt(s / d.length); MIC.level = Math.max(pk, MIC.level * .85);
  const buf = MIC.kind === 'worklet' ? d : new Float32Array(d), t = now();
  if (MIC.hold) { if (MIC.feeding) feed(buf); return; }
  ENG.frame(t, rms, botBusy() || TK.warming);
  if (MIC.feeding) feed(buf); else { MIC.pre.push(buf); while (MIC.pre.length > 18) MIC.pre.shift(); }   // ~380 ms pre-roll
}
function engEvent(n, d) {
  const R = TK.rig;
  if (n === 'onset') {
    TK.turn = { onset: d.t, onsetPerf: now(), react: 0, partial: '', pIntent: null, texts: [], words: [], end: 0, lastVoice: 0, answered: false };
    MIC.feeding = true; for (const b of MIC.pre) feed(b); MIC.pre = [];
    R.ear = 1; TK.wantReact = TK.turn;            // the next drawn frame shows him listening (measured)
    if (R.idle) { R.move = null; R.idle = false; }
  } else if (n === 'endpoint') {
    const T = TK.turn; if (!T) { ENG.answered(now()); return; }
    MIC.feeding = false; T.end = d.t; T.lastVoice = d.lastVoice; T.hang = d.hang;
    try { VOSK.rec && VOSK.rec.retrieveFinalResult(); } catch (e) {}
    // the final result usually lands within ~100 ms and is better than the last partial (partials can lag the audio);
    // wait briefly for it, then fall back to the partial, then to a warm reply - the child never gets silence
    T.waitFinal = true; rigFace(R, 'curious', 900);
    setTimeout(() => { if (TK.turn !== T || T.answered) return; const pc = T.partial ? classifyNow(T.partial) : null; if (pc && pc.intent && !GUARD.has(pc.intent)) answer(pc, 'partial'); }, 140);
    setTimeout(() => { if (TK.turn === T && !T.answered) answer(classifyNow(T.texts.join(' ') || T.partial), 'timeout'); }, 320);
  } else if (n === 'cancel') { if (TK.turn && !TK.turn.answered) TK.turn = null; MIC.feeding = false; try { VOSK.rec && VOSK.rec.retrieveFinalResult(); } catch (e) {} TK.discard = true; }
  else if (n === 'prompt') { if (NAMEF.active) { if (scr === 'talk' && !R.asleep && !DIR.exp) nameReprompt(); } else if (!R.asleep && !DIR.exp && scr === 'talk') { const q = DIR.quiet(); if (q) playReply(q); else { say(pick(kidName() ? ['@N:ip_2', '@N:ip_1', 'ip_1', 'ip_2'].concat(edClips('ip')) : ['ip_1', 'ip_2']), { interrupt: true }); rigAct(R, 'smallWave', 1.3, 'curious'); } } }
  else if (n === 'sleep') { if (scr === 'talk') goSleep(); }
}
function onPartial(text) {
  const T = TK.turn; if (!T || T.answered || !MIC.feeding) return;
  text = text.replace(/\[unk\]/g, '').trim(); if (!text) return;
  T.partial = text; const c = classifyNow(text); T.pIntent = c.intent;
  ENG.partial(now(), text, c.intent && !GUARD.has(c.intent) ? c.intent + (c.slot || '') : null);
  if (c.intent) { rigFace(TK.rig, 'curious', 600); const pre = { color: 'c_', animal: 'a_', food: 'fo_', thing: 'th_', game: 'go_' }[c.intent]; if (pre && c.slot && CLIPS[pre + c.slot]) vGet(pre + c.slot).catch(() => {}); }   // he perks up as soon as he catches a word; start decoding the likely answer
}
function onResult(res) {
  if (TK.discard) { TK.discard = false; return; }   // result of a cancelled (click/bump) turn
  const T = TK.turn; if (!T) return;
  const txt = (res.text || '').replace(/\[unk\]/g, '').trim();
  if (txt) T.texts.push(txt); if (res.result) T.words.push(...res.result);
  T.finalT = now(); if (T.end) T.finalMs = Math.round(T.finalT - T.end);
  if (T.waitFinal && !T.answered && (T.end || MIC.hold)) answer(classifyNow(T.texts.join(' ')), 'final');
  else if (T.answered && T.log) { T.log.final = T.texts.join(' '); T.log.finalMs = Math.round(T.finalT - T.end); dbgDirty = true; }
}
function confOf(T) { const w = T.words.filter(x => x.word !== '[unk]'); return w.length ? w.reduce((a, x) => a + x.conf, 0) / w.length : (T.texts.length ? .5 : 0); }
function classifyNow(text) { return BRAIN.classify(text || '', { kid: SV.kid, bot: SV.bot, expect: DIR.exp ? DIR.expectCtx() : null }); }
function answer(c, how) {
  const T = TK.turn; if (!T || T.answered) return; T.answered = true;
  if (NAMEF.active) { ENG.answered(now()); nameHeard(T.texts.join(' ') || T.partial, c); if (MIC.hold) TK.turn = null; return; }   // first-run name flow takes this turn
  const conf = how === 'partial' ? null : confOf(T);
  if (GUARD.has(c.intent) && (conf === null || conf < .85 || c.tier !== 'exact')) c = Object.assign({}, c, { intent: null, slot: null, guarded: true });
  const heard = T.texts.join(' ') || T.partial;
  const tAns = now(); const log = T.log = { epLag: Math.round(T.end - T.lastVoice), ansLag: Math.round(tAns - T.end), finalMs: T.finalMs, reactPerf: T.reactPerf, lastVoicePerf: T.lastVoice, onsetPerf: T.onsetPerf, heard, partial: T.partial, intent: c.intent ? c.intent + (c.slot ? ':' + c.slot : '') : '(none -> warm reply)', conf: conf == null ? '-' : conf.toFixed(2), how, react: T.react ? Math.round(T.react) : null, hang: T.hang, t: Date.now() };
  TK.heard.push(heard); window.__heard = TK.heard;
  const r = reply(c, how);
  log.clip = r && r.clip;
  ENG.answered(now());
  playReply(r, (startPerf) => { log.playLag = Math.round(startPerf - tAns); log.voicePerf = startPerf; log.endToVoice = Math.round(startPerf - T.lastVoice); log.endToVoiceMs = log.endToVoice; TK.lat.push(log); while (TK.lat.length > 40) TK.lat.shift(); window.__lat = TK.lat; dbgDirty = true; });
  if (MIC.hold) { TK.turn = null; }
}
// ---------------- what Bolt says and does ----------------
// Everything Bolt decides lives in dialog.js (pure logic, tested in node with simulated children): free chat, feelings, games, memory,
// time of day. talk.js only plays what the director returns: a voice line (clips / the child's name), a move + face, effects, a picture
// question (DIR.exp.buttons), and a follow-up (then).
const DIR = Dialog({ rng: Math.random, now, mem: MEM, kid: kidName, isBolt, clips: CLIPS, edClips, ttsReady, ed: EDITION, busy: () => voiceBusy(), date: () => Date.now(),
  world: () => { try { return window.WORLD ? WORLD.describe(() => Date.now(), { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, prefs: SV.holi, bday: SV.bday, weather: (window.WXN && WXN.get && WXN.get()) || null }) : null; } catch (e) { return null; } },
  hasSong: id => !!(window.SONGS && SONGS.SONGS[id] && window.SING),
  hour: () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; } });
const DLG = { said: [] };   // test-hook compat
const COLOR_PAL = DIALOG.COLOR_PAL;
DIR.env_play = r => playReply(r);
DIR.env_do = o => { rigAct(TK.rig, o.move, o.dur, o.face); if (o.burst) burst(TK.bolt.x, TK.bolt.y - 300, 16, { k: 'star', cols: o.burst }); };
// pre-decode a likely next line of the busiest pools so the first answer is instant
function primePools() { for (const k of ['greet', 'yes', 'no', 'fallback', 'delight', 'affection', 'praise', 'tickle', 'start', 'funny', 'dance', 'happy']) { const c = DIR.peekNext(k); if (c) vGetAny(c); } }
const vGetAny = id => vGet(id[0] === '@' ? id.slice(3) : id).catch(() => {});
const clipKey = c => [].concat(c).map(x => typeof x === 'string' ? x : x.say).join('+');
function reply(c, how, heard) { return DIR.onHeard(c, heard); }
// a picture-menu button / a touch: the same answers, no microphone needed
function respond(k, src) { playReply(DIR.onTapKey(k)); }
function choiceTap(i) { if (!DIR.exp) return; sfx('pop'); const r = DIR.onTap(i); if (r) playReply(r); if (TK.turn) TK.turn.answered = true; }
const R_ = (clip, move, dur, face, fx, then) => ({ clip, move, dur, face, fx, then });   // tiny reply builder for talk.js's own lines
// ---------------- playing a reply: voice + move + effects (+ follow-up after the line) ----------------
function playReply(r, onStart) {
  if (!r || !r.clip) return; const R = TK.rig; lastInput = now();
  if (R.asleep) { R.asleep = false; R.move = null; }
  if (r.petName) r.clip = [{ say: r.petName, name: true }].concat(r.clip);
  const okp = p => typeof p !== 'string' ? ttsReady() : CLIPS[p[0] === '@' ? p.slice(3) : p];
  if (![].concat(r.clip).some(okp)) r = Object.assign({}, r, { clip: DIR.choose('fallback') || 'fb_1' });   // a line with no playable part never goes silent
  const key = clipKey(r.clip); DLG.said.push(key); if (DLG.said.length > 60) DLG.said.shift(); (window.__resp = window.__resp || []).push((TK.turn && TK.turn.log ? TK.turn.log.intent : '') + ':' + key);
  clearVoiceQ();
  say(r.clip, { interrupt: true, who: 'b', onStart, onEnd: () => {
    DIR.lineEnded();
    if (r.song) { setTimeout(() => { if (scr === 'talk') startSong(r.song, { callResponse: false }); }, 200); return; }
    if (r.launch) { const g = r.launch; setTimeout(() => { if (scr === 'talk') { micClose(); TK.conv = false; go(g); } }, 250); return; }
    if (r.sleep) { setTimeout(() => { if (scr === 'talk') goSleep(true); }, 300); return; }
    if (r.askPetName) { setTimeout(() => { if (scr === 'talk') startPetFlow(r.askPetName); }, 150); return; }
    if (r.then) setTimeout(() => { if (scr === 'talk' && !TK.rig.asleep) { r.then(); setTimeout(() => DIR.lineEnded(), 120); } }, 150 + (r.wait || 0));
  } });
  if (r.move) rigAct(R, r.move, r.dur, r.face, null); else if (r.face) rigFace(R, r.face, (r.dur || 1.4) * 1000);
  if (r.tint) TK.tint = { pal: COLOR_PAL[r.tint], until: now() + 9000 };
  if (r.dim != null) TK.dimTarget = r.dim;
  if (r.fingers != null) TK.fingers = { n: r.fingers, t0: now() }; else if (!DIR.exp || !DIR.exp.fingers) TK.fingers = null;
  TK.fxMode = r.fx || null; TK.fxT = 0; TK.lastKey = r.key || null;
  const b = TK.bolt, hx = b.x, hy = b.y - 330 * b.s;
  switch (r.fx) {
    case 'boing': setTimeout(() => sfx('boing'), 200); break;
    case 'jet': sfx('whoosh'); break;
    case 'notes': for (let i = 0; i < 4; i++) setTimeout(() => sfx('note'), i * 280); break;
    case 'sparkle': sfx('sparkle'); burst(hx, hy, 18, { k: 'star', g: 200 }); break;
    case 'rainbow': case 'rainbow2': sfx('rainbow'); burst(hx, hy, 26, { k: 'conf', g: 260 }); break;
    case 'woof': setTimeout(() => sfx('woof'), 700); setTimeout(() => sfx('woof'), 950); break;
    case 'roar': setTimeout(() => shake(RM ? 0 : 8), 500); break;
    case 'giggle': sfx('chirp'); break;
    case 'chomp': for (let i = 0; i < 3; i++) setTimeout(() => sfx('chomp', i), 300 + i * 220); break;
    case 'hearts': case 'love': // legacy ids: no hearts anymore (tone rule) - drawn as a star sparkle
      sfx('sparkle'); burst(hx, hy, 18, { k: 'star', g: 200 }); break;
    case '_oldhearts': sfx('heart'); for (let i = 0; i < (RM ? 8 : 18); i++) fx({ k: 'heart', x: hx + rnd(-140, 140), y: hy + rnd(40, 160), vy: rnd(-180, -60), vx: rnd(-50, 50), life: rnd(1.3, 2.2), s: rnd(14, 28), c: pick(['#ff5a8a', '#ff7ac6', '#ff3b6b', '#ffb3d6']) }); break;
    case 'stars': sfx('star'); burst(hx, hy, 24, { k: 'star' }); break;
    case 'starshower': sfx('star'); for (let i = 0; i < 4; i++) setTimeout(() => { sfx('sparkle'); burst(TK.bolt.x + rnd(-260, 260), 40, 8, { k: 'star', g: 260 }); }, i * 350); break;
    case 'bubbles': setTimeout(() => { sfx('pop'); for (let i = 0; i < (RM ? 6 : 16); i++) fx({ k: 'ring', x: hx + rnd(-30, 90), y: hy + 60 + rnd(-10, 30), vx: rnd(60, 220), vy: rnd(-200, -40), life: rnd(1.2, 2.2), c: 'rgba(190,240,255,.9)', w: 4, r0: 4, r1: rnd(14, 30), g: -20 }); }, 2000); break;
    case 'q': sfx('chirp'); break;
    case 'disco': sfx('yay'); break;
  }
}
// ---------------- first run: Bolt asks the child's name (and later, a pet's name) ----------------
// Bolt says hello and asks (browser voice, since no clip of the question exists), listens with a recognizer limited to common first
// names (names.js), repeats it back ("Is your name Mia?") and the child answers yes/no by voice or with the two big picture buttons.
// Two failed rounds -> he stops asking this visit and a grown-up types the name in the parent corner. At most 3 asks in total (SV.nameAsks).
// The same flow names a pet ("What's its name?" ... "Is it Max?") once the child says yes to "Do you have one at home?"; that name is
// remembered in mem.js, never sent anywhere, and a pet name Bolt cannot catch just ends kindly (no grown-up needed).
const NAMEF = { active: false, step: '', tries: 0, cand: '', hintUntil: 0, done: false, kind: 'kid', pet: '' };
const nameFlowDue = () => !kidName() && !SV.noAsk && EDITION.askName !== false && (SV.nameAsks | 0) < 3 && !NAMEF.done;
const NAME_Q = { say: "What's your name?" };
function nameSay(parts, text) { sayLine(parts, { interrupt: true, text }); rigAct(TK.rig, pick(['wave', 'lookL', 'smallWave']), 1.2, 'curious'); }
function nameEnd() { NAMEF.active = false; NAMEF.step = ''; NAMEF.kind = 'kid'; DIR.close(); deferRec(); }
function startNameFlow() {
  NAMEF.active = true; NAMEF.kind = 'kid'; NAMEF.step = 'ask'; NAMEF.tries = 0; NAMEF.cand = ''; SV.nameAsks = (SV.nameAsks | 0) + 1; save();
  recEnsure(); nameSay(['b_hi_1', NAME_Q]);
}
function startPetFlow(kind) {
  if (!ttsReady() || !VOSK.rec && VOSK.state !== 'ready') { DIR.close(); return; }
  NAMEF.active = true; NAMEF.kind = 'pet'; NAMEF.pet = kind; NAMEF.step = 'ask'; NAMEF.tries = 0; NAMEF.cand = ''; recEnsure();   // 'pt_name' ("What's its name?") was just said
}
// swapping recognizers is deferred a tick: these run inside the recognizer's own result callback
const deferRec = () => setTimeout(recEnsure, 0);
function nameReprompt() { if (NAMEF.step === 'confirm') nameConfirmAsk(); else if (NAMEF.kind === 'pet') nameSay(['pt_again']); else nameSay([NAME_Q]); }
function nameConfirmAsk() {
  const q = (NAMEF.kind === 'pet' ? 'Is it ' : 'Is your name ') + NAMEF.cand + '?';
  DIR.open('yn', 25000, DIR.YN, { yes: () => nameYes(), no: () => nameNo(), timeout: () => { if (NAMEF.active && scr === 'talk') nameReprompt(); return null; } });
  sayLine([{ say: q }], { interrupt: true, text: q }); sfx('chirp'); rigAct(TK.rig, 'lookL', 1.2, 'curious');
}
function nameHeard(heard, c) {
  heard = String(heard || '').trim();
  if (NAMEF.step === 'ask') {
    const nm = NAMEBOOK.extractName(heard);
    if (nm) { NAMEF.cand = nm; NAMEF.step = 'confirm'; NAMEF.tries = 0; deferRec(); nameConfirmAsk(); return; }
    if (!heard) return;                                  // silence/noise: keep listening
    if (++NAMEF.tries >= 2) { nameGiveUp(); return; }
    nameSay(['b_huh_1', NAMEF.kind === 'pet' ? 'pt_name' : NAME_Q]);
  } else if (NAMEF.step === 'confirm') {
    if (c && c.intent === 'yes') { DIR.close(); const r = nameYes(); if (r) playReply(r); return; }
    if (c && c.intent === 'no') { DIR.close(); nameNo(); return; }
    if (heard && ++NAMEF.tries >= 2) { nameGiveUp(); return; }
    nameConfirmAsk();
  }
}
// both return a reply (or null): used by the picture buttons (DIR.onTap) and by the voice path above
function nameYes() {
  if (NAMEF.kind === 'pet') { const r = DIR.petNamed(NAMEF.pet, NAMEF.cand); nameEnd(); return r; }
  SV.kid = cleanName(NAMEF.cand); save(); nameEnd(); primePools();
  return R_('@N:k_gen_2', 'cheer', 2, 'star', 'sparkle');
}
function nameNo() {
  if (++NAMEF.tries >= 2) { nameGiveUp(); return null; }
  NAMEF.step = 'ask'; NAMEF.cand = ''; deferRec(); nameSay(['b_huh_2', NAMEF.kind === 'pet' ? 'pt_name' : NAME_Q]); return null;
}
function nameGiveUp() {
  const pet = NAMEF.kind === 'pet'; NAMEF.done = !pet || NAMEF.done; if (!pet) NAMEF.hintUntil = now() + 15000; nameEnd();
  sayLine(['y_2'], { interrupt: true, text: pet ? 'Okay! Tell me more later!' : "Okay! A grown-up can type your name in the corner." }); rigAct(TK.rig, 'nod', 1.2, 'happy');
}
// ---------------- conversation mode on / off ----------------
async function startConv(byTap) {
  const R = TK.rig; initAudio();
  if (VOSK.state !== 'ready') { if (VOSK.state === 'failed') { say('b_pictures', { interrupt: true }); rigAct(R, 'shake', .8, 'curious'); voskLoad(); } else { say('b_ears', { interrupt: true }); rigAct(R, 'think', 1.4, 'curious'); voskLoad(); } return; }   // failed = tap again to retry (voskLoad throttles)
  if (R.asleep) { R.asleep = false; R.move = null; TK.napUntil = 0; rigAct(R, 'hop', 1, 'surprised'); sfx('chirp'); }
  const ok = MIC.on || await micOpen();
  if (scr !== 'talk') { micClose(); return; }   // the child left while the permission prompt was open: never keep the mic
  if (!ok) { say('b_pictures', { interrupt: true }); rigAct(R, 'shake', .8, 'curious'); return; }
  recEnsure(); TK.conv = true;
  if (nameFlowDue() && SV.talkMode !== 'hold') { startNameFlow(); return; }
  if (!DIR.session || !DIR.session.greeted) DIR.startSession(Date.now()); playReply(DIR.greet());
}
function goSleep(said) {
  const R = TK.rig; ENG.sleep(); TK.choice = null; DIR.stop();
  const fin = () => { micClose(); TK.conv = false; if (NAMEF.active) { NAMEF.active = false; NAMEF.step = ''; TK.choice = null; } R.asleep = true; rigAct(R, 'sleep', 999, 'asleep'); R.asleep = true; R.sleepSnore = now(); };
  if (said) { setTimeout(fin, 300); return; }
  say(pick(['zz_1', 'zz_2']), { interrupt: true, onEnd: fin }); rigAct(R, 'yawn', 1.8, 'sleepy');
}
function wakeTalk() { startConv(true); }
// v1 entry points still used by screens.js
function wake(silent) {
  const R = TK.rig; R.asleep = false; R.move = null; TK.napUntil = 0; HUB.rig.asleep = false; HUB.rig.move = null;
  if (M) M.hold(false);
  if (scr === 'talk' && SV.talkMode !== 'hold') { startConv(true); return; }
  if (!silent) { sfx('chirp'); say(kidName() ? pick(['@N:b_awake'].concat(edClips('wake'))) : 'b_awake', { interrupt: true }); }
  rigAct(R, 'hop', 1.1, 'surprised'); rigAct(HUB.rig, 'hop', 1.1, 'surprised');
}
// ---------------- hold-to-talk (parent option) ----------------
async function micDown() {
  initAudio(); lastInput = now();
  if (SV.talkMode !== 'hold') { if (!TK.conv) startConv(true); return; }
  if (TK.rig.asleep) { TK.rig.asleep = false; TK.rig.move = null; }
  if (VOSK.state !== 'ready') { if (VOSK.state === 'failed') { say('b_pictures', { interrupt: true }); voskLoad(); } else { say('b_ears', { interrupt: true }); voskLoad(); } return; }
  stopVoice(); clearVoiceQ(); recEnsure();
  const ok = MIC.on || await micOpen(); if (scr !== 'talk') { micClose(); return; } if (!ok) { say('b_pictures', { interrupt: true }); return; }
  if (!pressed('mic')) { micClose(); return; }
  MIC.hold = true; MIC.feeding = true; TK.turn = { onset: now(), onsetPerf: now(), react: 0, partial: '', texts: [], words: [], end: 0, lastVoice: 0, answered: false, hold: true }; TK.wantReact = TK.turn;
  sfx('listen'); TK.rig.ear = 1; sfxUntil = 0;
}
function micUp() {
  if (!MIC.hold) return; const T = TK.turn;
  MIC.feeding = false; MIC.hold = false; micClose(); sfx('listenEnd');   // mic off the moment the button is let go
  if (!T) return;
  T.end = now(); T.lastVoice = now(); T.waitFinal = true;
  try { VOSK.rec.retrieveFinalResult(); } catch (e) {}
  setTimeout(() => { if (!T.answered) answer(classifyNow(T.texts.join(' ') || T.partial), 'timeout'); }, 700);
}
// ---------------- picture buttons (work with no mic at all) ----------------
const PICS = [
  { id: 'p_music', key: 'dance', col: '#ffc61a', icon: 'music' }, { id: 'p_rocket', key: 'rocket', col: '#dfe9ff', icon: 'rocket' },
  { id: 'p_moon', key: 'sleep', col: '#3b6dff', icon: 'moon' }, { id: 'p_star', key: 'funny', col: '#ffc61a', icon: 'star' },
  { id: 'p_paw', key: 'animals', col: '#ff9a3d', icon: 'paw' }, { id: 'p_rainbow', key: 'colors', col: '#ffffff', icon: 'rainbow' },
];
function enterTalk() {
  TK.rig = BotRig(); rigAct(TK.rig, 'wave', 1.8, 'joy'); TK.conv = false; TK.choice = null; TK.tint = null;
  music('space'); voskLoad(); primePools();
  const first = !TK.seen; TK.seen = true;
  setTimeout(() => { if (scr !== 'talk') return; if (VOSK.state === 'failed') say('b_pictures'); else say(SV.talkMode === 'hold' ? 'b_holdtalk' : pick(['l_tapme', 'l_tapme2'])); }, first ? 500 : 300);
}
function leaveTalk() { DIR.stop(); DIR.session = null; micClose(); TK.conv = false; if (NAMEF.active) { NAMEF.active = false; NAMEF.step = ''; TK.choice = null; } }
function drawIcon(k, x, y, s) {
  cx.save(); cx.translate(x, y); cx.scale(s, s);
  if (k === 'music') { cx.fillStyle = '#fff'; cx.strokeStyle = 'rgba(120,70,0,.5)'; cx.lineWidth = 3; cx.beginPath(); cx.ellipse(-14, 14, 11, 8, -.4, 0, TAU); cx.fill(); cx.stroke(); cx.beginPath(); cx.ellipse(16, 8, 11, 8, -.4, 0, TAU); cx.fill(); cx.stroke(); cx.fillRect(-5, -22, 6, 36); cx.fillRect(25, -28, 6, 36); cx.beginPath(); cx.moveTo(-5, -22); cx.lineTo(31, -28); cx.lineTo(31, -18); cx.lineTo(-5, -12); cx.fill(); }
  else if (k === 'rocket') drawRocketIcon();
  else if (k === 'moon') { cx.fillStyle = '#fff6c2'; cx.beginPath(); cx.arc(0, 0, 26, 0, TAU); cx.fill(); cx.globalCompositeOperation = 'destination-out'; cx.beginPath(); cx.arc(12, -8, 22, 0, TAU); cx.fill(); cx.globalCompositeOperation = 'source-over'; star5(14, 6, 10, '#ffd23f'); }
  else if (k === 'star') { star5(0, 2, 30, '#fff8d0'); star5(0, 2, 22, '#ffd23f'); }
  else if (k === 'paw') { cx.fillStyle = '#7a3c0d'; cx.beginPath(); cx.ellipse(0, 10, 16, 13, 0, 0, TAU); cx.fill(); for (const [px, py] of [[-18, -8], [-7, -20], [7, -20], [18, -8]]) { cx.beginPath(); cx.ellipse(px, py, 6.5, 8, 0, 0, TAU); cx.fill(); } }
  else if (k === 'rainbow') { const C = ['#ff4b55', '#ff9a3d', '#ffd23f', '#5fd45a', '#3bc4ff', '#a46bff']; cx.lineWidth = 5.5; C.forEach((c, i) => { cx.strokeStyle = c; cx.beginPath(); cx.arc(0, 14, 32 - i * 5.5, PI, TAU); cx.stroke(); }); cx.fillStyle = '#fff'; for (const sx of [-26, 26]) { cx.beginPath(); cx.arc(sx, 14, 9, 0, TAU); cx.arc(sx + (sx < 0 ? 8 : -8), 10, 8, 0, TAU); cx.fill(); } }
  else if (k === 'mic') { cx.fillStyle = '#fff'; rr(-17, -48, 34, 64, 17); cx.fill(); cx.strokeStyle = '#fff'; cx.lineWidth = 8; cx.lineCap = 'round'; cx.beginPath(); cx.arc(0, -2, 30, .15, PI - .15); cx.stroke(); capsule(0, 28, 0, 44, 8); capsule(-18, 46, 18, 46, 8); cx.fillStyle = 'rgba(220,60,60,.35)'; for (let i = 0; i < 3; i++) rr(-10, -36 + i * 11, 20, 4, 2), cx.fill(); }
  else if (k === 'home') { cx.fillStyle = '#fff'; cx.beginPath(); cx.moveTo(-22, 0); cx.lineTo(0, -21); cx.lineTo(22, 0); cx.lineTo(15, 0); cx.lineTo(15, 19); cx.lineTo(-15, 19); cx.lineTo(-15, 0); cx.closePath(); cx.fill(); }
  else if (k === 'back') { cx.strokeStyle = '#fff'; cx.lineWidth = 9; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.beginPath(); cx.moveTo(8, -18); cx.lineTo(-12, 0); cx.lineTo(8, 18); cx.stroke(); }
  else if (k === 'lock') { cx.strokeStyle = '#fff'; cx.lineWidth = 6; cx.beginPath(); cx.arc(0, -6, 10, PI, 0); cx.stroke(); cx.fillStyle = '#fff'; rr(-15, -6, 30, 24, 5); cx.fill(); }
  else if (k === 'brush') { cx.rotate(-.6); cx.fillStyle = '#c98a45'; rr(-5, -6, 10, 40, 4); cx.fill(); cx.fillStyle = '#ccc'; rr(-7, -14, 14, 10, 2); cx.fill(); cx.fillStyle = '#ff5a8a'; cx.beginPath(); cx.moveTo(-7, -14); cx.quadraticCurveTo(0, -46, 7, -14); cx.fill(); }
  cx.restore();
}
function drawRocketIcon() {
  cx.save(); cx.rotate(.6);
  cx.fillStyle = '#e8202a'; cx.beginPath(); cx.moveTo(-10, 14); cx.lineTo(-22, 30); cx.lineTo(-8, 26); cx.fill(); cx.beginPath(); cx.moveTo(10, 14); cx.lineTo(22, 30); cx.lineTo(8, 26); cx.fill();
  const g = cx.createLinearGradient(-14, 0, 14, 0); g.addColorStop(0, '#c9d3ea'); g.addColorStop(.5, '#fff'); g.addColorStop(1, '#aab5d4');
  cx.fillStyle = g; cx.beginPath(); cx.moveTo(0, -36); cx.quadraticCurveTo(18, -14, 12, 24); cx.lineTo(-12, 24); cx.quadraticCurveTo(-18, -14, 0, -36); cx.fill();
  cx.fillStyle = '#e8202a'; cx.beginPath(); cx.moveTo(0, -36); cx.quadraticCurveTo(10, -26, 12, -18); cx.lineTo(-12, -18); cx.quadraticCurveTo(-10, -26, 0, -36); cx.fill();
  circ(0, -2, 7, '#2f8ee8'); circ(-2, -4, 2.5, '#bfe6ff');
  cx.fillStyle = '#ffb21f'; cx.beginPath(); cx.moveTo(-7, 25); cx.lineTo(0, 40); cx.lineTo(7, 25); cx.fill();
  cx.restore();
}
// speech bubble: wraps to two balanced lines (shrinking a little only if a line is still too wide) and always stays fully on screen
function bubbleLines(text, maxTW) {
  if (cx.measureText(text).width <= maxTW) return [text];
  const w = text.split(' '); let best = null;
  for (let k = 1; k < w.length; k++) { const a = w.slice(0, k).join(' '), b = w.slice(k).join(' '), m = Math.max(cx.measureText(a).width, cx.measureText(b).width); if (!best || m < best[0]) best = [m, [a, b]]; }
  return best ? best[1] : [text];
}
function drawBubble(x, y, center) {
  if (!bubble || now() > bubble.until) return;
  const k = clamp((now() - bubble.t0) / 220, 0, 1), sc2 = easeBack(k);
  const isN = bubble.who === 'n';
  const text = bubble.text;
  const maxW = Math.min(500, VW - 40), pad = 25; let fs = 26;
  cx.save(); cx.font = '900 ' + fs + 'px ' + FONT;
  const lines = bubbleLines(text, maxW - pad * 2);
  let tw = Math.max(...lines.map(l => cx.measureText(l).width));
  if (tw > maxW - pad * 2) { fs = Math.max(18, Math.floor(fs * (maxW - pad * 2) / tw)); cx.font = '900 ' + fs + 'px ' + FONT; tw = Math.max(...lines.map(l => cx.measureText(l).width)); }
  const lh = fs * 1.25, w = Math.min(maxW, tw + pad * 2), h = lines.length === 1 ? 60 : Math.round(lh * 2 + 28);
  const ax = x;                                   // where the tail should point (Bolt's head)
  if (isN) { x = VW / 2 - w / 2; y = 80; } else if (center) x = x - w / 2;
  x = clamp(x, 10, VW - w - 10); y = clamp(y, 10, VH - h - 40);
  window.__bubbleRect = { x, y, w, h, lines: lines.length, fs, VW, VH };
  cx.translate(x + w / 2, y + h / 2); cx.scale(sc2, sc2); cx.translate(-w / 2, -h / 2);
  const fill = isN ? '#ffd23f' : bubble.who === 'j' ? '#ffd9f0' : '#fff';
  cx.fillStyle = 'rgba(0,0,0,.25)'; rr(4, 6, w, h, 26); cx.fill();
  cx.fillStyle = fill; rr(0, 0, w, h, 26); cx.fill();
  if (!isN) { const tx = clamp(center ? w / 2 - 20 : ax - x + 30, 26, w - 60); cx.beginPath(); cx.moveTo(tx, h - 8); cx.lineTo(tx - 20, h + 24); cx.lineTo(tx + 30, h - 4); cx.fill(); }
  lines.forEach((l, i) => txt(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * lh + 1, fs, '#2a2060', { stroke: false }));
  cx.restore();
}
function backBtn(cb) {
  const x = 56, y = 52, prs = pressed('back');
  glossBall(x, y, 38 * (prs ? .9 : 1), '#7a5cff'); drawIcon('back', x - 2, y, 1.05);
  BTN.push({ id: 'back', x, y, r: 42, cb: () => { sfx('click'); cb(); } });
}

// ---------------- music ducking (audio.js musicTick) ----------------
// hear: the child is talking (or holding the talk button) -> near-silent; bolt: Bolt/narrator speaking -> under his voice;
// listen: mic open, waiting for the child -> quieter than the bed; bed: mic off / asleep -> quiet bed
function talkDuck() {
  const T = TK.turn, live = T && !T.answered && (MIC.feeding || T.waitFinal);
  if (live || MIC.hold || (MIC.on && ENG.state === 'speech')) return 'hear';
  if (voiceBusy()) return 'bolt';
  if (MIC.on && TK.conv && !TK.rig.asleep) return 'listen';
  return 'bed';
}
// ---------------- per-frame ----------------
function updateTalk(dt) {
  const R = TK.rig;
  TK.fxT += dt;
  const turnLive = TK.turn && !TK.turn.answered && (MIC.feeding || TK.turn.waitFinal);
  R.listening = lerp(R.listening, turnLive ? 1 : (TK.conv && !R.asleep && !botBusy() ? .25 : 0), Math.min(1, dt * (turnLive ? 22 : 5)));
  R.talking = voiceBusy() && bubble && bubble.who === 'b' ? voiceLevel() : 0;
  if (turnLive) R.ear = Math.max(R.ear, .6 + MIC.level * 2);
  if (TK.tint && now() > TK.tint.until) TK.tint = null;
  { const e = DIR.exp;   // the director's open question -> picture buttons + timeout
    if (e && e.until != null && now() > e.until) { const r = DIR.timeout(); if (r) playReply(r); }
    const e2 = DIR.exp, bt = e2 && e2.buttons && e2.buttons.length ? e2.buttons : null;
    if (!bt) TK.choice = null; else if (!TK.choice || TK.choice.id !== e2.id) TK.choice = { id: e2.id, t0: now(), bt };
  }
  if (TK.hadChoice && !TK.choice) TK.choiceEnd = now(); TK.hadChoice = !!TK.choice;
  if (TK.napUntil && now() > TK.napUntil) { TK.napUntil = 0; R.asleep = false; R.move = null; rigAct(R, 'yawn', 1.4, 'sleepy', () => rigAct(R, 'hop', .8, 'joy')); }
  if (R.asleep && Math.random() < dt * 1.2) fx({ k: 'z', x: TK.bolt.x + 90 * TK.bolt.s, y: TK.bolt.y - 380 * TK.bolt.s, vx: 30, vy: -50, life: 2, s: 12, c: '#bff' });
  if (TK.fxMode === 'notes' && TK.fxT < 3 && Math.random() < dt * 6) fx({ k: 'note', x: TK.bolt.x + rnd(-120, 120), y: TK.bolt.y - 300 * TK.bolt.s, vy: -90, vx: rnd(-30, 30), life: 1.6, s: 10, c: pick(['#ffd23f', '#7ff', '#ff7ac6']), ch: pick(['♪', '♫']) });
  if (TK.fxMode === 'jet' && TK.fxT < 2.2 && Math.random() < dt * 30) fx({ k: 'dot', x: TK.bolt.x + rnd(-40, 40), y: TK.bolt.y + 20, vy: rnd(40, 120), vx: rnd(-60, 60), life: .8, s: rnd(14, 26), c: 'rgba(255,255,255,.6)' });
  if (TK.fxMode === 'disco' && TK.fxT < 3.4 && Math.random() < dt * (RM ? 3 : 9)) burst(TK.bolt.x + rnd(-220, 220), rnd(60, 200), 3, { k: 'star', g: 100, sp0: 40, sp1: 120 });
  if ((TK.fxMode === '_oldhearts') && TK.fxT < 2 && Math.random() < dt * 10) fx({ k: 'heart', x: TK.bolt.x + rnd(-60, 60), y: TK.bolt.y - 150 * TK.bolt.s, vy: rnd(-160, -80), vx: rnd(-70, 70), life: 1.4, s: rnd(10, 18), c: pick(['#ff5a8a', '#ff7ac6']) });
  // idle life: little actions, and the odd hum (only when nobody is talking - the mic ignores his hums anyway)
  if (!turnLive && !voiceBusy() && !R.asleep) {
    rigIdleTick(R, dt);
    TK.hum -= dt; if (TK.hum < 0) { TK.hum = 18 + Math.random() * 22; if (ENG.state === 'idle' && now() - ENG.quietSince > 3000 && !RM) { sfx('hum'); rigFace(R, 'whistle', 1500); if (!R.move) rigIdle(R, 'sway', 1.6); } }
  }
  if (!TK.conv) idleSleepCheck(R);
  if (TK.dbgOn) dbgTick();
}
function drawTalk(dt) {
  if (!cover(IMG.bg_talk, 0, 0, VW, VH, .5, .6)) { cx.fillStyle = '#5a3a6a'; cx.fillRect(0, 0, VW, VH); }
  const R = TK.rig, T = now() / 1000;
  if (TK.fxMode === 'disco' && TK.fxT < 3.4) { cx.save(); cx.globalAlpha = .18 * Math.sin(Math.min(1, TK.fxT) * PI / 2); rays(VW * .48, -40, 12, 900, 70, ['#ff7ac6', '#7ff', '#ffd23f'][Math.floor(TK.fxT * 4) % 3], TK.fxT * .8); cx.restore(); }
  if (R.listening > .3) { cx.fillStyle = 'rgba(10,0,40,' + (.22 * R.listening) + ')'; cx.fillRect(0, 0, VW, VH); }
  const bs = 1.0 + (level() * .04), bx = VW * .47, by = 572;
  TK.bolt = { x: bx, y: by, s: bs };
  const p = rigPose(R, dt);
  if (TK.wantReact && R.listening > .05) { TK.wantReact.react = now() - TK.wantReact.onsetPerf + (1024 / (AC ? AC.sampleRate : 48000)) * 1000; TK.wantReact.reactPerf = now(); TK.wantReact = null; }
  let pal = null;
  if (TK.tint) pal = TK.tint.pal === 'rainbow' ? COLORS[Math.floor(T * 5) % 6] : typeof TK.tint.pal === 'number' ? COLORS[TK.tint.pal] : TK.tint.pal;
  if ((TK.fxMode === 'rainbow') && TK.fxT < 2.6) pal = COLORS[Math.floor(TK.fxT * 5) % 6];
  // listening rings from the ears, pumped by the child's voice level
  if (R.ear > 0 || R.listening > .3) {
    const a = Math.max(R.ear, R.listening);
    for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) {
      const k = ((T * 1.6) + i / 3) % 1, ex = bx + (sd * 104 + (p.bx || 0)) * bs, ey = by - 290 * bs + (p.bob || 0) * bs;
      cx.strokeStyle = 'rgba(110,255,250,' + (a * (1 - k)) + ')'; cx.lineWidth = 7; cx.beginPath(); cx.arc(ex, ey, 40 + k * 90 + (MIC.level || 0) * 90 * R.listening, sd < 0 ? PI - .7 : -.7, sd < 0 ? PI + .7 : .7); cx.stroke();
    }
  }
  const face = R.talking > .02 ? talkFace(p.face, R.talking) : p.face;
  drawBolt({ x: bx, y: by, s: bs, color: SV.color, pal, hat: SV.hat, outfit: (window.WORLD && WORLD.outfit(wbC)) || null, face, pose: p, ear: Math.max(R.ear, R.listening > .5 ? .7 + .3 * Math.sin(T * 10) : 0), cape: level() >= 2, core: SV.bolts / CORE_CAP });
  drawFx();
  // Bolt is a big button: tap to start talking / tickle him
  BTN.push({ id: 'bolt', x: bx + (p.bx || 0) * bs, y: by - 230 * bs + (p.bob || 0) * bs, w: 260 * bs, h: 440 * bs, cb: p => tapBolt(p && p.y < by - 230 * bs - 110 * bs ? 'antenna' : '') });
  backBtn(() => { leaveTalk(); go('hub'); });
  // picture buttons
  const pk = TK.choice ? Math.max(0, 1 - (now() - TK.choice.t0) / 220) : Math.min(1, (now() - (TK.choiceEnd || 0)) / 300);   // pictures make room for a question
  if (pk > .01) PICS.forEach((pc, i) => {
    const col = i % 2, row = (i / 2) | 0, x = 78 + col * 118, y = 168 + row * 140 + col * 50, prs = pressed(pc.id);
    const r = 54 * (prs ? .92 : 1) * easeOut(pk);
    glossBall(x, y, r, pc.col); drawIcon(pc.icon, x, y, r / 46);
    BTN.push({ id: pc.id, x, y, r: 58, cb: () => { sfx('pop'); burst(x, y, 10, { g: 300, sp1: 260 }); respond(pc.key, 'pic'); } });
  });
  drawChoice(bx, T);
  drawTalkButton(T); drawWorldBadge(); drawSongCue();
  // hidden parent lock (same as the hub): hold 3 s on the faint dot top-right
  const f = holdFrac('plock'); BTN.push({ id: 'plock', x: VW - 24, y: 24, r: 18, cb: () => openParent(), hold: 3000 });
  circ(VW - 24, 24, 12, 'rgba(255,255,255,' + (.12 + f * .5) + ')'); if (f > 0) { cx.strokeStyle = '#ffd23f'; cx.lineWidth = 4; cx.beginPath(); cx.arc(VW - 24, 24, 17, -PI / 2, -PI / 2 + f * TAU); cx.stroke(); }
  if (NAMEF.active && !ttsReady() || now() < NAMEF.hintUntil) txt('Grown-up: hold the dot (top right) to type your child\'s name', VW / 2, VH - 22, 18, '#fff', { lw: 5 });
  drawBubble(bx + 150, by - 470 * bs);
}
function tapBolt(zone) {
  const R = TK.rig; lastInput = now();
  if (SV.talkMode !== 'hold' && (!TK.conv || R.asleep || !MIC.on)) { startConv(true); return; }
  if (voiceBusy()) { R.antV += 14; rigFace(R, 'surprised', 500); return; }
  playReply(DIR.touch(zone === 'antenna' ? 'antenna' : 'tickle'));
}
// calendar/weather badge: big pictures + the day name, no reading needed (top left, under the back button)
let wbC = null, wbAt = 0;
function drawWorldBadge() {
  if (!window.WORLD || SV.noBadge) return;
  if (now() - wbAt > 60000) { wbAt = now(); try { wbC = WORLD.describe(() => Date.now(), { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, prefs: SV.holi, bday: SV.bday, weather: (window.WXN && WXN.get()) || null }); } catch (e) { wbC = null; } }
  if (!wbC) return;
  const wx = wbC.weather, SEA = { winter: '❄️', spring: '🌸', summer: '☀️', fall: '🍂' };
  const WE = wx ? ({ sun: '☀️', cloud: '☁️', fog: '🌫️', rain: '🌧️', snow: '🌨️', storm: '⛈️' }[wx.kind] || '') : '';
  const hol = wbC.next && wbC.next.days <= 1 ? ({ halloween: '🎃', christmas: '🎄', valentine: '💝', thanksgiving: '🦃', hanukkah: '🕎', july4: '🎆', easter: '🐣', newyear: '🎉', birthday: '🎂', kwanzaa: '🕯️', mothers: '💐', fathers: '👔', stpat: '🍀' }[wbC.next.id] || '') : '';
  const x = 24, y = 112, w = 188, h = 64;
  cx.save(); cx.globalAlpha = .85; cx.fillStyle = 'rgba(20,12,70,.55)'; cx.beginPath(); cx.roundRect ? cx.roundRect(x, y, w, h, 20) : cx.rect(x, y, w, h); cx.fill(); cx.globalAlpha = 1;
  txt(wbC.day.slice(0, 3), x + 48, y + h / 2 + 2, 30, '#fff', { lw: 5 });
  cx.font = '34px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillText(hol || WE || SEA[wbC.season] || '', x + 108, y + h / 2 + 3);
  if (wx && !hol) txt(wx.temp + '°', x + 158, y + h / 2 + 2, 26, '#ffd23f', { lw: 4 }); else cx.fillText(WE ? SEA[wbC.season] : '', x + 156, y + h / 2 + 3);
  cx.restore();
}
// sing-along: Bolt plays/sings a song plan; lyric line shows in the bubble, he bounces on every note. callResponse = he sings a line, then "your turn".
function startSong(id, opt) {
  opt = opt || {}; const song = SONGS.SONGS[id]; if (!song || !window.SING) return false; const R = TK.rig;
  micClose(); TK.conv = false; clearVoiceQ(); R.asleep = false; R.move = null;
  const plan = SONGS.plan(song, { learn: !!opt.learn, callResponse: !!opt.callResponse });
  TK.song = { id, plan, song };
  SING.play(plan, { song, learn: !!opt.learn,
    onStep: st => { TK.song && (TK.song.step = st); bubble = { text: (st.who === 'bolt' ? '' : '\u{1F3A4} ') + st.text, who: 'b', t0: now(), until: now() + (st.to - st.from) * 1000 + 300, tok: ++lineTok }; rigFace(R, st.who !== 'bolt' ? 'listen' : id === 'breathe' ? 'happy' : 'sing', (st.to - st.from) * 1000); },
    onNote: e => { if (id === 'breathe') { R.sqV -= .5; R.antV += 1.5; } else { R.antV += 5; R.sqV -= 1.5; } if (TK.song) TK.song.pulse = now(); },
    onEnd: () => { TK.song = null; if (scr === 'talk') { rigAct(R, 'cheer', 1.6, 'joy'); sfx('heart'); const e = ['sg_end_1', 'sg_end_2'].filter(c => CLIPS[c]); if (e.length) setTimeout(() => { if (scr === 'talk') say(e[Math.random() * e.length | 0], { interrupt: true, who: 'b' }); }, 500); } } });
  rigAct(R, id === 'breathe' ? 'nod' : 'sing', 3, id === 'breathe' ? 'happy' : 'sing'); return true;
}
function stopSong() { if (window.SING) SING.stop(); TK.song = null; }
window.startSong = startSong;
// big picture cue for the current song line: bounces on every note
const SONG_PIC = { bell: '🔔', sleigh: '🛷', cake: '🎂', balloon: '🎈', snow: '⛄', star: '⭐', tree: '🎄', tooth: '🦷', sparkle: '✨', toy: '🧸', heart: '💖', flower: '🌸', candle: '🕯️', hat: '🧢', scarf: '🧣', gloves: '🧤', rain: '🌧️', boots: '🥾', sun: '☀️', shades: '🕶️', water: '💧' };
function drawSongCue() {
  const s = TK.song; if (!s || !s.step) return; const e = SONG_PIC[s.step.pic]; if (!e) return;
  const k = Math.max(0, 1 - (now() - (s.pulse || 0)) / 220), r = 70 * (1 + .25 * k);
  cx.save(); cx.font = Math.round(r) + 'px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.globalAlpha = s.step.who === 'child' ? .55 : 1; cx.fillText(e, VW - 150, VH * .42 - 30 * k); cx.restore();
}
function tapBoltGesture(kind) {
  const R = TK.rig; lastInput = now();
  if (R.asleep || voiceBusy()) { R.antV += 14; return; }
  playReply(DIR.touch(kind));
}
window.tapBoltGesture = tapBoltGesture;
// two big picture answers float either side of Bolt's head
function choiceIcon(c, x, y, r) {
  const [kind, slot] = c;
  if (kind === 'color') { const P = typeof COLOR_PAL[slot] === 'number' ? COLORS[COLOR_PAL[slot]] : COLOR_PAL[slot]; glossBall(x, y, r * .62, P.base); return; }
  const EMO = { dog: '🐶', cat: '🐱', dinosaur: '🦖', lion: '🦁', duck: '🦆', cow: '🐮', cookie: '🍪', apple: '🍎', happy: '😀', sad: '😢', jump: '🦘', yes: '👍', no: '👎' };
  if (kind === 'game') {
    if (slot === 'rocket') { cx.save(); cx.translate(x, y); cx.scale(r / 40, r / 40); drawRocketIcon(); cx.restore(); }
    else if (slot === 'dance') drawIcon('music', x, y, r / 40);
    else if (slot === 'gobble') { drawItem('bolt', x - r * .2, y + r * .1, r * .8, -.3); drawItem('nut', x + r * .28, y - r * .15, r * .55); }
    else if (slot === 'hero') { drawBoltHeadFace(x, y + r * .05, r / 150, 'determined'); }
    return;
  }
  if (kind === 'dance') { drawIcon('music', x, y, r / 40); return; }
  if (kind === 'rocket') { cx.save(); cx.translate(x, y); cx.scale(r / 40, r / 40); drawRocketIcon(); cx.restore(); return; }
  if (kind === 'sing') { cx.save(); txt('♪', x, y, r * 1.1, '#fff', { lw: 6 }); cx.restore(); return; }
  const e = EMO[slot || kind]; if (e) { cx.save(); cx.font = Math.round(r * 1.05) + 'px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(e, x, y + r * .05); cx.restore(); }
}
function drawChoice(bx, T) {
  const ch = TK.choice; if (!ch) return;
  const k = clamp((now() - ch.t0) / 350, 0, 1), s = easeBack(k), n = ch.bt.length, cols = ['#5ad1ff', '#ffb347', '#9be564', '#ff7ac6'];
  ch.bt.forEach((b, i) => {
    const x = 150 + Math.sin(T * 2.2 + i * 2) * 6, y = (n === 2 ? (i ? 445 : 205) : 120 + i * (440 / Math.max(1, n - 1)) * (n > 4 ? .8 : 1)) + Math.sin(T * 3 + i * 2) * 8, r = (n > 3 ? 70 : 92) * s * (pressed('ch' + i) ? .92 : 1);
    if (r < 2) return;
    glow(x, y, r * 1.9, i % 2 ? 'rgba(255,200,90,1)' : 'rgba(120,255,250,1)', .45 + .15 * Math.sin(T * 5 + i * 3));
    glossBall(x, y, r, cols[i % 4], { rim: 'rgba(255,255,255,.95)' });
    if (b.e) { cx.save(); cx.font = Math.round(r * .8) + 'px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(b.e, x, y + r * .05); cx.restore(); }
    BTN.push({ id: 'ch' + i, x, y, r: r + 12, cb: () => choiceTap(i) });
  });
}
// the big round button on the right: hands-free = start talking / shows he is listening; hold mode = hold to talk
function drawTalkButton(T) {
  const mx = VW - 210, my = 330, mr = 120, hold = SV.talkMode === 'hold';
  const listening = hold ? (MIC.hold || pressed('mic')) : (TK.conv && !TK.rig.asleep && MIC.on);
  const turnLive = TK.turn && !TK.turn.answered && MIC.feeding;
  for (let i = 0; i < 3; i++) { const k = ((T * (listening ? 1.4 : .5)) + i / 3) % 1; cx.strokeStyle = (listening ? 'rgba(120,255,250,' : 'rgba(255,170,150,') + ((listening ? .7 : .35) * (1 - k)) + ')'; cx.lineWidth = 6; cx.beginPath(); cx.arc(mx, my, mr + 10 + k * 70 + (turnLive ? MIC.level * 80 : 0), 0, TAU); cx.stroke(); }
  glow(mx, my, mr * 1.7, listening ? 'rgba(90,255,240,1)' : 'rgba(255,90,70,1)', listening ? .55 : .35);
  const ms = pressed('mic') ? .9 : 1 + Math.sin(T * 3) * .02 + (turnLive ? MIC.level * .25 : 0);
  glossBall(mx, my, mr * ms, VOSK.state === 'failed' || MIC.denied ? '#b0657a' : listening ? '#1fc8c0' : '#ff4436', { rim: 'rgba(255,230,220,.9)' });
  drawIcon('mic', mx, my + 4, ms * 1.45);
  if (VOSK.state === 'failed') txt("Bolt couldn't get his ears. Tap me to try again!", mx, my + mr + 44, 20, '#fff', { lw: 5 });
  if (VOSK.state === 'loading' || VOSK.state === 'idle') {
    txt('Bolt is getting his ears... ' + Math.round(VOSK.prog * 100) + '%', mx, my + mr + 86, 20, '#fff', { lw: 5 });
    cx.strokeStyle = 'rgba(255,255,255,.25)'; cx.lineWidth = 12; cx.beginPath(); cx.arc(mx, my, mr + 18, 0, TAU); cx.stroke();
    cx.strokeStyle = '#7ffff7'; cx.lineCap = 'round'; cx.beginPath(); cx.arc(mx, my, mr + 18, -PI / 2, -PI / 2 + TAU * Math.max(.04, VOSK.prog)); cx.stroke();
    for (let i = 0; i < 3; i++) circ(mx - 24 + i * 24, my + mr + 52, 7 + 3 * Math.sin(T * 6 - i), '#7ffff7');
  }
  BTN.push({ id: 'mic', x: mx, y: my, r: mr + 10, cb: () => {}, down: () => micDown(), up: () => micUp() });
}
function idleSleepCheck(R) {
  if (!R.asleep && !voiceBusy() && !R.move && now() - lastInput > 60000) {
    R.asleep = true; rigAct(R, 'sleep', 999, 'asleep'); R.asleep = true; say('b_sleepy'); if (M) M.hold(true); TK.napUntil = 0; R.sleepSnore = now();
  }
  if (R.asleep && scr !== 'talk' && now() - (R.sleepSnore || 0) > 3200) { R.sleepSnore = now(); sfx('snore'); }
}
// ---------------- debug overlay (parent corner -> "Show talk debug") ----------------
let dbgDirty = true, dbgLast = 0;
function dbgShow(on) { TK.dbgOn = !!on; const el = document.getElementById('dbg'); if (el) el.style.display = on ? 'block' : 'none'; dbgDirty = true; }
function dbgTick() {
  const el = document.getElementById('dbg'); if (!el || !TK.dbgOn || now() - dbgLast < 100) return; dbgLast = now();
  const L = TK.lat, avg = (k) => { const v = L.map(x => x[k]).filter(x => typeof x === 'number'); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : '-'; };
  const T = TK.turn, bar = n => '█'.repeat(Math.max(0, Math.min(20, Math.round(n))));
  const rows = L.slice(-6).reverse().map(x => `<tr><td>${esc(x.heard || '∅')}</td><td>${esc(x.intent)}</td><td>${x.conf}</td><td>${x.react ?? '-'}</td><td>${x.endToVoice ?? '-'}</td><td>${x.how}</td></tr>`).join('');
  el.innerHTML = `<b>Bolt talk debug</b> · mode ${SV.talkMode || 'conv'} · engine <b>${ENG.state}</b> · mic ${MIC.on ? 'ON' : 'off'} · vosk ${VOSK.state}${botBusy() ? ' · <i>Bolt speaking: mic ignored</i>' : ''}<br>
  level ${ENG.db.toFixed(0)} dB ${bar((ENG.db + 70) / 3)}<br>floor ${ENG.floor.toFixed(0)} · on ${ENG.thrOn.toFixed(0)} · off ${ENG.thrOff.toFixed(0)} · wait ${ENG.o.hang}/${ENG.o.fastHang} ms<br>
  hearing: <b>${esc(T && !T.answered ? T.partial || '…' : '')}</b> ${TK.choice ? '· waiting for: ' + TK.choice.bt.map(b => b.e).join(' / ') : ''}<br>
  avg react ${avg('react')} ms · avg reply ${avg('endToVoice')} ms (after the child stops)
  <table><tr><th>heard</th><th>intent</th><th>conf</th><th>react</th><th>reply</th><th>via</th></tr>${rows}</table>`;
}
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
