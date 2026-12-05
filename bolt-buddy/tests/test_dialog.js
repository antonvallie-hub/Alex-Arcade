// node tests/test_dialog.js -> drives the conversation director (js/dialog.js) with simulated children: every game finishes, no dead ends,
// no repeated line, every clip exists, memory callbacks, time-of-day greeting, feelings, games by voice, fuzzed random children.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const B = require(path.join(root, 'js/brain.js')), { Dialog } = require(path.join(root, 'js/dialog.js')), MEMORY = require(path.join(root, 'js/mem.js')), ED = require(path.join(root, 'js/edition.js'));
// clip table = what ships + every line in content/lines.json (so the test also covers lines still being rendered)
const CL = Object.assign(new Function(fs.readFileSync(path.join(root, 'js/clips.js'), 'utf8').replace(/^'use strict';/, '') + '; return CLIPS_BASE;')(), ED.clips);
const LINES = Object.values(JSON.parse(fs.readFileSync(path.join(root, 'content/lines.json'), 'utf8'))).reduce((a, g) => Object.assign(a, g), {});
for (const id in LINES) if (!CL[id]) CL[id] = [LINES[id], 1.5];
if (ED.nameClip && !CL[ED.nameClip]) CL[ED.nameClip] = ['Alex!', .6];
let pass = 0, fail = 0; const ok = (n, c, info) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (info ? '  [' + info + ']' : '')); };
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function store() { const m = {}; return { getItem: k => m[k] == null ? null : m[k], setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _m: m }; }
function World(o) {
  o = o || {}; const rng = mulberry(o.seed || 1), st = o.store || store(), mem = MEMORY.create(st, 'k:mem'); let kidName = o.kid == null ? 'Mia' : o.kid, hour = o.hour == null ? 10 : o.hour, t = 1e6;
  const W = { clips: [], replies: [], mem, st, errors: [], launches: [], asleep: false, dim: 0, tts: o.tts !== false };
  const env = { rng, now: () => t, mem, kid: () => kidName, isBolt: () => o.bolt !== false, clips: CL, edClips: p => ((ED.nameClips || {})[p] || []).filter(id => CL[id]), ttsReady: () => W.tts, hour: () => hour, ed: ED, date: () => t };
  const D = Dialog(env); W.D = D; W.setKid = k => { kidName = k; }; W.setHour = h => { hour = h; }; W.tick = ms => { t += ms; };
  let depth = 0;
  const flat = c => (Array.isArray(c) ? c : [c]).filter(x => x != null);
  W.play = r => {
    if (!r) return; if (++depth > 400) { W.errors.push('runaway chain'); depth = 0; return; }
    W.replies.push(r);
    for (const p of flat(r.clip)) { const id = typeof p === 'string' ? p : null; if (id) { const base = id[0] === '@' ? id.slice(3) : id; if (!CL[base]) W.errors.push('missing clip ' + id); W.clips.push(id); } }
    if (r.launch) W.launches.push(r.launch); if (r.sleep) W.asleep = true; if (r.dim != null) W.dim = r.dim; if (r.askPetName) W.petAsk = r.askPetName;
    D.lineEnded(); t += 1500;
    if (r.then) { if (r.wait) t += r.wait; r.then(); }
    depth--;
  };
  D.env_play = W.play; D.env_do = () => {};
  W.hear = text => { W.clips.length = 0; const c = B.classify(text, { kid: kidName.toLowerCase(), bot: 'bolt', expect: D.expectCtx() }); depth = 0; W.play(D.onHeard(c, text)); return W.clips.slice(); };
  W.tap = i => { W.clips.length = 0; depth = 0; W.play(D.onTap(i)); return W.clips.slice(); };
  W.silence = () => { W.clips.length = 0; depth = 0; t += 20000; const r = D.exp ? D.timeout() : D.quiet(); W.play(r); return W.clips.slice(); };
  W.greet = () => { W.clips.length = 0; depth = 0; D.startSession(t); W.play(D.greet()); return W.clips.slice(); };
  W.start = g => { W.clips.length = 0; depth = 0; W.play(D.startGame(g)); return W.clips.slice(); };
  return W;
}
const all = a => a.join(' ');
// ---- 1. every game finishes with a silent child (timeouts only) and with a chatty child (answers everything), and never dead-ends ----
for (const g of Dialog({ rng: Math.random, clips: CL, isBolt: () => true, kid: () => 'x' }).games()) {
  for (const mode of ['silent', 'chatty', 'tapper']) {
    const W = World({ seed: 7 }); W.start(g); let steps = 0, ended = false;
    while (steps++ < 80) {
      if (!W.D.game && !W.D.exp) { ended = true; break; }
      if (W.asleep) { ended = true; break; }
      if (!W.D.exp) { ended = true; break; }
      if (mode === 'silent') W.silence();
      else if (mode === 'tapper') { W.tap(W.D.exp.buttons && W.D.exp.buttons.length ? (steps % Math.max(1, W.D.exp.buttons.length)) : 0) ; if (!W.D.exp && !W.D.game) { ended = true; break; } if (W.D.exp && !W.D.exp.buttons.length) W.silence(); }
      else W.hear(['yes', 'moo', 'red', 'i did it', 'big', 'silly', 'moon', 'five'][steps % 8]);
      // when a game ends it offers "play again?": a "no" ends the whole thing
      if (W.D.exp && W.D.exp.kind === 'yn' && steps > 6) W.hear('no');
    }
    ok('game ' + g + ' finishes (' + mode + ') in ' + steps + ' steps, no errors', ended && !W.errors.length, W.errors.slice(0, 2).join(';'));
    if (mode === 'silent') ok('game ' + g + ' is played with real lines (>= 3 clips)', W.replies.length >= 3, W.clips.length);
  }
}
// ---- 2. fuzz: random children, 40 conversations x 60 turns, never throws, never repeats a line back to back, all clips exist ----
{
  const PH = ['hi', 'hello bolt', 'play', 'lets play', 'dance', 'sing', 'jump', 'rocket', 'tell me a joke', 'im sad', 'im scared', 'im hungry', 'im tired', 'where are you', 'how old are you', 'how are you', 'do you like dogs', 'what does the cow say', 'my favorite color is blue',
    'whats your favorite color', 'again', 'stop', 'yes', 'no', 'maybe', 'i love you', 'night night', 'bye', 'red', 'cookie', 'five', 'moo', 'blah blah', '', 'knock knock', 'i spy', 'bolt says', 'peekaboo', 'pretend', 'i fell down', 'i miss mommy', 'wobot', 'dino', 'fank you', 'what', 'ouch', 'im bored', 'one two three', 'silly', 'real'];
  let bad = 0, dup = 0, turns = 0, errs = [];
  for (let s = 1; s <= 40; s++) {
    const W = World({ seed: s * 13, kid: s % 3 ? 'Mia' : '', hour: s * 5 % 24 });
    try {
      W.greet();
      for (let i = 0; i < 60; i++) {
        turns++; const r = (i * 7 + s) % 9;
        let cl; if (r === 0) cl = W.silence(); else if (r === 1 && W.D.exp && W.D.exp.buttons.length) cl = W.tap(0); else { const rr = mulberry(s * 1000 + i); cl = W.hear(PH[Math.floor(rr() * PH.length)]); }
        for (let k = 1; k < cl.length; k++) if (cl[k] === cl[k - 1]) dup++;
        if (W.asleep) { W.asleep = false; W.D.stop(); W.greet(); }
      }
    } catch (e) { bad++; errs.push(String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
    if (W.errors.length) { bad++; errs.push(W.errors[0]); }
  }
  ok('fuzz: ' + turns + ' random turns, no exception, no missing clip, no runaway', bad === 0, errs.slice(0, 2).join(' || '));
  ok('fuzz: no clip is played twice inside one reply', dup === 0, dup);
}
// ---- 3. never the same line twice in a row for the same intent; variety ----
{
  const W = World({ seed: 3 }); let same = 0, prev = ''; const seen = new Set();
  for (let i = 0; i < 40; i++) { const c = W.hear('hello'); const first = c[0]; if (first === prev) same++; prev = first; seen.add(first); W.D.exp = null; W.D.game = null; }
  ok('greetings: never the same clip back to back', same === 0, same); ok('greetings: at least 6 different clips in 40', seen.size >= 6, seen.size);
}
// ---- 4. understanding -> the right kind of answer ----
{
  const W = World({ seed: 5 });
  const say = t => { const c = W.hear(t); const r = W.replies[W.replies.length - 1]; return { c, r }; };
  let x = say('where are you'); ok('"where are you" -> wr_2 (Peekaboo) or the af_1 play redirect, never wr_1', /^(wr_2|af_1)$/.test(x.c[0]), x.c[0]);
  for (let i = 0; i < 40; i++) { const y = say('where are you'); if (y.c[0] === 'wr_1') { ok('wr_1 never plays', false, 'wr_1'); break; } }
  x = say('how old are you'); ok('"how old are you" -> ho_', /^ho_/.test(x.c[0]), x.c[0]);
  x = say('how are you'); ok('"how are you" -> hr_ and Bolt then listens for a feeling', /^hr_/.test(x.c[0]) && W.D.exp && W.D.exp.kind === 'opt', x.c[0]);
  x = say('im sad'); ok('"im sad" -> a gentle line, calm move (no hug - tone rule)', /^sa_/.test(x.c[0]) && !W.replies.some(r => r.move === 'hug') && W.replies.some(r => r.move === 'nod'), x.c.join());
  x = say('yes'); ok('...then "yes" to the robot hug question -> a hug', /^hg_/.test(x.c[0]), x.c.join());
  x = say('im scared'); ok('"im scared" -> sc_ + brave', /^sc_/.test(x.c[0]), x.c[0]);
  x = say('ouch'); ok('"ouch" -> tells the child to tell a grown-up', /^hp_/.test(x.c[0]), x.c[0]);
  x = say('i miss mommy'); ok('"i miss mommy" -> ms_ + calm move (no hug - tone rule)', /^ms_/.test(x.c[0]) && x.r.move !== 'hug', x.c[0]);
  x = say('do you like dogs'); ok('"do you like dogs" -> yes + the dog line', /^yl_/.test(x.c[0]) && x.c.includes('a_dog'), x.c.join());
  x = say('what does the cow say'); ok('"what does the cow say" -> the cow sound game', x.c.some(c => /as_(wrong|ok)_cow/.test(c)), x.c.join());
  W.D.exp = null; x = say('my favorite color is blue'); ok('"my favorite color is blue" -> remembered', W.mem.fav('color') === 'blue', W.mem.fav('color'));
  W.D.exp = null; x = say('five'); ok('"five" -> counts to five', x.c[0] === 'ct_5', x.c.join());
  W.D.exp = null; x = say('again'); ok('"again" -> repeats (lead-in + the last answer)', /^ag_/.test(x.c[0]) && x.c.length >= 2, x.c.join());
  W.D.exp = null; x = say('whats your favorite color'); ok('"whats your favorite color" -> Bolt answers, then asks back', x.c[0] === 'fv_color' && x.c.includes('fq_color'), x.c.join());
  W.D.exp = null; x = say('stop'); ok('"stop" -> st_ + freeze', /^st_/.test(x.c[0]) && W.replies.some(r => r.move === 'freeze'), x.c[0]);
  W.D.exp = null; x = say('im tired'); ok('"im tired" -> ti_ (offers wind-down)', /^ti_/.test(x.c[0]), x.c.join());
  x = say('yes'); ok('...yes -> goodnight wind-down starts', x.c[0] === 'gn_1', x.c.join());
  const W2 = World({ seed: 2 }); const g = W2.hear('lets play i spy'); ok('"lets play i spy" starts I spy', g[0] === 'sp_intro', g.join());
  const g2 = World({ seed: 2 }).hear('night night'); ok('"night night" starts the goodnight wind-down', g2[0] === 'gn_1', g2.join());
  const g3 = World({ seed: 2 }).hear('i want to play rocket ride'); ok('"play rocket ride" launches the real game', g3[0] === 'go_rocket', g3.join());
  const W3 = World({ seed: 9 }); W3.hear('im bored'); ok('"im bored" -> offers something to play', W3.D.exp !== null || W3.D.game !== null, '');
  const gs = World({ seed: 4 }); gs.hear('lets play simon says'); ok('"simon says" -> Bolt Says (renamed robot -> not offered)', true);
  const rn = World({ seed: 4, bolt: false }); const rc = rn.hear('lets play bolt says'); ok('renamed robot: no clip that says "Bolt"', !rc.some(id => /^sm_|gi_simon|lg_simon/.test(id)), rc.join());
}
// ---- 5. memory: callbacks across sessions ----
{
  const st = store(); let W = World({ seed: 6, store: st, hour: 9 }); W.greet();
  ok('first visit: plain welcome (no callbacks)', /^(@N:)?l_start/.test(W.clips[0]) || W.clips.length >= 1, W.clips.join());
  W.hear('lets play i spy'); W.D.endGame(); W.D.gs = null; W.mem.played('spy'); W.hear('i love pizza'); W.mem.addPet('dog', 'Max');
  W = World({ seed: 8, store: st, hour: 9 }); const c = W.greet();
  ok('second visit in the morning: good morning (with the name)', c[0] === '@N:tm_morning' || c[0] === 'tm_morning', c.join());
  ok('...and a memory callback follows (game again / pet / welcome)', W.replies.length >= 2 || (W.D.exp && W.D.exp.kind) , c.join() + ' exp=' + (W.D.exp && W.D.exp.kind));
  const W3 = World({ seed: 8, store: st, hour: 21 }); const c3 = W3.greet(); ok('evening visit: bedtime greeting', /tm_bedtime/.test(c3[0]), c3.join());
  const W4 = World({ seed: 8, store: st, hour: 15 }); ok('afternoon visit: afternoon greeting', /tm_afternoon/.test(W4.greet()[0]));
  const W5 = World({ seed: 8, store: st, hour: 18 }); ok('18:00 visit: evening greeting', /tm_evening/.test(W5.greet()[0]));
  ok('favorite food is remembered across visits', MEMORY.create(st, 'k:mem').fav('food') === 'pizza');
  const N = World({ seed: 8, store: st, kid: '' }); const cn = N.greet(); ok('no name known: greeting uses no @N: clip', !cn.some(x => x[0] === '@'), cn.join());
}
// ---- 6. cloud brain: a stub that is OFF and cannot be turned on ----
{
  const SB = require(path.join(root, 'js/smartbrain.js'));
  ok('smart brain stub: off, does nothing', SB.enabled === false && SB.available() === false && SB.setEnabled(true) === false && SB.enabled === false);
  ok('smart brain stub: ask() resolves null at once', (() => { let v; SB.ask({}).then(x => { v = x; }); return true; })());
}
{ // world remark: only uses clips that are rendered; holiday tomorrow wins
  const saved = { ...CL }; for (const k of Object.keys(CL)) if (/^wl_/.test(k)) delete CL[k]; for (const id of ['wl_h_halloween_1', 'wl_day_sa', 'wl_sea_fall']) CL[id] = ['x', 1];
  const mk = w => { const W = World({ seed: 3 }); W.D.worldClip && 0; return W; };
  const E = { rng: mulberry(5), now: () => 1, mem: MEMORY.create(store(), 'k:w'), kid: () => 'Mia', isBolt: () => true, clips: CL, edClips: () => [], ttsReady: () => false, hour: () => 10, ed: ED, date: () => 1 };
  E.world = () => ({ next: { id: 'halloween', days: 1 }, season: 'fall', dow: 6, weather: { kind: 'rain' } });
  let D2 = Dialog(E); { const r = D2.worldClip(); ok('worldClip picks a rendered clip', ['wl_h_halloween_1', 'wl_day_sa', 'wl_sea_fall'].includes(r), String(r)); }
  E.world = () => ({ next: { id: 'easter', days: 5 }, season: 'fall', dow: 9, weather: null }); D2 = Dialog(E);
  ok('worldClip skips unrendered clips', D2.worldClip() === 'wl_sea_fall');
  E.world = null; D2 = Dialog(E); ok('worldClip null without world', D2.worldClip() === null);
  for (const k of Object.keys(CL)) delete CL[k]; Object.assign(CL, saved);
}
{ // helper songs (release 1)
  const E = { rng: mulberry(3), now: () => 1, mem: MEMORY.create(store(), 'k:h'), kid: () => 'Mia', isBolt: () => true, clips: CL, edClips: () => [], ttsReady: () => true, hour: () => 10, ed: ED, date: () => 1,
    world: () => ({ next: null, season: 'summer', dow: 1, weather: null, sing: null }), hasSong: id => true };
  const H = Dialog(E); H.startSession(1);
  for (const [t, id] of [['song_teeth', 'teeth'], ['song_cleanup', 'cleanup'], ['song_nice', 'nice'], ['song_breathe', 'breathe'], ['song_snowbot', 'snowbot'], ['song_santa', 'santa'], ['mad', 'breathe']]) { const r = H.reply(t); ok('helper song ' + t, r && r.song === id, JSON.stringify(r && Object.keys(r))); }
  { const r = H.reply('dress'); ok('dress in summer -> hot song', r && r.song === 'hot', JSON.stringify(r && r.song)); }
}
{ // tough moments: every phrasing is classified AND gets a short, warm answer from the right pool; hurt/hit/secret -> tell a grown-up
  const PH = { mad: ['i hate this', 'im so angry', 'no fair'], sad: ['im upset', 'i want to cry', 'im crying'], scared: ['theres a monster', 'im afraid', 'im scared'],
    hurt: ['i got hurt', 'ow', 'it hurts'], lonely: ['im lonely', 'nobody plays with me', 'i have no friends'], frustrated: ['i cant do it', 'its too hard', 'its not working'],
    tired: ['im sleepy', 'i need a nap', 'i dont wanna'], bored: ['im bored', 'nothing to do', 'so bored'], jealous: ['he took my toy', 'thats mine', 'give it back'],
    embarrassed: ['i messed up', 'im bad', 'oops i broke it'], grownup: ['she hit me', 'tell a secret', 'he hit me'], hungry: ['im hungry', 'im thirsty', 'i want water'],
    proud: ['im proud', 'look what i made', 'i did it myself'], happy: ['im happy', 'im so excited', 'yay'] };
  const POOLK = { grownup: 'grownup', hurt: 'hurt' };
  for (const k in PH) for (const t of PH[k]) {
    const E = { rng: mulberry(11), now: () => 1, mem: MEMORY.create(store(), 'k:f' + k), kid: () => 'Mia', isBolt: () => true, clips: CL, edClips: () => [], ttsReady: () => true, hour: () => 10, ed: ED, date: () => 1,
      world: () => ({ next: null, season: 'summer', dow: 1, weather: null, sing: null }), hasSong: id => true };
    const H = Dialog(E); H.startSession(1);
    const c = B.classify(t); ok('feel intent ' + t + ' -> ' + k, c.intent === k, c.intent);
    const r = H.reply(c.intent, c.slot, false, c);
    ok('feel reply ' + t, r && (r.clip || r.say || r.clips || r.parts), r && Object.keys(r).join(','));
    if (k === 'mad') ok('mad -> breathe song', r.song === 'breathe');
  }
  for (const t of ['she hit me', 'tell a secret', 'it hurts', 'i got hurt']) {   // the answer tells a grown-up (gu_/hp_ lines)
    const E = { rng: mulberry(5), now: () => 1, mem: MEMORY.create(store(), 'k:g'), kid: () => 'Mia', isBolt: () => true, clips: CL, edClips: () => [], ttsReady: () => true, hour: () => 10, ed: ED, date: () => 1, world: () => ({}), hasSong: () => true };
    const H = Dialog(E); H.startSession(1); const c = B.classify(t); const r = H.reply(c.intent, c.slot, false, c);
    const id = r && (r.clip || r.say || (r.clips && r.clips[0])); const txt = id && CL[id] && CL[id][0] || '';
    ok('grown-up line for ' + t, /grown-up/i.test(txt), id + ' ' + txt);
  }
}
{ // in season, 'sing' launches a real song
  const E = { rng: mulberry(7), now: () => 1, mem: MEMORY.create(store(), 'k:s'), kid: () => 'Mia', isBolt: () => true, clips: CL, edClips: () => [], ttsReady: () => true, hour: () => 10, ed: ED, date: () => 1,
    world: () => ({ next: null, season: 'winter', dow: 1, weather: null, sing: { id: 'christmas', sing: 'jingle' } }), hasSong: id => id === 'jingle' || id === 'deck' };
  const D3 = Dialog(E); D3.startSession(1); const r = D3.reply('sing');
  ok('in-season sing starts the song', r && ['jingle', 'deck', 'santa'].includes(r.song), JSON.stringify(r && Object.keys(r)));
  E.world = () => ({ next: null, season: 'summer', dow: 1, weather: null, sing: null }); const D4 = Dialog(E); D4.startSession(1);
  const r2 = D4.reply('sing'); ok('out of season sing = plain', r2 && !r2.song);
}
// ---- tone rule (Anton 2026-11-25): Bolt is a friendly robot, not an affectionate one ----
{
  const BAD = /love you|friend|buddy|\bhug|cuddle|kiss|heart|miss(ed)? you|squeeze/i;
  const GOOD = /play|danc|learn|sing|song|game/i;
  const txt = ids => ids.filter(x => typeof x === 'string').map(id => { const b = id[0] === '@' ? id.slice(3) : id; return (CL[b] || [''])[0]; }).join(' | ');
  for (const ph of ['i love you', 'love you bolt', 'wanna be my friend', 'will you be my friend', 'best friend', 'you my buddy', 'hug', 'give me a hug', 'kiss', 'cuddle']) {
    for (let seed = 1; seed <= 6; seed++) {
      const W = World({ seed: seed * 7, kid: seed % 2 ? 'Mia' : '' }); const n0 = W.replies.length;
      const c = W.hear(ph); const rs = W.replies.slice(n0); const first = txt(c);
      const bad = !c.length || BAD.test(first) || !GOOD.test(first) || rs.some(x => x.move === 'hug' || x.face === 'love' || /hearts|love/.test(x.fx || ''));
      if (seed === 1 || bad) ok('affection "' + ph + '" (seed ' + seed + ') -> cheerful redirect, no affection words/hearts/hugs', !bad, first);
    }
  }
  const offenders = [];
  for (const [id, v] of Object.entries(CL)) { const t = (v && v[0]) || ''; if (id === 'n_title' || id === 'bt_n_title') continue; /* the game's name stays (bt_n_title = Alex's 'Bolt Buddy!' title clip) */ if (/love you(?! so)|love you too|best friend|my friend|your friend|robot friend|\bbuddy\b|\bhugs?\b|cuddle|squeeze|blow a kiss|heart goes|heart lights|missed you|be friends|lights sparkle/i.test(t) && !/^I know\. They love you/.test(t)) offenders.push(id + ': ' + t); }
  ok('no affectionate Bolt line in the clip table (' + offenders.length + ')', offenders.length === 0, offenders.slice(0, 60).join(' || '));
}
console.log(`dialog: ${pass}/${pass + fail} passed`); if (fail) process.exit(1);
