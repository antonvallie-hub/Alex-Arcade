// node tests/test_world.js -> holiday math, seasons, countdown wording, weather cache/offline with stubbed fetch
const W = require('../js/world.js'); let p = 0, f = 0;
const ok = (n, c, i) => { c ? p++ : f++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  [' + i + ']')); };
const iso = ms => new Date(ms).toISOString().slice(0, 10);
ok('easter 2025', iso(W.easter(2025)) === '2025-04-20'); ok('easter 2026', iso(W.easter(2026)) === '2026-04-05'); ok('easter 2024', iso(W.easter(2024)) === '2024-03-31'); ok('easter 2038', iso(W.easter(2038)) === '2038-04-25');
const th = y => iso(W.nthDow(y, 10, 4, 4));
ok('thanksgiving 2025/26/27', th(2025) === '2025-11-27' && th(2026) === '2026-11-26' && th(2027) === '2027-11-25', th(2026));
ok('mothers day 2026', iso(W.nthDow(2026, 4, 0, 2)) === '2026-05-10'); ok('fathers day 2026', iso(W.nthDow(2026, 5, 0, 3)) === '2026-06-21');
ok('season north', W.season(new Date(2026, 6, 1), false) === 'summer' && W.season(new Date(2026, 0, 15), false) === 'winter');
ok('season south flips', W.season(new Date(2026, 6, 1), true) === 'winter'); ok('tz south', W.southern('Australia/Sydney') && !W.southern('America/New_York'));
const nov21 = new Date(2026, 10, 21, 9).getTime();
let u = W.upcoming(nov21); ok('next holiday = thanksgiving in 5', u[0].id === 'thanksgiving' && u[0].days === 5, JSON.stringify(u[0]));
ok('countdown wording', W.countdown(u[0]) === 'Only 5 sleeps till Thanksgiving!');
ok('far away = null', W.countdown({ id: 'x', name: 'X', days: 40 }) === null);
ok('tomorrow/today', /^Tomorrow/.test(W.countdown({ name: 'Halloween', days: 1 })) && /^Today/.test(W.countdown({ name: 'Halloween', days: 0 })));
ok('christmas off by default', !W.upcoming(nov21).some(x => x.id === 'christmas'));
ok('christmas on by pref', W.upcoming(nov21, { christmas: true }).some(x => x.id === 'christmas'));
ok('year rollover', W.upcoming(new Date(2026, 11, 28).getTime(), {})[0].id === 'newyear');
ok('birthday', W.upcoming(nov21, {}, [11, 25])[0].id === 'birthday' && W.countdown(W.upcoming(nov21, {}, [11, 25])[0]) === 'Only 4 sleeps till your birthday!');
ok('sing season near thanksgiving', W.songSeason(nov21, {}).id === 'thanksgiving'); ok('no sing season in august', W.songSeason(new Date(2026, 7, 5).getTime(), {}) === null);
const d = W.describe(() => nov21, { tz: 'America/New_York' }); ok('describe', d.day === 'Saturday' && d.weekend && d.part === 'morning' && d.season === 'fall' && d.sing, JSON.stringify(d));
// weather
const st = {}, storage = { getItem: k => k in st ? st[k] : null, setItem: (k, v) => { st[k] = v; }, removeItem: k => { delete st[k]; } };
let clock = 0, calls = [], fail = false;
const fetchF = async url => { calls.push(url); if (fail) throw new Error('offline'); return { json: async () => /geocoding/.test(url) ? { results: [{ latitude: 40.7128, longitude: -74.006 }] } : { current: { temperature_2m: 30.2, weather_code: 73 } } }; };
const w = W.Weather(storage, 'w', fetchF, () => clock);
(async () => {
  ok('no place = nothing, no fetch', (await w.refresh()) === null && calls.length === 0);
  w.setPlace('New York'); let c = await w.refresh();
  ok('snow+cold', c && c.kind === 'snow' && c.cold && c.temp === 30, JSON.stringify(c));
  ok('only coarse lat/lon sent', calls.every(u => !/40\.7128|74\.006/.test(u)) && /latitude=40\.7&longitude=-74/.test(calls[1]), calls[1]);
  const n = calls.length; await w.refresh(); ok('cached (no new fetch)', calls.length === n);
  clock = 2.5 * 3600e3; fail = true; ok('offline after ttl: stale kept', (await w.refresh()).kind === 'snow');
  clock = 10 * 3600e3; ok('offline long after: skipped', (await w.refresh()) === null);
  { const o1 = W.outfit({ season: 'winter', weather: null, next: null }), o2 = W.outfit({ season: 'summer', weather: { kind: 'rain', cold: false }, next: { id: 'halloween', days: 3 } }), o3 = W.outfit({ season: 'fall', weather: { kind: 'sun', cold: true }, next: { id: 'x', days: 30 } });
    ok('outfit: season only', o1.season === 'winter' && o1.wx === null && o1.holiday === null); ok('outfit: rain + holiday soon', o2.wx === 'rain' && o2.holiday === 'halloween'); ok('outfit: cold wx', o3.wx === 'cold' && o3.holiday === null); ok('outfit: null safe', W.outfit(null) === null); }
  w.setPlace(''); ok('cleared place', (await w.refresh()) === null);
  console.log(p + ' passed, ' + f + ' failed'); process.exit(f ? 1 : 0);
})();
