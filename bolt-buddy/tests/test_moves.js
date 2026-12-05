'use strict';
// Every move name the code or dialog can hand the rig must resolve to a real MOVES entry (directly or via MOVE_ALIAS);
// an unknown move used to throw in rigPose every frame and blank the talk screen (found 2026-12-05: 'boing' on antenna tap).
const fs = require('fs'), path = require('path'); const R = path.join(__dirname, '..');
const bolt = fs.readFileSync(path.join(R, 'js/bolt.js'), 'utf8');
const body = bolt.slice(bolt.indexOf('const MOVES = {'), bolt.indexOf('Object.assign(MOVES, MOVES2);'));
const moves = new Set([...body.matchAll(/^\s*([a-zA-Z]+):\s*\(/gm)].map(m => m[1]));
const alias = Function('return ' + bolt.match(/const MOVE_ALIAS = (\{[^}]*\})/)[1])();
const src = fs.readdirSync(path.join(R, 'js')).map(f => fs.readFileSync(path.join(R, 'js', f), 'utf8')).join('\n');
const used = new Set([...src.matchAll(/move:\s*['"]([a-zA-Z]+)['"]/g), ...src.matchAll(/rigAct\([^,()]+,\s*['"]([a-zA-Z]+)['"]/g)].map(m => m[1]));
for (const m of src.matchAll(/move:\s*pick\(\[([^\]]*)\]\)/g)) for (const n of m[1].matchAll(/['"]([a-zA-Z]+)['"]/g)) used.add(n[1]);
const bad = [...used].filter(n => !moves.has(n) && !moves.has(alias[n]));
const badAlias = Object.entries(alias).filter(([k, v]) => !moves.has(v));
let pass = 0, fail = 0; const ok = (n, c, d) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || !d ? '' : '  [' + d + ']')); };
ok('rig has moves (' + moves.size + ')', moves.size > 30);
ok('every move name used resolves (' + used.size + ' used)', bad.length === 0, bad.join(','));
ok('every alias points at a real move', badAlias.length === 0, badAlias.map(a => a.join('->')).join(','));
ok('rigAct maps unknown names, rigPose guards', /if \(!MOVES\[name\]\) name = MOVE_ALIAS\[name\] \|\| 'hop'/.test(bolt) && /R\.move && !MOVES\[R\.move\]/.test(bolt));
console.log('moves: ' + pass + '/' + (pass + fail) + ' passed'); if (fail) process.exitCode = 1;
