'use strict';
// Robot-name edition switch (EDITION.botName / botNameClips, js/audio.js VFILE): with this edition's name, no clip the robot can say or show
// carries the other edition's name, every remapped clip has its mp3, and flipping the name to 'Bolty' falls back to the shared Bolty clips.
const fs = require('fs'), path = require('path'); const R = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (n, c, d) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || !d ? '' : '  [' + d + ']')); };
const ED = require(path.join(R, 'js/edition.js'));
const BASE = new Function(fs.readFileSync(path.join(R, 'js/clips.js'), 'utf8').replace(/^'use strict';/, '') + '; return CLIPS_BASE;')();
function resolve(name) {   // mirrors js/audio.js
  const C = Object.assign({}, BASE, ED.clips || {}), VF = {};
  for (const [id, alt] of Object.entries(((ED.botNameClips || {})[name]) || {})) if (C[id] && C[alt]) { C[id] = C[alt]; VF[id] = alt; }
  return { C, VF };
}
const name = ED.botName || 'Bolty', other = name === 'Bolty' ? 'Bolt' : 'Bolty';
{ const { C, VF } = resolve(name), re = new RegExp('\\b' + other + '\\b');
  const bad = Object.entries(C).filter(([id, v]) => !/^bt_/.test(id) && re.test(v[0]) && !(other === 'Bolt' && /nuts and bolts|lightning bolt/i.test(v[0])));
  ok(name + ' edition: no sayable clip says "' + other + '" (' + bad.length + ')', bad.length === 0, bad.slice(0, 8).map(b => b[0] + ': ' + b[1][0]).join(' | '));
  const miss = Object.entries(VF).filter(([id, f]) => !fs.existsSync(path.join(R, 'voice', f + '.mp3')));
  ok('every remapped clip has its mp3 (' + Object.keys(VF).length + ' remapped)', miss.length === 0, miss.join(','));
  const unmapped = Object.keys((ED.botNameClips || {})[name] || {}).filter(id => !VF[id]);
  ok('every botNameClips entry applies (shared id and edition row both exist)', unmapped.length === 0, unmapped.join(',')); }
{ const { VF } = resolve('Bolty'); ok("botName 'Bolty' uses the shared Bolty clips (no remap)", Object.keys(VF).length === 0); }
{ const core = fs.readFileSync(path.join(R, 'js/core.js'), 'utf8');
  ok('save migration: a default Bolt/Bolty name follows the edition name, a custom one stays', /\^bolty\?\$/.test(core) && /SV\.bot = BOT_NAME/.test(core));
  const js = ['talk.js', 'screens.js', 'core.js', 'songs.js'].map(f => fs.readFileSync(path.join(R, 'js', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s\/\/[^\n]*/g, '')).join('\n');
  const hard = (js.match(/['"`][^'"`\n]*\bBolty\b[^'"`\n]*['"`]/g) || []).filter(s => !/^['"`]Bolty['"`]$/.test(s));
  ok('no hard-coded "Bolty" strings in on-screen code (' + hard.length + ')', hard.length === 0, hard.join(' | ')); }
if (ED.id === 'alex') { const sw = fs.readFileSync(path.join(R, 'sw.js'), 'utf8');
  ok("alex: speech-model cache name pinned to live (no 47 MB re-download)", /const VCACHE='arcade-bolt-buddy-vosk-4eef59f4b4'/.test(sw)); }
console.log('botname: ' + pass + '/' + (pass + fail) + ' passed'); if (fail) process.exitCode = 1;
