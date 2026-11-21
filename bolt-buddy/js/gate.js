'use strict';
// Bolt Buddy parent gate: shown after the 3-second hold on the hidden dot, before the parent corner (or leaving the app) opens.
// A grown-up question written in WORDS ("Tap the number seven" / "Tap the answer: three plus four"). A child who cannot read
// cannot answer it, and a lucky guess is stopped by a 1-in-6 chance, a new question each miss, and a 30 s lock-out after two misses.
// Pure logic (random source and clock injected) so the node tests can drive it.
(function (root) {
  const W = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen'];
  const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // returns { text, answer, options:[6 numbers] }
  function make(r) {
    r = r || Math.random; let ans, text;
    if (r() < .5) { ans = 3 + Math.floor(r() * 7); text = 'Tap the number ' + W[ans] + '.'; }                                   // 3..9
    else { const a = 2 + Math.floor(r() * 7), b = 2 + Math.floor(r() * 7); ans = a + b; text = 'Tap the answer: ' + W[a] + ' plus ' + W[b] + '.'; }   // 4..16
    const opts = new Set([ans]); let guard = 0;
    while (opts.size < 6 && guard++ < 200) { const d = ans + Math.floor(r() * 9) - 4; if (d >= 1 && d <= 18 && d !== ans) opts.add(d); }
    for (let n = 1; opts.size < 6; n++) opts.add(n);
    return { text, answer: ans, options: shuffle([...opts], r) };
  }
  const LOCK_MS = 30000, MAX_MISS = 2;
  function Gate(opts) {
    opts = opts || {}; const r = opts.rng || Math.random, clock = opts.now || (() => Date.now());
    const G = { q: null, miss: 0, lockedUntil: 0, openT: 0 };
    G.locked = () => clock() < G.lockedUntil;
    G.lockLeft = () => Math.max(0, G.lockedUntil - clock());
    G.open = () => { if (G.locked()) return null; G.q = make(r); G.openT = clock(); return G.q; };
    // 'ok' | 'again' (new question) | 'locked'
    G.answer = n => {
      if (G.locked() || !G.q) return 'locked';
      if (n === G.q.answer) { G.q = null; G.miss = 0; return 'ok'; }
      if (++G.miss >= MAX_MISS) { G.miss = 0; G.q = null; G.lockedUntil = clock() + LOCK_MS; return 'locked'; }
      G.q = make(r); return 'again';
    };
    G.cancel = () => { G.q = null; };
    return G;
  }
  const exp = { Gate, make, W, LOCK_MS, MAX_MISS };
  if (typeof module !== 'undefined' && module.exports) module.exports = exp; else root.GATE = exp;
})(typeof window !== 'undefined' ? window : globalThis);
