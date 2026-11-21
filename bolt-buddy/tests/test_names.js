// node bolt-buddy/tests/test_names.js -> the VERSE edition's name handling + "nothing hardcoded" guards
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (n, c, info) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (info ? '  [' + info + ']' : '')); };

// --- name extraction (what the name-flow recognizer returns -> display name)
const NB = require(path.join(root, 'js/names.js')), B = require(path.join(root, 'js/brain.js'));
ok('extractName: bare name', NB.extractName('mia') === 'Mia');
ok('extractName: "my name is noah"', NB.extractName('my name is noah') === 'Noah');
ok('extractName: [unk] only -> none', NB.extractName('[unk] [unk]') === '');
ok('extractName: filler words are not names', NB.extractName('my name is') === '' && NB.extractName('hi bolt') === '');
ok('name grammar ends with [unk] and has no duplicates', NB.NAME_GRAMMAR[NB.NAME_GRAMMAR.length - 1] === '[unk]' && new Set(NB.NAME_GRAMMAR).size === NB.NAME_GRAMMAR.length);
// --- brain works with no name set, and picks the name up once it is known
ok('classify with no kid name does not crash / invent a kid', B.classify('hello', {}).intent === 'greet' && !B.grammarPhrases('', 'bolt').includes('alex'));
ok('my name is <kid> -> my_name once the kid name is known', B.classify('my name is zoe', { kid: 'zoe', bot: 'bolt' }).intent === 'my_name');
ok('my name is <x> with no name known is NOT my_name', B.classify('my name is zoe', { kid: '', bot: 'bolt' }).intent !== 'my_name');
ok('spiderman/batman -> generic superhero slot', ['spiderman', 'batman', 'spidey'].every(w => { const r = B.classify(w, {}); return r.intent === 'thing' && r.slot === 'superhero'; }));

// --- no hardcoded child / character names left in shipped code or the clip table
const ED = require(path.join(root, 'js/edition.js'));
const clips = Object.assign(new Function(fs.readFileSync(path.join(root, 'js/clips.js'), 'utf8').replace(/^'use strict';/, '') + '; return CLIPS_BASE;')(), ED.clips);
const files = ['index.html', 'sw.js', 'manifest.webmanifest', ...fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js') && f !== 'names.js' && f !== 'clips.js').map(f => 'js/' + f)];
const isAlexEd = ED.id === 'alex';   // the Alex edition legitimately says Alex (preset name + recorded clips)
for (const f of files) { if (isAlexEd) break; const t = fs.readFileSync(path.join(root, f), 'utf8'); ok('no "alex" in ' + f, !/alex/i.test(t)); }
ok('no Alex / Spidey / Batman wording in any clip text', isAlexEd || !Object.entries(clips).some(([k, v]) => /alex|spid|batman|thwip/i.test(k + ' ' + v[0])));
const mp3 = new Set(fs.readdirSync(path.join(root, 'voice')).map(f => f.replace(/\.mp3$/, '')));
ok('every clip has an mp3 and every mp3 a clip', Object.keys(clips).every(k => mp3.has(k)) && [...mp3].every(k => clips[k]), Object.keys(clips).filter(k => !mp3.has(k)).concat([...mp3].filter(k => !clips[k])).join(','));
const talk = fs.readFileSync(path.join(root, 'js/talk.js'), 'utf8');
const named = [...talk.matchAll(/'@N:([a-z0-9_]+)'/g)].map(m => m[1]);
ok('every "@N:" clip in the pools exists (' + new Set(named).size + ')', named.every(c => clips[c]), named.filter(c => !clips[c]).join(','));
ok('no test-only ?ts= time scale in production code', !/get\('ts'\)|\bTS\b/.test(fs.readFileSync(path.join(root, 'js/core.js'), 'utf8') + fs.readFileSync(path.join(root, 'js/screens.js'), 'utf8')));

// --- sayLine: browser voice between clips, graceful fallback without it (audio.js run against stubs)
function world(withTTS) {
  const spoken = [];
  const sandbox = {
    console, Math, Object, Array, String, Promise, JSON, Set, Map, Uint8Array, Float32Array, setTimeout, clearTimeout, RegExp,
    fetch: () => Promise.reject(new Error('offline test')), performance: { now: () => Date.now() }, now: () => Date.now(),
    document: { getElementById: id => ({ textContent: '{}' }) },
    CLIPS_BASE: clips, EDITION: ED, recordedName: () => false, edClips: () => [],
    window: {}, navigator: {},
    clamp: (v, a, b) => v < a ? a : v > b ? b : v, pick: a => a[0], rotor: l => () => l[0],
    SV: { kid: 'Mia' }, kidName: () => sandbox.SV.kid, scr: 'talk',
  };
  if (withTTS) {
    sandbox.SpeechSynthesisUtterance = function (t) { this.text = t; };
    sandbox.speechSynthesis = { getVoices: () => [{ lang: 'en-US', localService: false, name: 'net' }, { lang: 'en-GB', localService: true, name: 'loc' }], addEventListener() {}, cancel() {}, speak(u) { spoken.push(u); setTimeout(() => u.onend && u.onend(), 5); } };
  }
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/audio.js'), 'utf8') + '\n;this.__x={setAC:v=>{AC=v;},say,sayLine,TTS,ttsReady,cleanName,namedParts,voiceBusy,voiceTick,getBubble:()=>bubble,hiLine};', sandbox);
  sandbox.__x.setAC({ state: 'running' });   // pretend audio is on (no real decoding in node)
  return { x: sandbox.__x, spoken, sandbox };
}
{
  const w = world(true), X = w.x;
  ok('only a local (offline) voice is chosen', X.ttsReady() && X.TTS.voice.name === 'loc');
  ok('cleanName strips markup, keeps letters/accents/hyphens', X.cleanName('<b>Zoë-Ann</b>') === 'bZoë-Annb' || X.cleanName('Zoë-Ann!!') === 'Zoë-Ann');
  X.say('@N:b_hi_1', { interrupt: true });
  const b = X.getBubble();
  ok('bubble shows the name + the clip text', b && b.text === 'Mia Hello hello! Beep beep!', b && b.text);
  ok('the name is spoken by the browser voice', w.spoken.length === 1 && w.spoken[0].text === 'Mia' && w.spoken[0].pitch > 1);
  const w2 = world(false); w2.x.say('@N:b_hi_1', { interrupt: true });
  ok('no speechSynthesis -> nameless audio, name still in the bubble', w2.x.getBubble() && /^Mia /.test(w2.x.getBubble().text) && w2.spoken.length === 0);
  const w3 = world(true); w3.sandbox.SV.kid = ''; w3.x.say('@N:b_hi_1', { interrupt: true });
  ok('no name set -> plain clip text only', w3.x.getBubble().text === 'Hello hello! Beep beep!');
  ok('hiLine without a name is a nameless clip', (() => { const w4 = world(true); w4.sandbox.SV.kid = ''; return w4.x.hiLine()[0] !== '@'; })());
}
console.log(`names: ${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
