'use strict';
// Bolty's catchphrase "Wow, that's nuts!" - the rules that keep it special (pure logic, no DOM; tested in tests/test_catchphrase.js).
//   const C = Catchphrase({ now, rng }); const hit = C.consider('rocket_land', availableClipIds); -> { id, at } | null
// Rules (Anton 2026-11-26): about once every few minutes of play, never twice in a row, at most 3 per session.
//   - nothing in the first 90 s of a session
//   - at least 4 min since the last one
//   - at least one other "moment" (a consider() call that did not fire) between two catchphrases -> never back to back
//   - the same variant is never used twice in a row; each trigger has its own chance so it does not always land on the same kind of moment
//   - consider() is the ONLY way to fire it, and it counts every moment it is asked about
// `at` = seconds into the voice clip where the word "nuts" starts (the nuts-and-bolts burst is timed to it; Hark re-tunes after rendering).
(function (root) {
  const IDS = ['cp_nuts_1', 'cp_nuts_2', 'cp_nuts_3'];
  const TEXT = { cp_nuts_1: "Wow, that's nuts!", cp_nuts_2: "Whoa! That's nuts!", cp_nuts_3: "Wowee, that's nuts!" };
  const NUTS_AT = { cp_nuts_1: 0.48, cp_nuts_2: 0.4, cp_nuts_3: 0.48 };
  const CHANCE = { rocket_land: .35, hero_finish: .35, gobble_done: .3, level_up: .4, surprise: .2, test: 1 };   // a surprising/exciting moment only SOMETIMES gets it
  const LIMITS = { max: 3, firstMs: 90000, gapMs: 240000, minMoments: 2 };
  function Catchphrase(o) {
    o = o || {}; const now = o.now || Date.now, rng = o.rng || Math.random, L = Object.assign({}, LIMITS, o.limits || {});
    const S = { t0: now(), count: 0, last: -Infinity, since: 99, lastId: null, lastTrigger: null, fired: [] };
    // avail: clip ids that are rendered (CLIPS has them). Empty = no voice yet: the effect and bubble still happen (id null -> default timing).
    function consider(trigger, avail, force) {
      S.since++;
      const t = now();
      if (!force) {
        if (S.count >= L.max) return null;
        if (t - S.t0 < L.firstMs) return null;
        if (S.count && t - S.last < L.gapMs) return null;
        if (S.count && S.since < L.minMoments) return null;
        if (rng() >= (CHANCE[trigger] == null ? .5 : CHANCE[trigger])) return null;
      }
      const pool = (avail && avail.length ? avail : IDS).filter(id => id !== S.lastId); const list = pool.length ? pool : IDS;
      const id = list[Math.floor(rng() * list.length) % list.length];
      S.count++; S.last = t; S.since = 0; S.lastId = id; S.lastTrigger = trigger; S.fired.push([trigger, t, id]);
      return { id, at: NUTS_AT[id] || .8, text: TEXT[id] || TEXT.cp_nuts_1, trigger };
    }
    return { consider, state: S, limits: L };
  }
  const exp = { Catchphrase, IDS, TEXT, NUTS_AT, CHANCE, LIMITS };
  if (typeof module !== 'undefined' && module.exports) module.exports = exp; else root.CATCHCAP = exp;
})(typeof window !== 'undefined' ? window : globalThis);
