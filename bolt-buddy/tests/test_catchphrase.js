// node bolt-buddy/tests/test_catchphrase.js -> Bolty's "Wow, that's nuts!" cap logic (js/catchcap.js) + wiring checks.
const fs = require('fs'), path = require('path');
const CC = require('../js/catchcap.js');
let pass = 0, fail = 0; const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + x : '')); };
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sim = (seed, minutes, momentEveryS, chanceAll) => {   // a play session: one "moment" every N seconds
  let t = 1e6; const C = CC.Catchphrase({ now: () => t, rng: chanceAll ? () => 0 : mulberry(seed) }); const fired = [];
  const trig = ['rocket_land', 'hero_finish', 'gobble_done', 'level_up', 'surprise'];
  for (let s = 0; s <= minutes * 60; s += momentEveryS) { t = 1e6 + s * 1000; const h = C.consider(trig[(s / momentEveryS) % trig.length | 0], ['cp_nuts_1', 'cp_nuts_2', 'cp_nuts_3']); if (h) fired.push({ s, id: h.id }); }
  return { C, fired };
};

// 1. nothing in the first 45 s, even if every moment is a guaranteed hit
{ const { fired } = sim(1, 1, 5, true); ok('never in the first 90 s', fired.every(f => f.s >= 90), JSON.stringify(fired.map(f => f.s))); }
// 2. max 3 per session, however long and eventful
{ const { fired } = sim(2, 60, 20, true); ok('max 3 per session (60 min, a moment every 20 s, chance forced)', fired.length === 3, fired.length); }
// 3. at least 150 s apart
{ const { fired } = sim(3, 30, 10, true); let g = Infinity; for (let i = 1; i < fired.length; i++) g = Math.min(g, fired[i].s - fired[i - 1].s); ok('at least 4 min between two', fired.length < 2 || g >= 240, 'min gap ' + g + ' s'); }
// 4. never twice in a row: at least one other moment between two (even with the time gap set to 0)
{ let t = 1e6; const C = CC.Catchphrase({ now: () => t, rng: () => 0, limits: { gapMs: 0, firstMs: 0, max: 99 } }); const seq = [];
  for (let i = 0; i < 12; i++) { t += 1000; seq.push(!!C.consider('level_up', ['cp_nuts_1', 'cp_nuts_2'])); }
  ok('never on two moments in a row (gap rule off)', !seq.some((v, i) => v && seq[i - 1]), seq.map(v => v ? 'X' : '.').join('')); }
// 5. the same variant never twice in a row
{ let t = 1e6; const C = CC.Catchphrase({ now: () => t, rng: mulberry(9), limits: { gapMs: 0, firstMs: 0, max: 99, minMoments: 1 } }); const ids = [];
  for (let i = 0; i < 40; i++) { t += 1000; const h = C.consider('test', ['cp_nuts_1', 'cp_nuts_2', 'cp_nuts_3']); if (h) ids.push(h.id); }
  ok('same variant is never repeated back to back', ids.length > 5 && ids.every((v, i) => !i || v !== ids[i - 1]), ids.join()); }
// 6. with only one rendered variant it still works (and may repeat: nothing else to pick)
{ let t = 1e6; const C = CC.Catchphrase({ now: () => t, rng: () => 0, limits: { firstMs: 0 } }); t += 1; ok('one rendered variant is fine', C.consider('level_up', ['cp_nuts_1']).id === 'cp_nuts_1'); }
// 7. no rendered clip yet (before Hark renders): still fires, with a default id, timing and text
{ let t = 1e6; const C = CC.Catchphrase({ now: () => t, rng: () => 0, limits: { firstMs: 0 } }); t += 1; const h = C.consider('level_up', []); ok('no clips rendered -> still a hit with text + timing', !!h && CC.IDS.includes(h.id) && h.at > 0 && /nuts/.test(h.text), JSON.stringify(h)); }
// 8. it is "about once every few minutes": realistic 20-minute session, moments every 40 s, real chances -> over many seeds the average is 1-3 per 20 min, never > 3
{ let tot = 0, mx = 0, n = 300; for (let s = 1; s <= n; s++) { const { fired } = sim(s, 20, 40, false); tot += fired.length; mx = Math.max(mx, fired.length); }
  const avg = tot / n; ok('20 min of play: average ' + avg.toFixed(2) + ' (want 1-3), max ' + mx, avg >= 1 && avg <= 3 && mx <= 3); }
// 9. a quiet session (few moments) rarely gets it at all: 3 minutes, a moment every 60 s
{ let hit = 0, n = 300; for (let s = 1; s <= n; s++) if (sim(s, 3, 60, false).fired.length) hit++; ok('3 quiet minutes: ' + Math.round(hit / n * 100) + '% of sessions get one (want < 75%)', hit / n < .75); }
// 10. the lines + timing table are complete and the voice list has them
{ const VL = path.join(__dirname, '../../docs/bolty_lines.json'), L = fs.existsSync(VL) ? JSON.parse(fs.readFileSync(VL, 'utf8')) : Object.fromEntries(CC.IDS.map(id => [id, ['B', CC.TEXT[id]]])),   /* the voice list lives in the VERSE repo's docs/; Alex's repo ships the rendered clips only */ LJ = JSON.parse(fs.readFileSync(path.join(__dirname, '../content/lines.json'), 'utf8')).catchphrase;
  ok('every catchphrase id has text, a nuts timing, a Bolty voice line and a lines.json row', CC.IDS.every(id => CC.TEXT[id] && CC.NUTS_AT[id] > 0 && L[id] && L[id][0] === 'B' && L[id][1] === CC.TEXT[id] && LJ[id] === CC.TEXT[id]));
  ok('every catchphrase says "nuts"', CC.IDS.every(id => /\bnuts\b/i.test(CC.TEXT[id]))); }
// 11. wiring: the script is loaded, the effect + sfx exist, __bb.lastCatchphrase is exposed, reduced motion is honoured
{ const rd = f => fs.readFileSync(path.join(__dirname, '../' + f), 'utf8'), html = rd('index.html'), nuts = rd('js/nuts.js'), scr = rd('js/screens.js'), aud = rd('js/audio.js'), core = rd('js/core.js');
  ok('index.html loads catchcap.js before nuts.js', html.indexOf('js/catchcap.js') > 0 && html.indexOf('js/nuts.js') > html.indexOf('js/catchcap.js'));
  ok('drawFx knows the hw particle; audio has a clink sfx', /f\.k === 'hw'/.test(core) && /case 'clink'/.test(aud));
  ok('window.__bb.lastCatchphrase is exposed', /get lastCatchphrase\(\)/.test(scr));
  ok('reduced motion: fewer, smaller, no spin', /RM \? 4/.test(nuts) && /vr: RM \? 0/.test(nuts));
  ok('no new image files: effect drawn in code', !/\.(png|webp|jpg)/.test(nuts)); }
// 12. tone rule: the catchphrase has no affection words
{ const bad = /love|friend|buddy|hug|heart|kiss|dear/i; ok('no affection words in the catchphrase lines', CC.IDS.every(id => !bad.test(CC.TEXT[id]))); }
console.log('catchphrase: ' + pass + '/' + (pass + fail) + ' passed'); process.exit(fail ? 1 : 0);
