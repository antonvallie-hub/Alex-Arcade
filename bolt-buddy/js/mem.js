'use strict';
// Bolt Buddy memory: the few things Bolt remembers about the child between visits, on THIS device only (localStorage, versioned).
// Small and not sensitive: favorites (color/animal/food/game), pets the child named ("my dog is Max"), the last game played, how
// much the child engaged with each topic (so Bolt offers more of what they like), session count. The child's own name lives in
// the settings save (core.js, SV.kid) because a parent can type/clear it. Nothing here is ever sent anywhere.
// Pure logic (storage is injected), shared with the node tests.
(function (root) {
  const VER = 1, KEY_CAP = 40, ENG_MAX = 60;
  const clean = s => String(s == null ? '' : s).replace(/[^\p{L}\p{M}' -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  const slug = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
  const blank = () => ({ v: VER, fav: { color: '', animal: '', food: '', game: '' }, pets: [], likes: [], last: { game: '', at: 0 }, eng: {}, plays: {}, sessions: 0, lastSeen: 0, seen: {} });
  // accept anything that was stored, return a clean, bounded object of the current schema (never throws)
  function sanitize(p) {
    const m = blank(); if (!p || typeof p !== 'object' || Array.isArray(p)) return m;
    if (p.fav && typeof p.fav === 'object') for (const k of Object.keys(m.fav)) m.fav[k] = slug(p.fav[k]);
    if (Array.isArray(p.pets)) for (const x of p.pets.slice(0, 4)) if (x && typeof x === 'object') { const n = clean(x.name), kd = slug(x.kind); if (n && kd) m.pets.push({ kind: kd, name: n }); }
    if (Array.isArray(p.likes)) for (const x of p.likes.slice(0, 12)) { const s = slug(x); if (s && !m.likes.includes(s)) m.likes.push(s); }
    if (p.last && typeof p.last === 'object') { m.last.game = slug(p.last.game); m.last.at = +p.last.at > 0 ? +p.last.at : 0; }
    for (const [src, dst] of [[p.eng, m.eng], [p.plays, m.plays]]) if (src && typeof src === 'object') for (const k of Object.keys(src).slice(0, KEY_CAP)) { const kk = slug(k), v = +src[k]; if (kk && isFinite(v) && v > 0) dst[kk] = Math.min(ENG_MAX, v); }
    if (p.seen && typeof p.seen === 'object') for (const k of Object.keys(p.seen).slice(0, KEY_CAP)) { const kk = slug(k); if (kk) m.seen[kk] = Math.min(99, Math.max(0, +p.seen[k] | 0)); }
    m.sessions = Math.min(99999, Math.max(0, +p.sessions | 0)); m.lastSeen = +p.lastSeen > 0 ? +p.lastSeen : 0;
    return m;
  }
  function create(storage, key) {
    const M = { key, data: blank(), readonly: false, ok: true };
    M.load = () => {
      M.readonly = false;
      try {
        const raw = storage && storage.getItem(key); if (!raw) { M.data = blank(); return M; }
        const p = JSON.parse(raw);
        if (p && typeof p === 'object' && (p.v | 0) > VER) { M.readonly = true; M.data = blank(); return M; }   // saved by a newer build: don't misread it, don't overwrite it
        M.data = sanitize(p);
      } catch (e) { M.data = blank(); }
      return M;
    };
    M.save = () => { if (M.readonly || !storage) return false; try { storage.setItem(key, JSON.stringify(M.data)); return true; } catch (e) { M.ok = false; return false; } };
    M.forget = () => { M.data = blank(); M.readonly = false; try { storage && storage.removeItem(key); } catch (e) {} M.save(); };
    M.setFav = (k, v) => { if (!(k in M.data.fav)) return false; v = slug(v); if (!v) return false; M.data.fav[k] = v; M.save(); return true; };
    M.fav = k => M.data.fav[k] || '';
    M.addPet = (kind, name) => {
      kind = slug(kind); name = clean(name); if (!kind || !name) return false;
      const i = M.data.pets.findIndex(p => p.kind === kind); if (i >= 0) M.data.pets.splice(i, 1);   // one pet of each kind; the newest wins
      M.data.pets.unshift({ kind, name }); M.data.pets.length = Math.min(M.data.pets.length, 4); M.save(); return true;
    };
    M.pet = kind => kind ? M.data.pets.find(p => p.kind === slug(kind)) || null : M.data.pets[0] || null;
    M.like = s => { s = slug(s); if (!s) return; const L = M.data.likes, i = L.indexOf(s); if (i >= 0) L.splice(i, 1); L.unshift(s); L.length = Math.min(L.length, 12); M.save(); };
    // engagement: the child answered / asked for / kept going with a topic. Old interest slowly fades so Bolt keeps trying new things.
    M.engage = (topic, n) => { topic = slug(topic); if (!topic) return; const e = M.data.eng; e[topic] = Math.min(ENG_MAX, (e[topic] || 0) + (n || 1)); const ks = Object.keys(e); if (ks.length > KEY_CAP) { ks.sort((a, b) => e[a] - e[b]); delete e[ks[0]]; } M.save(); };
    M.weight = topic => 1 + Math.min(6, (M.data.eng[slug(topic)] || 0) * .5);   // 1 (never) .. 7 (loves it)
    M.played = (game, t) => { game = slug(game); if (!game) return; M.data.last = { game, at: t || Date.now() }; M.data.plays[game] = Math.min(ENG_MAX, (M.data.plays[game] || 0) + 1); M.engage('g_' + game, 2); };
    M.seenN = k => M.data.seen[slug(k)] | 0;
    M.markSeen = k => { k = slug(k); if (k) { M.data.seen[k] = Math.min(99, (M.data.seen[k] | 0) + 1); M.save(); } };
    // a new visit: returns how long since the last one (ms, 0 = first ever)
    M.startSession = t => { t = t || Date.now(); const gap = M.data.lastSeen ? Math.max(0, t - M.data.lastSeen) : 0, first = !M.data.sessions; M.data.sessions++; M.data.lastSeen = t; M.save(); return { gap, first }; };
    M.load(); return M;
  }
  const exp = { create, sanitize, blank, VER, clean, slug };
  if (typeof module !== 'undefined' && module.exports) module.exports = exp; else root.MEMORY = exp;
})(typeof window !== 'undefined' ? window : globalThis);
