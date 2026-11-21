const S = require('../js/songs.js'); let p = 0, f = 0; const ok = (n, c, i) => { c ? p++ : f++; console.log((c ? 'PASS ' : 'FAIL ') + n + (i ? ' [' + i + ']' : '')); };
for (const s of Object.values(S.SONGS)) s.phrases.forEach((ph, i) => { const b = S.phraseBeats(ph); ok(s.id + ' phrase ' + i + ' fills whole bars', b % s.beats === 0, b); });
ok('A4 = 440', Math.abs(S.hz('A4') - 440) < .01); ok('C4 = 261.6', Math.abs(S.hz('C4') - 261.63) < .05); ok('rest = 0', S.hz('-') === 0);
const pl = S.plan(S.SONGS.jingle, { callResponse: true }), pn = S.plan(S.SONGS.jingle, {});
ok('call-response doubles length', Math.abs(pl.total - 2 * pn.total) < 1e-9, pl.total + '/' + pn.total);
ok('learn mode is slower', S.plan(S.SONGS.jingle, { learn: true }).total > pn.total * 1.5);
ok('events monotonic', pn.steps.every(s => s.events.every((e, i, a) => !i || e.t > a[i - 1].t)));
ok('season lookup', S.forSeason('christmas').some(x => x.id === 'jingle') && S.forSeason('birthday')[0].id === 'birthday');
console.log(`songs: ${p}/${p + f} passed`); if (f) process.exit(1);
