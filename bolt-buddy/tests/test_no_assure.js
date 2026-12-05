'use strict';
// Anton's rule (2026-11-26): Bolty is a play robot. He never comforts, reassures, promises, or claims things he can't know,
// and never says love/friend/buddy/hug/heart. Fails if any line (js/clips.js text, content/lines.json) contains a banned phrase.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const texts = {};
for (const m of fs.readFileSync(path.join(root, 'js/clips.js'), 'utf8').matchAll(/^"([^"]+)":\["((?:[^"\\]|\\.)*)",/gm)) texts['clips.js:' + m[1]] = m[2];
(function walk(o, p) { for (const k in o) { if (typeof o[k] === 'string') texts['lines.json:' + p + k] = o[k]; else if (o[k] && typeof o[k] === 'object') walk(o[k], p + k + '.'); } })(JSON.parse(fs.readFileSync(path.join(root, 'content/lines.json'), 'utf8')), '');

const BANNED = [
  /I'?m (right )?here\b/i, /\bright here\b/i, /\bI am here\b/i, /you'?re safe/i, /you are safe/i, /safe with me/i, /keep us safe/i,
  /they love/i, /\blove\b/i, /\bfriends?\b/i, /\bbuddy\b/i, /\bhugs?\b/i, /\bhearts?\b/i,
  /they'?ll be back/i, /they will (be back|help)/i, /\bbe back\b/i, /float away/i, /still think you'?re/i,
  /I'?ll (be|stay)\b/i, /stay with you/i, /don'?t worry/i, /it'?s (okay|ok) to (feel|miss|be)/i,
  /\bbreathe\b/i, /big (slow )?breath/i, /take a breath/i, /feelings?\b/i,
];
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (info ? '  ' + info : '')); } }

const ids = Object.keys(texts);
t('scanned a real number of lines (' + ids.length + ')', ids.length > 500);
for (const re of BANNED) {
  const hits = ids.filter(k => re.test(texts[k]) && !/^clips\.js:gn_/.test(k) && !/^lines\.json:.*\.?gn_/.test(k));   // goodnight wind-down breaths are bedtime, not comfort
  t('no line matches ' + re, hits.length === 0, hits.slice(0, 6).map(k => k + ' "' + texts[k] + '"').join(' | '));
}
// hurt / danger lines: ONLY a short go-tell-a-grown-up line
for (const k of ids.filter(k => /(^|[:.])(hp_|gu_\d|hu_gu|fe_sc)/.test(k))) {
  const s = texts[k];
  t('hurt/danger line is short and says grown-up: ' + k, /grown-up|mommy or daddy/i.test(s) && s.split(/\s+/).length <= 12, '"' + s + '"');
}
// missing-someone lines are play redirects
for (const k of ids.filter(k => /^clips\.js:ms_/.test(k))) t('missing-someone line is a play redirect: ' + k, /game|dance|play|Rocket|Gobble/i.test(texts[k]), '"' + texts[k] + '"');
// Gobble naming: no "Bolty Gobble" / "Bolt Gobble" in anything the child sees or hears
t('no "Bolty Gobble"/"Bolt Gobble" in any line', !ids.some(k => /bolty? gobble/i.test(texts[k])));
for (const f of ['js/screens.js', 'index.html', 'manifest.webmanifest']) t('no "Bolty Gobble"/"Bolt Gobble" in ' + f, !/bolty? gobble/i.test(fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\/.*$/gm, '')));
t('intents still recognise gobble, bolty gobble, bolt gobble', ['gobble', 'bolty gobble', 'bolt gobble'].every(p => fs.readFileSync(path.join(root, 'js/intents.js'), 'utf8').includes("'" + p + "'")));
// reachable lines only (Anton rule, Red 2026-12-05): no "It's okay!"/"That's okay!" (sorry), "Don't cry!" (Boo joke), "I live in the screen!" (where are you)
{ const dj = fs.readFileSync(path.join(root, 'js/dialog.js'), 'utf8').replace(/^\s*const BOLT_ONLY = .*$/m, '');   // name-filter list, not a play list
  for (const id of ['so_1', 'so_3', 'wr_3', 'kj_boo', 'kj_boo_p']) t('dialog never plays ' + id + ' "' + (texts['clips.js:' + id] || '') + '"', !new RegExp("['\"]" + id + "['\"]").test(dj));
  const sorry = (dj.match(/sorry: \[([^\]]*)\]/) || [])[1] || '', where = (dj.match(/whereru: \[([^\]]*)\]/) || [])[1] || '';
  t('sorry and where-are-you replies include a play redirect', [sorry, where].every(l => l.split(',').map(x => x.trim().replace(/'/g, '')).some(id => /play/i.test(texts['clips.js:' + id] || ''))), sorry + ' / ' + where); }
console.log('no_assure: ' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
