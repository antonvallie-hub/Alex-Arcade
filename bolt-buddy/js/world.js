'use strict';
// Bolt's world-awareness: time of day, day name, season, holiday countdowns (offline table), weather (opt-in, Open-Meteo).
// Pure logic; clock/storage/fetch are injected so node tests can drive it. No browser geolocation, ever.
// Weather is the ONE network exception: only coarse lat/lon (1 decimal) is sent, nothing about the child, and only after a
// parent sets a town/ZIP behind the parent gate. Offline or failed = no weather talk.
(function (root) {
  const DAY = 864e5, DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const utc = (y, m, d) => Date.UTC(y, m, d);                          // m 0-based
  const nthDow = (y, m, dow, n) => { const f = new Date(utc(y, m, 1)).getUTCDay(); return utc(y, m, 1 + (dow - f + 7) % 7 + 7 * (n - 1)); };
  function easter(y) {                                                  // anonymous Gregorian computus
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1; return utc(y, mo - 1, da);
  }
  // id, label, date(y) -> UTC ms, kind: 'secular' (default on) | 'winter' (default on, inclusive) | 'faith' (parent turns on)
  const HOL = [
    { id: 'newyear', name: 'New Year', on: 1, at: y => utc(y, 0, 1), sing: null },
    { id: 'valentine', name: "Valentine's Day", on: 1, at: y => utc(y, 1, 14) },
    { id: 'stpat', name: "St. Patrick's Day", on: 0, at: y => utc(y, 2, 17) },
    { id: 'easter', name: 'Easter', on: 0, at: easter },
    { id: 'mothers', name: "Mother's Day", on: 1, at: y => nthDow(y, 4, 0, 2) },
    { id: 'fathers', name: "Father's Day", on: 1, at: y => nthDow(y, 5, 0, 3) },
    { id: 'july4', name: 'the Fourth of July', on: 1, at: y => utc(y, 6, 4) },
    { id: 'halloween', name: 'Halloween', on: 1, at: y => utc(y, 9, 31) },
    { id: 'thanksgiving', name: 'Thanksgiving', on: 1, at: y => nthDow(y, 10, 4, 4), sing: 'river' },
    { id: 'hanukkah', name: 'Hanukkah', on: 0, at: y => HANUK[y] || 0 },
    { id: 'christmas', name: 'Christmas', on: 0, at: y => utc(y, 11, 25), sing: 'jingle' },
    { id: 'kwanzaa', name: 'Kwanzaa', on: 0, at: y => utc(y, 11, 26) },
  ];
  // first-candle evening (UTC date of the first night) 2024-2040, hard-coded (lunar calendar)
  const HANUK = {}; [[2024, 11, 25], [2025, 11, 14], [2026, 11, 4], [2027, 11, 24], [2028, 11, 12], [2029, 11, 1], [2030, 11, 20], [2031, 11, 9], [2032, 10, 27], [2033, 11, 16], [2034, 11, 6], [2035, 11, 25], [2036, 11, 13], [2037, 11, 3], [2038, 11, 22], [2039, 11, 11], [2040, 10, 29]].forEach(([y, m, d]) => { HANUK[y] = utc(y, m, d); });
  const dayStart = t => { const d = new Date(t); return utc(d.getFullYear(), d.getMonth(), d.getDate()); };   // device-local calendar day as a UTC midnight
  function season(t, south) {
    const m = new Date(t).getMonth(); let s = m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'fall';
    if (south) s = { winter: 'summer', summer: 'winter', spring: 'fall', fall: 'spring' }[s]; return s;
  }
  const southern = tz => /^(Australia|Pacific\/(Auckland|Fiji)|America\/(Sao_Paulo|Argentina|Santiago|Lima|Montevideo)|Africa\/(Johannesburg|Maputo|Harare))/.test(tz || '');
  const part = h => h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 20 ? 'evening' : 'night';
  const enabled = (h, prefs) => prefs && h.id in prefs ? !!prefs[h.id] : !!h.on;
  // next occurrence of each enabled holiday at/after today: [{id,name,days,sing}] sorted by days. prefs = {id:bool}, bday = [month1-12, day]
  function upcoming(t, prefs, bday) {
    const today = dayStart(t), y = new Date(t).getFullYear(), out = [];
    for (const h of HOL) {
      if (!enabled(h, prefs)) continue;
      for (const yy of [y, y + 1]) { const at = h.at(yy); if (at && at >= today) { out.push({ id: h.id, name: h.name, days: Math.round((at - today) / DAY), sing: h.sing || null }); break; } }
    }
    if (bday && bday[0] >= 1 && bday[0] <= 12 && bday[1] >= 1 && bday[1] <= 31) for (const yy of [y, y + 1]) { const at = utc(yy, bday[0] - 1, bday[1]); if (at >= today) { out.push({ id: 'birthday', name: 'your birthday', days: Math.round((at - today) / DAY), sing: 'birthday' }); break; } }
    return out.sort((a, b) => a.days - b.days);
  }
  // kid-friendly phrase: "today is X!" / "tomorrow is X!" / "only 5 sleeps till X!" (null when farther than 'within' days)
  function countdown(u, within) {
    if (!u || u.days > (within == null ? 14 : within)) return null;
    if (u.id === 'birthday') return u.days === 0 ? 'Happy birthday!' : u.days === 1 ? 'Tomorrow is your birthday!' : 'Only ' + u.days + ' sleeps till your birthday!';
    return u.days === 0 ? 'Today is ' + u.name + '!' : u.days === 1 ? 'Tomorrow is ' + u.name + '!' : 'Only ' + u.days + ' sleeps till ' + u.name + '!';
  }
  // "holiday season" = within 21 days before a holiday that has a song set (or the winter-holiday window Dec 1-Jan 1)
  function songSeason(t, prefs, bday) {
    const u = upcoming(t, prefs, bday).filter(x => x.sing && x.days <= (x.id === 'birthday' ? 0 : 21)); return u.length ? u[0] : null;
  }
  // ---- weather (Open-Meteo, optional) ----
  const WCODE = c => c === 0 ? 'sun' : c <= 3 ? 'cloud' : c <= 48 ? 'fog' : c <= 67 || (c >= 80 && c <= 82) ? 'rain' : c <= 77 || c === 85 || c === 86 ? 'snow' : c >= 95 ? 'storm' : 'cloud';
  const round1 = n => Math.round(+n * 10) / 10;
  function Weather(storage, key, fetchFn, now) {
    const W = { key, ttl: 2 * 3600e3 };
    const read = () => { try { return JSON.parse(storage.getItem(key)) || null; } catch (e) { return null; } };
    W.setPlace = q => { q = String(q || '').replace(/[^\p{L}\p{N} ,.-]/gu, '').trim().slice(0, 40); try { if (!q) storage.removeItem(key); else storage.setItem(key, JSON.stringify({ q })); } catch (e) {} return q; };
    W.get = () => { const c = read(); return c && c.cur && now() - c.at < W.ttl * 1.5 ? c.cur : null; };      // stale-but-recent still usable offline
    W.refresh = async () => {
      let c = read(); if (!c || !c.q || !fetchFn) return W.get();
      if (c.cur && now() - c.at < W.ttl) return c.cur;
      try {
        if (c.lat == null) {
          const g = await (await fetchFn('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(c.q))).json();
          const r = g && g.results && g.results[0]; if (!r) return null; c.lat = round1(r.latitude); c.lon = round1(r.longitude);
        }
        const f = await (await fetchFn('https://api.open-meteo.com/v1/forecast?current=temperature_2m,weather_code&temperature_unit=fahrenheit&latitude=' + c.lat + '&longitude=' + c.lon)).json();
        const cu = f && f.current; if (!cu || typeof cu.temperature_2m !== 'number') return W.get();
        c.cur = { kind: WCODE(cu.weather_code | 0), temp: Math.round(cu.temperature_2m), cold: cu.temperature_2m < 40, hot: cu.temperature_2m > 85 }; c.at = now();
        storage.setItem(key, JSON.stringify(c)); return c.cur;
      } catch (e) { return W.get(); }
    };
    return W;
  }
  function describe(now, o) {                                         // everything Bolt needs for one greeting
    o = o || {}; const t = now(), d = new Date(t), south = southern(o.tz);
    const up = upcoming(t, o.prefs, o.bday);
    return { t, day: DAYS[d.getDay()], dow: d.getDay(), weekend: d.getDay() === 0 || d.getDay() === 6, month: MONTHS[d.getMonth()], date: d.getDate(), part: part(d.getHours()),
      season: season(t, south), next: up[0] || null, phrase: countdown(up[0]), sing: songSeason(t, o.prefs, o.bday), weather: o.weather || null };
  }
  // what Bolt wears/says about dressing: weather (if known) beats season. -> {season, wx:'cold|snow|rain|hot|null', holiday:id|null}
  function outfit(d) {
    if (!d) return null; const w = d.weather; let wx = null;
    if (w) wx = w.kind === 'snow' ? 'snow' : (w.kind === 'rain' || w.kind === 'storm') ? 'rain' : w.cold ? 'cold' : w.hot ? 'hot' : 'mild';
    const n = d.next; return { season: d.season, wx: wx === 'mild' ? null : wx, holiday: n && n.days <= 6 ? n.id : null };
  }
  const API = { outfit, easter, nthDow, season, southern, upcoming, countdown, songSeason, Weather, describe, part, HOL, DAYS, MONTHS, WCODE };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.WORLD = API;
})(typeof window !== 'undefined' ? window : globalThis);
