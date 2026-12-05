'use strict';
// Bolt Buddy conversation director: what Bolt says and does for everything the child says, taps or leaves unsaid.
// PURE LOGIC (no DOM, no audio): talk.js plays what it returns, the node tests drive it directly with simulated children.
//
//   const D = Dialog(env);   env = { rng, now, mem, kid(), isBolt(), clips, edClips(pool), ttsReady(), hour(), ed }
//   D.onHeard(c, raw)  -> reply       the child said something (c = BRAIN.classify result, raw = the heard text)
//   D.onTap(i)         -> reply|null  the child tapped picture button i of the open question (D.exp.buttons)
//   D.onTapKey(key)    -> reply       a picture-menu button (dance, rocket, ...) - works with no microphone at all
//   D.timeout()        -> reply|null  the open question went unanswered (talk.js calls it when D.exp.until passes)
//   D.quiet()          -> reply       ~9 s of silence (nudge, surprise, offer a game)
//   D.greet()          -> reply       first thing when a talk session opens (time of day + something Bolt remembers)
//   D.stop()                          leave any game (the child left the screen, said stop, ...)
//   D.expectCtx()      -> {choices, yn}  hint for the intent classifier (so "yeah" is a yes inside a yes/no question)
// A reply is data: { clip: id | '@N:id' | [parts], move, dur, face, fx, then, wait, launch, tint, ask, dim, sleep }.
//   then: called after Bolt's line ends (+ wait ms)  ask: { kind, buttons:[{e,word,yes,no,...}], yn, ms } opens a question
// Nothing is ever a dead end: every question times out into a warm continuation, every game ends in ge_again / chat.
(function (root) {
  const BOLT_ONLY = new Set(['b_name_bolt', 'b_name_bolt2', 'nq_3', 'gi_simon', 'lg_simon', 'kj_boo_p']);
  const BOLT_GAMES = new Set(['simon']);          // games whose lines say "Bolt": not offered if the robot was renamed
  const COLORS7 = ['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink'];
  const SOUND_ANIMALS = ['cow', 'dog', 'cat', 'pig', 'duck', 'frog', 'lion', 'horse'];
  const PET_KINDS = new Set(['dog', 'cat', 'fish', 'bird', 'bunny', 'frog', 'horse']);
  const FOODS = ['cookie', 'apple', 'banana', 'pizza', 'icecream', 'milk', 'juice', 'cheese', 'noodles', 'cake', 'candy', 'chicken', 'strawberry', 'grapes', 'bolts'];
  const SIMON = { nose: ['point', 'joy'], clap: ['clap', 'joy'], jump: ['hop', 'star'], spin: ['spinHappy', 'joy'], wiggle: ['sway', 'silly'], stomp: ['stomp', 'determined'], wave: ['wave', 'joy'],
    stretch: ['stretch', 'happy'], head: ['head', 'giggle'], flap: ['flap', 'joy'], roar: ['roar', 'determined'] };
  const ANIM_MOVE = { dog: 'puppy', cat: 'tickle', dinosaur: 'roar', lion: 'roar', tiger: 'roar', bear: 'stomp', cow: 'puppy', pig: 'laugh', duck: 'flap', horse: 'bunny', monkey: 'dance', elephant: 'stomp', shark: 'chomp', bunny: 'bunny', bird: 'flap', fish: 'sway', frog: 'hop', snake: 'sway', unicorn: 'spinHappy', dragon: 'roar', owl: 'flap', bee: 'flap' };
  const THING_MOVE = { truck: 'stomp', car: 'dance', train: 'robot', ball: 'hop', bubbles: 'spinHappy', boat: 'sway', airplane: 'hover', bus: 'robot', tractor: 'stomp', book: 'nod', blocks: 'flex', mommy: 'cheer', daddy: 'cheer', baby: 'sway', bath: 'laugh', outside: 'dance', slide: 'spinHappy', sun: 'stretch', star: 'hover', superhero: 'flex', brother: 'cheer', sister: 'cheer', toy: 'hop', snow: 'brave', rain: 'sway', potty: 'cheer' };
  const COLOR_PAL = { red: 1, blue: 0, green: 2, purple: 3, orange: 4, pink: 5,
    yellow: { name: 'Yellow', base: '#ffd23f', light: '#fff4c2', dark: '#c49a06' }, black: { name: 'Black', base: '#3a3f5c', light: '#9aa3c9', dark: '#141728' },
    white: { name: 'White', base: '#e9eefc', light: '#ffffff', dark: '#9aa4c4' }, gold: { name: 'Gold', base: '#ffc61a', light: '#fff3a0', dark: '#a87400' }, rainbow: 'rainbow' };
  const TOPIC = { dance: 'dance', sing: 'song', jump: 'jump', rocket: 'space', funny: 'jokes', colors: 'colors', color: 'colors', animals: 'animals', animal: 'animals', food: 'food', hungry: 'food', numbers: 'numbers', thing: 'things', affection: 'hugs', play: 'games' };
  const GAME_IDS = ['spy', 'animals', 'simon', 'rocket', 'tea', 'dino', 'silly', 'count', 'freeze', 'knock', 'peek', 'night'];
  const GAME_TOPIC = { spy: 'colors', animals: 'animals', simon: 'dance', rocket: 'space', tea: 'food', dino: 'animals', silly: 'jokes', count: 'numbers', freeze: 'dance', knock: 'jokes', peek: 'calm', night: 'calm' };
  const GAME_INVITE = { spy: 'gi_spy', animals: 'gi_animals', simon: 'gi_simon', rocket: 'gi_rocket', tea: 'gi_tea', dino: 'gi_dino', silly: 'gi_silly', count: 'gi_count', freeze: 'gi_freeze', knock: 'gi_knock', peek: 'gi_peek', night: 'gi_night' };
  const GAME_AGAIN = { spy: 'lg_spy', animals: 'lg_animals', simon: 'lg_simon', rocket: 'lg_pretend', tea: 'lg_pretend', dino: 'lg_pretend', silly: 'lg_silly', count: 'lg_count', freeze: 'lg_freeze', knock: 'lg_knock', gobble: 'lg_gobble', rocketride: 'lg_rocket', hero: 'lg_hero' };
  const APP_GAMES = { gobble: 'gobble', rocket: 'rocket', hero: 'hero' };
  const HOOK_AT = { animal: ['pet', 'animal'], color: ['color'], food: ['food'], dance: ['dance'], rocket: ['rocket'], happy: ['happy'], sing: ['song'], thing: ['fun'] };

  function Dialog(env) {
    const rng = env.rng || Math.random, mem = env.mem, CL = env.clips;
    const D = { exp: null, game: null, gs: null, last: null, lastClip: '', lastBy: {}, nextBy: {}, said: [], sinceQ: 9, chain: 0, turns: 0, session: { gags: 0, sneezes: 0, greeted: false, asked: {}, jokes: [] }, mem2: { color: null, animal: null, food: null }, pendingPet: null };
    const pick = a => a[Math.floor(rng() * a.length)];
    const now = () => env.now ? env.now() : Date.now();
    const kid = () => String(env.kid ? env.kid() : '').trim();
    const named = () => !!kid();
    function okClip(id) {
      if (typeof id !== 'string') return true;
      if (id[0] === '@') return named() && !!CL[id.slice(3)];
      if (!CL[id]) return false; if (BOLT_ONLY.has(id) && !env.isBolt()) return false; return true;
    }
    // weighted pick: w(item) >= 0
    function wpick(items, w) { const ws = items.map(x => Math.max(0, w ? w(x) : 1)), t = ws.reduce((a, b) => a + b, 0); if (!t) return pick(items); let r = rng() * t; for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; } return items[items.length - 1]; }
    const topicW = t => mem ? mem.weight(t) : 1;
    // ---------------- reply building ----------------
    const R = (clip, o) => Object.assign({ clip, move: null, dur: 1.4, face: 'joy', fx: null }, o || {});
    const parts = (...p) => p.filter(x => x != null && x !== '');
    // a line made of several clips (the child's name counts as a part when '@N:' is used)
    const L = (arr, o) => R(arr.length === 1 ? arr[0] : arr, o);
    // ---------------- pools: rotate, never the same line twice in a row, avoid the last dozen ----------------
    const POOLS = {
      greet: ['b_hi_1', 'b_hi_2', 'b_hi_3', 'g_hi_4', 'g_hi_5', 'g_hi_6', '@N:b_hi_1', '@N:g_hi_4', '@N:g_hi_5', '@N:g_hi_4'],
      name_q: ['b_name_bolt', 'b_name_bolt2', 'nq_3', 'b_name_gen', 'nq_gen2'],
      kid: ['b_friend_1', 'k_gen_2', '@N:b_friend_1', '@N:k_gen_2', '@N:b_hero', '@N:b_sogood', '@N:k_gen_2'],
      bolt: ['b_bolt_1', 'b_bolt_2', 'b_bolt_3', 'bo_4'],
      play: ['p_1', 'p_2', 'p_3', '@N:p_1', '@N:p_3'],
      affection: ['af_1', 'af_2', 'af_3', 'af_4', 'af_5', 'af_6', 'af_7', 'af_8', '@N:af_1', '@N:af_2', '@N:af_8', '@N:af_1'],
      dance: ['b_dance_1', 'b_dance_2', 'b_dance_3', 'd_4', 'd_5', 'd_6'], sing: ['b_sing_1', 'b_sing_2', 'b_sing_3', 'si_4', 'si_5'],
      jump: ['b_jump_1', 'b_jump_2', 'b_jump_3', 'j_4', 'j_5'], rocket: ['b_rocket_1', 'b_rocket_2', 'b_rocket_3', 'r_4', 'r_5'],
      funny: ['b_funny_1', 'b_funny_2', 'b_funny_3', 'f_4', 'f_5', 'f_6', 'f_7'],
      happy: ['ha_1', 'ha_2', 'ha_3'], sad: ['sa_1', 'sa_2', 'sa_3', 'sa_4', 'sa_5'], mad: ['ma_1', 'ma_2', 'ma_3', 'ma_4', 'ma_5'], scared: ['sc_1', 'sc_2', 'sc_3', 'sc_4', 'sc_5'],
      hungry: ['hu_1', 'hu_2', 'hu_3', 'b_yum', 'rg_hungry'], numbers: ['nu_1', 'nu_2'], colors: ['b_color_1', 'b_color_2', 'b_color_3'], animals: ['b_animal_1', 'b_animal_2', 'b_animal_3'],
      yes: ['y_1', 'y_2', 'y_3', 'y_4'], no: ['no_1', 'no_2', 'no_3', 'no_4'], bye: ['by_1', 'by_2', 'by_3'], sleep: ['b_sleep_1', 'b_sleep_2', 's_3'],
      what: ['w_1', 'w_2', 'w_3', 'w_4'], praise: ['pr_1', 'pr_2', 'pr_3', 'pr_4', '@N:pr_2', '@N:pr_3'], thanks: ['t_1', 't_2', 't_3'], sorry: ['so_2', 'em_1', 'em_3'], help: ['h_1', 'h_2'],
      fallback: ['fb_1', 'fb_2', 'fb_3', 'fb_4', 'fb_5', 'fb_6', 'fb_7', 'fb_8', 'fb_9', 'fb_10', 'dl_1', 'dl_2', 'dl_3', 'dl_4', 'dl_5', 'dl_6'],
      delight: ['dl_1', 'dl_2', 'dl_3', 'dl_4', 'dl_5', 'dl_6', 'fb_1', 'fb_2', 'fb_3', 'fb_4'],
      tickle: ['b_tickle', 'b_boop', 'tk_3', 'tk_4', 'tk_5'], start: ['l_start_1', 'l_start_2', 'l_start_3', '@N:l_start_1', '@N:l_start_2'], wake: ['b_awake', '@N:b_awake', 'wk_1', 'wk_2', 'wk_3', 'wk_4', '@N:wk_1'],
      whereru: ['wr_1', 'wr_2', 'af_1'], howold: ['ho_1', 'ho_2', 'ho_3'], howru: ['hr_1', 'hr_2', 'hr_3'], whatdoing: ['wd_1', 'wd_2', 'wd_3'], likeyes: ['yl_1', 'yl_2', 'yl_3'],
      again: ['ag_1', 'ag_2', 'ag_3'], stop: ['st_1', 'st_2', 'st_3'], maybe: ['mb_1', 'mb_2'], tired: ['ti_1', 'ti_2'], miss: ['ms_1', 'ms_2', 'ms_3'], hurt: ['hp_1', 'hp_2'], bored: ['bd_1', 'bd_2'],
      lonely: ['lo_1', 'lo_2', 'lo_3'], frustrated: ['ft_1', 'ft_2', 'ft_3'], jealous: ['jl_1', 'jl_2', 'jl_3'], embarrassed: ['em_1', 'em_2', 'em_3'], proud: ['pd_1', 'pd_2', 'pd_3'], grownup: ['gu_1', 'gu_2', 'gu_3'],
      hug: ['hg_1', 'hg_2'], remember: ['fr_1', 'fr_2'], antenna: ['ah_1', 'ah_2', 'ah_3', 'ah_4'], swipe: ['sw_1', 'sw_2', 'sw_3'], drag: ['dg_1', 'dg_2', 'dg_3'], nudge: ['ip_1', 'ip_2'],
      surprise: ['sp_s1', 'sp_s2', 'sp_s3', 'rg_secret', 'rg_dance', 'rg_clumsy', 'rg_star', 'rg_bubbles'],
      tm_morning: ['@N:tm_morning', 'tm_morning'], tm_afternoon: ['@N:tm_afternoon', 'tm_afternoon'], tm_evening: ['@N:tm_evening', 'tm_evening'], tm_bedtime: ['@N:tm_bedtime', 'tm_bedtime'], welcome: ['wb_1', 'wb_2', 'wb_3'],
    };
    const edPool = key => (env.edClips ? env.edClips(key) : []) || [];
    function choose(key) {
      const L0 = (POOLS[key] || []).concat(edPool(key)).filter(okClip); if (!L0.length) return null;
      const recent = D.said.slice(-10);
      let C = L0.filter(x => x !== D.lastBy[key] && x !== D.lastClip && !recent.includes(x));
      if (!C.length) C = L0.filter(x => x !== D.lastBy[key] && x !== D.lastClip);
      if (!C.length) C = L0;
      const c = pick(C); D.lastBy[key] = c; return c;
    }
    const peekNext = key => { const L0 = (POOLS[key] || []).filter(okClip); return L0.length ? pick(L0) : null; };   // what env may pre-decode
    // ---------------- questions (picture buttons + voice) ----------------
    const YN = [{ e: '👍', yes: true }, { e: '👎', no: true }];
    const ask = (kind, ms, buttons, o) => Object.assign({ kind, ms: ms || 12000, buttons: buttons || [], yn: !!(buttons && buttons.length === 2 && buttons[0].yes) }, o || {});
    // open an expectation. h = { yes, no, any(c, raw), opt(i), timeout(n), maybe }  - all return replies
    function expect(kind, ms, buttons, h, o) {
      const a = ask(kind, ms, buttons, o); D.exp = Object.assign(a, { h: h || {}, n: 0, until: null, t0: now(), game: D.game, id: (D.expId = (D.expId || 0) + 1) }); D.sinceQ = 0; return D.exp.id;
    }
    function lineEnded() { if (D.exp && D.exp.until == null && !(env.busy && env.busy())) D.exp.until = now() + D.exp.ms; }
    const closeExp = () => { D.exp = null; };
    D.lineEnded = lineEnded; D.open = (kind, ms, buttons, h, o) => expect(kind, ms, buttons, h, o); D.close = closeExp; D.YN = YN;
    D.expectCtx = () => {
      const e = D.exp; if (!e) return null; const ctx = {};
      if (e.yn) ctx.yn = true;
      const ch = []; (e.buttons || []).forEach(b => { if (b.word) ch.push({ intent: 'word', slot: b.word }); if (b.intent) ch.push({ intent: b.intent, slot: b.slot }); });
      if (e.slotType) ch.push({ intent: e.slotType });
      if (ch.length) ctx.choices = ch; return ctx;
    };
    // words in what was heard (raw text and the classified tokens)
    const toks = (c, raw) => String((raw || (c && c.text) || '')).toLowerCase().replace(/\[unk\]/g, ' ').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
    const isYes = c => c && (c.intent === 'yes' || c.intent === 'play' || c.intent === 'again' || c.intent === 'maybe' || c.intent === 'done');
    const isNo = c => c && c.intent === 'no';
    const WANTS_OUT = new Set(['stop', 'bye', 'sleep', 'tired']);
    const FEEL = new Set(['happy', 'sad', 'mad', 'scared', 'hungry', 'tired', 'lonely', 'frustrated', 'jealous', 'embarrassed', 'proud']);
    const ACTION = new Set(['dance', 'sing', 'song_jingle', 'song_birthday', 'song_teeth', 'song_cleanup', 'song_nice', 'song_breathe', 'song_snowbot', 'song_santa', 'dress', 'jump', 'rocket', 'game', 'whereru', 'name_q', 'howold', 'knock', 'affection']);
    // ---------------- main entry ----------------
    D.onHeard = (c, raw) => {
      c = c || { intent: null }; D.turns++; D.sinceQ++;
      if (mem && c.intent && TOPIC[c.intent]) mem.engage(TOPIC[c.intent], 1);
      const e = D.exp;
      if (e) {
        // leaving: the child wants out of the game / question
        if (c.intent && WANTS_OUT.has(c.intent) && D.game) { const g = D.game; D.endGame(true); if (c.intent === 'stop') return stopReply(g); }
        else if (e && c.intent === 'stop') { closeExp(); D.game = null; return stopReply(); }
        const r = routeExp(e, c, raw); if (r) return r;
      }
      return freeChat(c, raw);
    };
    function routeExp(e, c, raw) {
      if (e.game && D.game !== e.game) { closeExp(); return null; }     // a leftover question of a game that is over
      const h = e.h || {}, k = c.intent, t = toks(c, raw);
      if (h.feel && k && FEEL.has(k)) { closeExp(); return h.feel(c); }
      // picture-button words (moon / fast / big / silly ...) in what was heard
      if (e.buttons && e.buttons.some(b => b.word)) {
        const i = e.buttons.findIndex(b => b.word && (t.includes(b.word) || (b.alt || []).some(w => t.includes(w)) || (c.intent === 'word' && c.slot === b.word)));
        if (i >= 0 && h.opt) { closeExp(); return h.opt(i); }
      }
      if (e.kind === 'yn') {
        if (k === 'yes' || k === 'play' || k === 'again' || k === 'done') { closeExp(); return h.yes ? h.yes(c) : null; }
        if (k === 'maybe') { closeExp(); return h.maybe ? h.maybe(c) : (h.yes ? h.yes(c) : null); }
        if (k === 'no') { closeExp(); return h.no ? h.no(c) : null; }
        if (k && ACTION.has(k)) { closeExp(); D.game = null; return null; }     // they asked for something else: let them have it
        if (!k || !CL) { e.n++; if (e.n >= 2) { closeExp(); return h.no ? h.no(c) : null; } e.until = null; return R(choose('nudge') && pick(['b_huh_1', 'b_huh_3', 'b_huh_4']), { move: 'lookL', face: 'curious' }); }
        closeExp(); return h.no ? h.no(c) : null;
      }
      if (e.kind === 'opt') {          // pick one of the buttons by word; yes = first, no = second
        if (!h.feel && k === 'yes') { closeExp(); return h.opt(0); } if (!h.feel && k === 'no') { closeExp(); return h.opt(1); }
        if (k && ACTION.has(k) && !e.buttons.some(b => b.word && t.includes(b.word))) { closeExp(); D.game = null; return null; }
        closeExp(); if (h.other) return h.other(c, raw); return h.opt(e.buttons.length > 1 ? (rng() < .5 ? 0 : 1) : 0);   // any speech = a choice; Bolt picks for them
      }
      if (e.kind === 'slot') {         // wants a color/animal/food: a slot answer counts, anything else is a kind "ok"
        if (c.intent === e.slotType || (e.slotType === 'color' && c.intent === 'color')) { closeExp(); return h.any(c, raw); }
        if (k && ACTION.has(k)) { closeExp(); D.game = null; return null; }
        closeExp(); return h.any(c, raw);
      }
      // any / done: any speech at all counts
      if (k && ACTION.has(k) && k !== 'knock' && !e.sticky) { closeExp(); D.game = null; return null; }
      closeExp(); return h.any ? h.any(c, raw) : null;
    }
    D.onTap = i => { const e = D.exp; if (!e) return null; if (e.game && D.game !== e.game) { closeExp(); return null; } const b = e.buttons[i]; if (!b) return null; const h = e.h || {}; closeExp();
      if (e.kind === 'yn') return b.yes ? h.yes && h.yes({ intent: 'yes' }) : h.no && h.no({ intent: 'no' });
      if (e.kind === 'opt') return h.opt(i);
      return h.any ? h.any({ intent: 'done', tap: true }, '') : null; };
    D.timeout = () => {
      const e = D.exp; if (!e) return null; const h = e.h || {}, n = (e.n || 0) + 1; D.exp = null; e.n = n; if (e.game && D.game !== e.game) return null;
      if (h.timeout) return h.timeout(n) || null;
      if (e.kind === 'yn' && h.no) return h.no({ intent: 'no', timeout: true });
      if (h.any) return h.any({ intent: null, timeout: true }, '');
      return null;
    };
    // ---------------- stop / leaving ----------------
    function stopReply(g) { const r = R(choose('stop'), { move: 'freeze', dur: 1.6, face: 'happy' }); r.then = () => { if (D.game == null && !D.exp) D.env_play && D.env_play(R(pick(['hk_game', 'st_4']), { face: 'curious' })); }; return r; }
    D.endGame = quiet => { if (D.game && mem && D.gs && D.gs.played) mem.played(D.game, env.date ? env.date() : Date.now()); D.game = null; D.gs = null; closeExp(); };
    D.stop = () => { D.endGame(true); D.exp = null; };
    // ---------------- free chat ----------------
    function freeChat(c, raw) {
      const k = c.intent, m = c.marks || {};
      if (k && !['again', 'stop', 'yes', 'no', 'maybe', 'done', 'word', 'bye', 'sleep'].includes(k)) D.last = { k, slot: c.slot };
      if (!k) return fallback(c);
      // the sentence is doing something with the thing it names
      if (m.says && c.slot && SOUND_ANIMALS.includes(c.slot)) return saysReply(c.slot);
      if (m.likeq && ['animal', 'color', 'food', 'thing'].includes(k)) return likeReply(c);
      if (m.favq || (k === 'favorite')) return favReply(c);
      if (m.myfav && c.slot && ['color', 'animal', 'food'].includes(k)) return myFavReply(c);
      return replyTo(k, c.slot, false, c);
    }
    D.reply = (k, slot) => replyTo(k, slot, false, {});
    D.onTapKey = key => { const r = replyTo(key, null, false, {}); return r; };
    function slotClipId(type, slot) { return (env.ed && env.ed.slotClips && env.ed.slotClips[type + ':' + slot]) || ({ color: 'c_', animal: 'a_', food: 'fo_', thing: 'th_' }[type] + slot); }
    function saysReply(a) {
      if (rng() < .5) {   // Bolt gets it hilariously wrong first
        const wrong = 'as_wrong_' + a, ok = 'as_ok_' + a;
        if (okClip(wrong) && okClip(ok)) {
          expect('any', 9000, [{ e: '👎', no: true }], { any: () => funnyFix(a), timeout: () => funnyFix(a) }, { sticky: true });
          return R(wrong, { move: 'think', dur: 2, face: 'smug' });
        }
      }
      return R(okClip('as_ok_' + a) ? 'as_ok_' + a : slotClipId('animal', a), { move: ANIM_MOVE[a] || 'hop', dur: 2, face: 'joy', fx: /dog|cow/.test(a) ? 'woof' : /lion|dinosaur|tiger|dragon/.test(a) ? 'roar' : 'stars' });
    }
    function funnyFix(a) { const oops = 'as_oops_' + (1 + Math.floor(rng() * 4)); return R(CL[oops] ? [oops, 'as_ok_' + a] : 'as_ok_' + a, { move: ANIM_MOVE[a] || 'hop', dur: 3, face: 'joy', fx: 'giggle' }); }
    function likeReply(c) {
      const clip = slotClipId(c.intent, c.slot); const lead = choose('likeyes');
      return R(CL[clip] ? [lead, clip] : lead, { move: THING_MOVE[c.slot] || ANIM_MOVE[c.slot] || 'hop', dur: 2.2, face: 'happy', fx: 'sparkle' });
    }
    function favReply(c) {
      const cat = c.cat || ({ colors: 'color', animals: 'animal', food: 'food' }[c.intent]) || '';
      const clip = { color: 'fv_color', animal: 'fv_animal', food: 'fv_food', game: 'fv_game' }[cat] || 'fv_any';
      const r = R(clip, { move: 'flex', dur: 2, face: 'star', fx: 'sparkle' });
      const q = { color: 'fq_color', animal: 'fq_animal', food: 'fq_food' }[cat];
      if (q && okClip(q)) r.then = () => D.env_play(askFav(cat, q));
      return r;
    }
    function askFav(cat, q) {
      expect('slot', 14000, [], { any: c2 => c2 && c2.intent === cat && c2.slot ? myFavReply(c2, true) : R(choose('delight'), { move: 'nod', face: 'joy' }), timeout: () => null }, { slotType: cat });
      return R(q, { move: pick(['lookL', 'lookR']), dur: 1.2, face: 'curious' });
    }
    function myFavReply(c, asked) {
      const type = c.intent === 'colors' ? 'color' : c.intent;
      if (mem && c.slot) { mem.setFav(type, c.slot); mem.like(c.slot); mem.engage(type === 'color' ? 'colors' : type === 'animal' ? 'animals' : 'food', 2); }
      D.mem2[type] = c.slot;
      const base = replyTo(type, c.slot, true, c);
      const lead = base.clip; base.clip = CL[lead] ? [lead, choose('remember')] : choose('remember'); base.then = null;
      return base;
    }
    function fallback(c) {
      const r = R(choose('fallback'), { move: pick(['hop', 'lookL', 'smallWave', 'sway', 'nod']), dur: 1.3, face: pick(['curious', 'joy', 'surprised', 'star']), fx: 'q' });
      const roll = rng();
      r.then = () => { if (roll < .3 ? bringBack() : false) return; if (roll < .7) maybeHook('fun', 1); };
      return r;
    }
    function bringBack() {   // a callback to something the child told Bolt
      const o = []; const md = mem ? mem.data : null;
      if (D.mem2.color && CL['cm_' + D.mem2.color]) o.push(['cm_' + D.mem2.color, 'rainbow2']);
      if (D.mem2.animal && CL['am_' + D.mem2.animal]) o.push(['am_' + D.mem2.animal, 'stars']);
      if (md && md.fav.color && CL['cm_' + md.fav.color]) o.push(['cm_' + md.fav.color, 'rainbow2']);
      if (md && md.fav.animal && CL['am_' + md.fav.animal]) o.push(['am_' + md.fav.animal, 'stars']);
      if (md && md.fav.food && CL['fm_' + md.fav.food]) o.push(['fm_' + md.fav.food, 'chomp']);
      if (!o.length) return false; const x = pick(o);
      if (x[0].startsWith('cm_')) D.tintNext = COLOR_PAL[x[0].slice(3)];
      D.env_play(R(x[0], { move: 'cheer', dur: 1.6, face: 'happy', fx: x[1], tint: x[0].startsWith('cm_') ? x[0].slice(3) : null })); return true;
    }
    // ---------------- the intent table ----------------
    function replyTo(k, slot, answered, c) {
      const M = D.mem2; c = c || {};
      switch (k) {
        case 'greet': { const r = R(choose('greet'), { move: pick(['wave', 'hop', 'spinHappy']), dur: 1.6, face: pick(['joy', 'star']) }); if (rng() < .35) r.then = () => { bringBack() || maybeHook('game', .6); }; return r; }
        case 'name_q': return R(choose('name_q'), { move: pick(['flex', 'wave']), dur: 2, face: 'joy', fx: 'sparkle' });
        case 'my_name': case 'kid': return R(choose('kid'), { move: 'cheer', dur: 2, face: 'happy', fx: 'sparkle' });
        case 'bolt': return R(choose('bolt'), { move: pick(['wave', 'hop']), dur: 1.4, face: pick(['joy', 'star']) });
        case 'play': return playPicker();
        // tone rule (Anton 2026-11-25): Bolt is a friendly robot, not an affectionate one. Affection from the child gets a cheerful redirect
        // ("let's play / dance / learn"), never mirrored love/friendship/hugs/hearts. A dance/learn line is followed by the dance; a play line by the game picker.
        case 'affection': { const id = choose('affection'); const r = R(id, { move: pick(['dance', 'cheer', 'spinHappy']), dur: 1.9, face: pick(['star', 'joy']), fx: 'stars' });
          const base = String(id).replace('@N:', ''), learnG = ['spy', 'animals', 'count'].filter(g => availableGames().includes(g));
          const said = ((CL && CL[base]) || [''])[0].toLowerCase();
          if (/\bplay\b/.test(said)) r.then = () => { D.env_play && D.env_play(playPicker()); };                       // "let's play" -> game picker
          else if (/\blearn\b/.test(said) && learnG.length) r.then = () => { D.env_play && D.env_play(gameInvite(pick(learnG))); };   // "let's learn" -> a learning game
          else r.then = () => D.env_do && D.env_do({ move: 'dance', dur: 2.4, face: 'star', burst: ['#ffd23f', '#5ad1ff', '#fff'] });       // "let's dance/sing" -> Bolt dances
          return r; }
        case 'dance': return withHook(R(choose('dance'), { move: 'dance', dur: 3.6, face: pick(['star', 'cool', 'joy']), fx: 'disco' }), 'dance', .5);
        case 'song_jingle': case 'song_birthday': { const sid = k === 'song_jingle' ? 'jingle' : 'birthday';
          if (env.hasSong && env.hasSong(sid)) return Object.assign(R(okClip(sid === 'jingle' ? 'sg_jingle_intro' : 'sg_bday_intro') ? (sid === 'jingle' ? 'sg_jingle_intro' : 'sg_bday_intro') : choose('sing'), { move: 'sing', dur: 2.8, face: 'sing', fx: 'notes' }), { song: sid });
          return R(choose('sing'), { move: 'sing', dur: 2.8, face: 'sing', fx: 'notes' }); }
        case 'sing': { const w = env.world && env.world(); let sid = (w && w.sing && w.sing.sing) || null;     // in season (or on the birthday) Bolt sings a real song
          if (sid && env.hasSong && env.hasSong(sid)) { if (sid === 'jingle') { const a = ['deck', 'santa', 'jingle'].filter(x => env.hasSong(x)); if (rng() < .4 && a.length) sid = a[Math.floor(rng() * a.length)]; } return Object.assign(R(okClip('sg_sing_intro') ? 'sg_sing_intro' : choose('sing'), { move: 'sing', dur: 2.8, face: 'sing', fx: 'notes' }), { song: sid }); } }
        // falls through to the plain sing reply
        case 'sing_plain': return withHook(R(choose('sing'), { move: pick(['sing', 'sing', 'robot']), dur: 2.8, face: pick(['sing', 'whistle']), fx: 'notes' }), 'sing', .4);
        case 'jump': return R(choose('jump'), { move: pick(['hop', 'backflip', 'hop']), dur: 1.2, face: pick(['joy', 'star']), fx: 'boing' });
        case 'rocket': return withHook(R(choose('rocket'), { move: pick(['hover', 'rocket']), dur: 2.4, face: pick(['star', 'determined']), fx: 'jet' }), 'rocket', .6);
        case 'funny': return funnyReply();
        case 'knock': return startGame('knock');
        case 'happy': return withHook(R(choose('happy'), { move: pick(['spinHappy', 'dance']), dur: 1.6, face: 'joy', fx: 'stars' }), 'happy', .5);
        case 'song_teeth': case 'song_cleanup': case 'song_nice': case 'song_breathe': case 'song_snowbot': case 'song_santa': { const sid = { song_teeth: 'teeth', song_cleanup: 'cleanup', song_nice: 'nice', song_breathe: 'breathe', song_snowbot: 'snowbot', song_santa: 'santa' }[k];
          return Object.assign(R(okClip('sg_sing_intro') ? 'sg_sing_intro' : choose('sing'), { move: sid === 'breathe' ? 'nod' : 'sing', dur: 2.4, face: sid === 'breathe' ? 'love' : 'sing', fx: 'notes' }), env.hasSong && env.hasSong(sid) ? { song: sid } : {}); }
        case 'dress': { const w = env.world && env.world(), wk = w && w.weather, wx = wk ? (wk.kind === 'snow' ? 'snow' : wk.kind === 'rain' || wk.kind === 'storm' ? 'rain' : wk.cold ? 'cold' : wk.hot ? 'hot' : null) : null, s = w ? w.season : null;   // weather beats season; sings the matching short song
          const k = wx === 'snow' ? 'snow' : wx === 'cold' || (!wx && s === 'winter') ? 'cold' : wx === 'rain' ? 'rain' : wx === 'hot' || (!wx && s === 'summer') ? 'hot' : (!wx && s === 'spring') ? 'rain' : 'cold';
          const sid = k === 'snow' ? 'cold' : k, id = 'dr_' + k, r = R(okClip(id) ? id : choose('sing'), { move: 'sing', dur: 2.6, face: 'sing', fx: 'notes' }); if (env.hasSong && env.hasSong(sid)) r.song = sid; return r; }
        case 'sad': { const r = sadReply(); if (r && env.hasSong && env.hasSong('breathe') && !r.song && rng() < .5) r.song = 'breathe'; return r; }
        case 'mad': { const r = R(choose('mad'), { move: 'stomp', dur: 1.8, face: 'determined', then: () => D.env_do && D.env_do({ move: 'stretch', dur: 1.4, face: 'happy' }) }); if (env.hasSong && env.hasSong('breathe')) { r.song = 'breathe'; r.then = null; } return r; }
        case 'scared': { const r = R(choose('scared'), { move: 'brave', dur: 2, face: 'determined', fx: 'sparkle' }); if (env.hasSong && env.hasSong('breathe') && rng() < .4) { r.song = 'breathe'; } return r; }
        case 'hurt': return R(choose('hurt') || choose('grownup'), { move: 'nod', dur: 2.2, face: 'happy', fx: 'sparkle' });       // never medical advice: just "tell a grown-up"
        case 'grownup': return R(choose('grownup') || choose('hurt'), { move: 'nod', dur: 2.4, face: 'happy', fx: 'sparkle' });
        case 'lonely': return R(choose('lonely') || choose('miss'), { move: 'nod', dur: 2.4, face: 'happy', fx: 'sparkle' });
        case 'frustrated': { const r = R(choose('frustrated') || choose('sad'), { move: 'nod', dur: 2, face: 'determined', fx: 'sparkle' }); if (env.hasSong && env.hasSong('breathe') && rng() < .5) r.song = 'breathe'; return r; }
        case 'jealous': { const r = R(choose('jealous') || choose('sad'), { move: 'nod', dur: 2.2, face: 'happy', fx: 'sparkle' }); if (env.hasSong && env.hasSong('nice') && rng() < .35) r.song = 'nice'; return r; }
        case 'embarrassed': return R(choose('embarrassed') || choose('sorry'), { move: 'nod', dur: 2.2, face: 'happy', fx: 'sparkle' });
        case 'proud': return R(choose('proud') || choose('praise'), { move: pick(['spinHappy', 'dance', 'hop']), dur: 1.8, face: 'joy', fx: 'stars' });
        case 'miss': return R(choose('miss'), { move: 'nod', dur: 2.4, face: 'happy', fx: 'sparkle' });
        case 'tired': return tiredReply();
        case 'bored': { const r = R(choose('bored'), { move: 'hop', dur: 1.2, face: 'star', fx: 'sparkle' }); r.then = () => D.env_play(playPicker(true)); return r; }
        case 'hungry': { const r = R(choose('hungry'), { move: 'chomp', dur: 1.6, face: 'joy', fx: 'chomp' }); if (okClip('hu_gu')) r.then = () => D.env_play(R('hu_gu', { move: 'nod', dur: 2, face: 'happy' })); else withHook(r, 'food', .5); return r; }
        case 'numbers': return countReply(c.num || (slot && +slot) || 0);
        case 'colors': return R(choose('colors'), { move: 'colors', dur: 2.4, face: 'star', fx: 'rainbow', then: () => maybeHook('color', .7) });
        case 'animals': return R(choose('animals'), { move: 'puppy', dur: 2.2, face: 'joy', fx: 'woof', then: () => maybeHook('animal', .7) });
        case 'color': { const again = M.color === slot && !answered; if (!M.color || answered) M.color = slot;
          const favC = mem && mem.fav('color') === slot && !answered;
          return R(favC && CL['cm_' + slot] ? 'cm_' + slot : again && CL['cm_' + slot] ? 'cm_' + slot : 'c_' + slot, { move: 'spinHappy', dur: 1.4, face: again || favC ? 'love' : 'star', fx: 'rainbow2', tint: slot, then: () => maybeHook('color', .45) }); }
        case 'animal': { const again = M.animal === slot && !answered; if (!M.animal || answered) M.animal = slot;
          const r = R(again && CL['am_' + slot] ? 'am_' + slot : 'a_' + slot, { move: ANIM_MOVE[slot] || 'hop', dur: 2, face: again ? 'love' : pick(['joy', 'star']), fx: /dog|cow/.test(slot) ? 'woof' : /dinosaur|lion|tiger|dragon/.test(slot) ? 'roar' : 'stars' });
          r.then = () => { if (!petAsk(slot)) maybeHook('animal', .4); }; if (/dragon|dinosaur|shark|unicorn/.test(slot) && !answered) r.wow = 'surprise'; return r; }
        case 'food': { if (answered || !M.food) M.food = slot; const fav = mem && mem.fav('food') === slot && !answered; return R(fav && CL['fm_' + slot] ? 'fm_' + slot : 'fo_' + slot, { move: 'chomp', dur: 1.6, face: 'joy', fx: 'chomp' }); }
        case 'thing': { const r = R(slotClipId('thing', slot), { move: THING_MOVE[slot] || 'hop', dur: 1.8, face: pick(['joy', 'star']), fx: slot === 'airplane' ? 'jet' : 'stars' }); if (/rocket|superhero|spaceship/.test(slot)) r.wow = 'surprise'; return r; }
        case 'word': return fallback(c);
        case 'game': return gameFromSlot(slot);
        case 'yes': return yesAlone();
        case 'no': { const r = R(choose('no'), { move: 'nod', dur: 1.2, face: 'happy' }); if (r.clip === 'no_3') r.then = () => maybeHook('game', 1); return r; }
        case 'maybe': return R(choose('maybe'), { move: 'think', dur: 1.2, face: 'curious' });
        case 'done': return R(choose('delight'), { move: 'cheer', dur: 1.4, face: 'joy', fx: 'stars' });
        case 'bye': return R(choose('bye'), { move: 'wave', dur: 2, face: 'joy', sleep: true });
        case 'sleep': return startGame('night');
        case 'what': return R(choose('what'), { move: pick(['lookL', 'lookR']), dur: 1.4, face: 'curious', fx: 'sparkle' });
        case 'praise': return R(choose('praise'), { move: pick(['cheer', 'spinHappy']), dur: 1.6, face: 'star', fx: 'stars' });
        case 'thanks': return R(choose('thanks'), { move: 'nod', dur: 1.2, face: 'happy', fx: 'sparkle' });
        case 'sorry': return R(choose('sorry'), { move: 'nod', dur: 1.6, face: 'happy' });
        case 'help': return R(choose('help'), { move: 'flex', dur: 1.6, face: 'determined', fx: 'sparkle' });
        case 'whereru': return R(choose('whereru'), { move: 'peek', dur: 3.2, face: 'wonder', fx: 'sparkle' });
        case 'howold': return R(choose('howold'), { move: pick(['flex', 'hop']), dur: 1.8, face: 'joy' });
        case 'howru': { const r = R(choose('howru'), { move: 'spinHappy', dur: 1.5, face: 'joy' }); r.then = () => howAreYouAsk(); return r; }
        case 'whatdoing': return R(choose('whatdoing'), { move: pick(['sway', 'smallWave']), dur: 1.6, face: 'joy' });
        case 'again': return againReply();
        case 'stop': return stopReply();
        case 'favorite': return favReply(c);
        case 'tickle': return R(choose('tickle'), { move: pick(['tickle', 'laugh', 'spinHappy']), dur: 1.5, face: pick(['joy', 'wink', 'dizzy', 'giggle']), fx: 'giggle' });
        case 'dance_pic': return replyTo('dance');
      }
      // picture-menu keys that are not intents
      if (k === 'sleep') return startGame('night');
      return fallback(c);
    }
    function withHook(r, topic, p) { const prev = r.then; r.then = () => { if (prev) prev(); maybeHook(topic, p); }; return r; }
    function yesAlone() {
      const r = R(choose('yes'), { move: 'hop', dur: 1, face: 'joy', fx: 'stars' }); r.then = () => maybeHook('game', .5); return r;
    }
    function funnyReply() {
      if (rng() < .3 && D.session.jokes.length < 3) return startGame('knock');
      return R(choose('funny'), { move: pick(['laugh', 'tickle', 'backflip']), dur: 2, face: pick(['joy', 'wink', 'dizzy', 'giggle']), fx: 'giggle' });
    }
    function sadReply() {
      const r = R(choose('sad'), { move: 'nod', dur: 2.2, face: 'happy', fx: 'sparkle' });
      r.then = () => { D.env_play(R('sa_q', { move: 'lookL', face: 'happy', ask: null })); expect('yn', 10000, YN, { yes: () => R(choose('hug'), { move: 'sway', dur: 3.2, face: 'happy' }), no: () => R(choose('yes'), { move: 'nod', dur: 1.2, face: 'happy' }), timeout: () => null }); };
      return r;
    }
    function tiredReply() {
      const r = R('ti_1', { move: 'yawn', dur: 1.8, face: 'sleepy' });
      r.then = () => { expect('yn', 9000, YN, { yes: () => startGame('night'), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => R('ti_2', { move: 'sway', dur: 2, face: 'sleepy' }) }); };
      return r;
    }
    function howAreYouAsk() {   // "How are you?" -> Bolt listens for a feeling (words or the two faces)
      expect('opt', 12000, [{ e: '😀', word: 'happy' }, { e: '😢', word: 'sad' }], { opt: i => replyTo(i ? 'sad' : 'happy'), feel: c => replyTo(c.intent, null, false, c), other: () => R(choose('delight'), { move: 'nod', dur: 1.2, face: 'joy' }), timeout: () => null });
    }
    function againReply() {
      const l = D.last; if (!l) return R(choose('again'), { move: 'hop', face: 'joy', then: () => maybeHook('game', 1) });
      const lead = choose('again'), r = replyTo(l.k, l.slot, false, {});
      if (CL[lead]) r.clip = [lead].concat(r.clip); return r;
    }
    function countReply(n) {
      if (n < 1 || n > 10) return R(choose('numbers'), { move: 'cheer', dur: 1.6, face: 'star', fx: 'stars' });
      return R([`ct_${n}`, choose('countok') || 'cf_ok_' + (1 + Math.floor(rng() * 3))], { move: 'clap', dur: 0.5 + n * .55, face: 'star', fx: 'stars' });
    }
    // ---------------- hooks: Bolt keeps the conversation going ----------------
    function maybeHook(topic, p) {
      if (D.exp || D.game) return false; if (D.sinceQ < 2) return false; if (rng() > (p == null ? 1 : p)) return false;
      D.chain++; const ks = HOOK_AT[topic] || ['game'];
      let kind = ks.includes('pet') && pickPetKind() ? 'pet' : pick(ks.filter(x => x !== 'pet').concat(topic === 'fun' || topic === 'game' ? ['game'] : []));
      if (D.chain >= 6 && rng() < .6) kind = 'game';
      const r = hookFor(kind); if (r) { D.env_play(r); return true; } return false;
    }
    function pickPetKind() { return null; }
    function hookFor(kind) {
      switch (kind) {
        case 'color': expect('any', 12000, [{ e: '✅', done: true }], { any: c => R(choose('delight'), { move: 'cheer', dur: 1.4, face: 'star', fx: 'rainbow2', then: () => maybeHook('fun', .35) }), timeout: () => null }); return R('hk_color', { move: 'lookUp', dur: 1.4, face: 'curious' });
        case 'animal': { const a = D.mem2.animal; expect('any', 11000, [{ e: '🔊', done: true }], { any: () => R(okClip('as_ok_' + a) ? 'as_ok_' + a : choose('delight'), { move: ANIM_MOVE[a] || 'hop', dur: 2.2, face: 'joy', fx: 'woof' }), timeout: () => null }); return R('hk_animal', { move: 'lookUp', dur: 1.4, face: 'curious' }); }
        case 'food': expect('yn', 9000, YN, { yes: () => R(choose('yes'), { move: 'chomp', dur: 1.4, face: 'joy', fx: 'chomp' }), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); return R('hk_food', { move: 'think', dur: 1.2, face: 'curious' });
        case 'dance': expect('yn', 9000, YN, { yes: () => replyTo('dance'), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); return R('hk_dance', { move: 'sway', dur: 1.2, face: 'star' });
        case 'song': expect('yn', 9000, YN, { yes: () => replyTo('sing'), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); return R('hk_song', { move: 'sway', dur: 1.2, face: 'sing' });
        case 'rocket': expect('yn', 10000, YN, { yes: () => startGame('rocket'), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); return R('hk_rocket', { move: 'hover', dur: 1.5, face: 'star' });
        case 'happy': expect('any', 12000, [], { any: () => R(choose('delight'), { move: 'spinHappy', dur: 1.4, face: 'joy', fx: 'stars' }), timeout: () => null }); return R('hk_happy', { move: 'lookUp', dur: 1.4, face: 'curious' });
        case 'fun': expect('any', 12000, [], { any: (c, raw) => (c && c.intent && c.intent !== 'yes' && c.intent !== 'no') ? replyTo(c.intent, c.slot, false, c) : R(choose('delight'), { move: 'hop', face: 'joy', fx: 'stars' }), timeout: () => null }); return R('hk_fun', { move: pick(['lookL', 'lookR']), dur: 1.4, face: 'curious' });
        case 'game': default: return gameInvite();
      }
    }
    // ---------------- games ----------------
    const availableGames = () => GAME_IDS.filter(g => g !== 'night' && !(BOLT_GAMES.has(g) && !env.isBolt()));
    function pickGame(exclude) {
      const L0 = availableGames().filter(g => g !== exclude); const lastG = mem ? mem.data.last.game : '';
      return wpick(L0, g => topicW(GAME_TOPIC[g]) * (g === lastG ? .5 : 1) / (1 + (mem ? (mem.data.plays[g] || 0) * .15 : 0)));
    }
    function gameInvite(g) {
      g = g || pickGame(); const inv = GAME_INVITE[g];
      expect('yn', 10000, YN, { yes: () => startGame(g), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null });
      return R(inv, { move: pick(['hop', 'lookL', 'wave']), dur: 1.2, face: 'star' });
    }
    function playPicker(noLead) {
      // two app games / dance as picture buttons (existing pk_ pairs), or one talking-game invitation
      if (rng() < .45) return gameInvite();
      const PAIRS = { gr: ['gobble', 'rocket'], gh: ['gobble', 'hero'], rh: ['rocket', 'hero'], rd: ['rocket', 'dance'], gd: ['gobble', 'dance'], hd: ['hero', 'dance'] };
      const keys = Object.keys(PAIRS), key = pick(keys), pr = PAIRS[key];
      expect('opt', 14000, pr.map(g => ({ e: null, game: g, intent: 'game', slot: g })), { opt: i => startAppGame(pr[i]), timeout: () => null });
      const r = R(noLead ? 'pk_' + key : 'pk_' + key, { move: 'spinHappy', dur: 1.3, face: 'star', fx: 'sparkle' });
      if (!noLead) { const lead = choose('play'); r.clip = [lead, 'pk_' + key]; }
      return r;
    }
    function startAppGame(g) {
      if (g === 'dance') return replyTo('dance');
      if (mem) mem.played(g === 'rocket' ? 'rocketride' : g); return R('go_' + g, { move: 'spinHappy', dur: 1.3, face: 'star', fx: 'sparkle', launch: g });
    }
    function gameFromSlot(slot) {
      if (APP_GAMES[slot]) return startAppGame(slot);
      if (slot === 'dance') return replyTo('dance');
      const map = { pretend: pick(['rocket', 'tea', 'dino']), spy: 'spy', animals: 'animals', simon: 'simon', silly: 'silly', count: 'count', freeze: 'freeze', peek: 'peek' };
      const g = map[slot]; if (!g) return fallback({});
      if (BOLT_GAMES.has(g) && !env.isBolt()) return gameInvite();
      return startGame(g);
    }
    D.startGame = g => startGame(g);
    D.games = () => GAME_IDS.slice();
    function startGame(g) {
      D.game = g; D.gs = { played: false, round: 0, n: 0 }; D.chain = 0; closeExp();
      const f = { spy: spyStart, animals: animalsStart, simon: simonStart, rocket: rocketStart, tea: teaStart, dino: dinoStart, silly: sillyStart, count: countStart, freeze: freezeStart, knock: knockStart, peek: peekStart, night: nightStart }[g];
      if (!f) { D.game = null; return fallback({}); }
      return f();
    }
    // chain helper: play the reply built by fn after the current line
    const next = (r, fn) => { r.then = () => { if (D.game) { const x = fn(); if (x) D.env_play(x); } }; return r; };
    function praise(extraMove) { return pick(['sm_ok_1', 'sm_ok_2', 'sm_ok_3', 'sm_ok_4', 'sm_ok_5']); }
    const tapDone = [{ e: '✅', done: true }];
    function endOrAgain(g, endClip) {
      D.gs.played = true; const gg = g;
      const r = R(endClip && okClip(endClip) ? endClip : 'ge_done', { move: 'cheer', dur: 2, face: 'star', fx: 'stars' });
      r.then = () => {
        D.endGame(); expect('yn', 10000, YN, { yes: () => { D.env_say_lead = 'ag_1'; return startGame(gg); }, no: () => { const x = R('ge_new', { move: 'hop', face: 'joy' }); x.then = () => { const ng = pickGame(gg); D.env_play(gameInvite(ng)); }; return x; }, timeout: () => null });
        D.env_play(R('ge_again', { move: 'lookL', dur: 1.2, face: 'curious' }));
      };
      return r;
    }
    // ---- I spy (colors) ----
    function spyStart() {
      const fav = mem && mem.fav('color'); let cs = COLORS7.slice().sort(() => rng() - .5); if (fav && cs.includes(fav)) { cs = [fav].concat(cs.filter(x => x !== fav)); if (rng() < .4) cs.reverse(); }
      D.gs.colors = cs.slice(0, 3); D.gs.round = 0;
      return next(R('sp_intro', { move: 'lookUp', dur: 2.4, face: 'curious', fx: 'sparkle' }), spyRound);
    }
    function spyRound() {
      const col = D.gs.colors[D.gs.round]; if (!col) return endOrAgain('spy', 'sp_end');
      const found = () => { D.gs.round++; return R([pick(['sp_ok_1', 'sp_ok_2', 'sp_ok_3']), 'c_' + col], { move: 'cheer', dur: 3, face: 'star', fx: 'rainbow2', tint: col, then: () => { if (D.game === 'spy') D.env_play(spyRound()); } }); };
      expect('any', 12000, tapDone, { any: found, timeout: n => n === 1 ? (expect('any', 9000, tapDone, { any: found, timeout: () => { D.gs.round++; return R('sp_skip', { move: 'shrug', dur: 2, face: 'curious', then: () => { if (D.game === 'spy') D.env_play(spyRound()); } }); } }), R('sp_wait', { move: 'lookL', dur: 1.8, face: 'curious' })) : null }, { sticky: true });
      return R('sp_' + col, { move: 'lookUp', dur: 2.2, face: 'curious', tint: col });
    }
    // ---- animal sounds ----
    function animalsStart() {
      const fav = mem && mem.fav('animal'); let as = SOUND_ANIMALS.slice().sort(() => rng() - .5); if (fav && as.includes(fav)) as = [fav].concat(as.filter(x => x !== fav));
      D.gs.animals = as.slice(0, 4); D.gs.round = 0;
      return next(R('as_intro', { move: 'hop', dur: 2.2, face: 'joy', fx: 'sparkle' }), animalRound);
    }
    function animalRound() {
      const a = D.gs.animals[D.gs.round]; if (!a) return endOrAgain('animals', 'as_end');
      const wrongRound = D.gs.round % 2 === 0; D.gs.round++;
      const fin = () => { return R(L(parts('as_ok_' + a)).clip, { move: ANIM_MOVE[a] || 'hop', dur: 2.6, face: 'joy', fx: /dog|cow|pig/.test(a) ? 'woof' : /lion/.test(a) ? 'roar' : 'stars', then: () => { if (D.game === 'animals') D.env_play(animalRound()); } }); };
      if (wrongRound) {   // Bolt gets it hilariously wrong; the child fixes him
        const fix = () => { const r = fin(); r.clip = ['as_oops_' + (1 + Math.floor(rng() * 4)), 'as_ok_' + a]; r.face = 'giggle'; return r; };
        expect('any', 9000, [{ e: '👎', no: true }], { any: fix, timeout: fix }, { sticky: true });
        return R('as_wrong_' + a, { move: 'think', dur: 2, face: 'smug' });
      }
      expect('any', 10000, [{ e: ANIM_EMOJI[a], done: true }], { any: fin, timeout: fin }, { sticky: true });
      return R('as_q_' + a, { move: 'lookUp', dur: 1.4, face: 'curious' });
    }
    // ---- Bolt Says ----
    function simonStart() {
      D.gs.cmds = Object.keys(SIMON).sort(() => rng() - .5).slice(0, 5); D.gs.round = 0;
      return next(R('sm_intro', { move: 'wave', dur: 2.2, face: 'star', fx: 'sparkle' }), simonRound);
    }
    function simonRound() {
      const cmd = D.gs.cmds[D.gs.round]; if (!cmd) return endOrAgain('simon', 'sm_end'); D.gs.round++;
      const ok = () => { const r = R(praise(), { move: 'cheer', dur: 1.8, face: 'star', fx: 'stars' }); if (cmd === 'nose' && rng() < .6) { r.clip = ['sm_ok_' + (1 + Math.floor(rng() * 5)), 'sm_nose2']; r.dur = 3; } r.then = () => { if (D.game === 'simon') D.env_play(simonRound()); }; return r; };
      expect('any', 7500, tapDone, { any: ok, timeout: ok }, { sticky: true });
      return R('sm_' + cmd, { move: SIMON[cmd][0], dur: 2.6, face: SIMON[cmd][1] });
    }
    // ---- pretend play ----
    const optBtns = (a, b) => [a, b];
    function rocketStart() { return next(R('rt_1', { move: 'hop', dur: 2.4, face: 'star', fx: 'sparkle' }), () => { const r = R('rt_2', { move: 'rocket', dur: 3.4, face: 'determined', fx: 'jet' }); return next(r, rocketGo); }); }
    function rocketGo() {
      expect('opt', 12000, optBtns({ e: '🌙', word: 'moon' }, { e: '⭐', word: 'star', alt: ['stars'] }), { opt: i => { const r = R(i ? 'rt_star' : 'rt_moon', { move: i ? 'hover' : 'bunny', dur: 3, face: 'wonder', fx: 'stars' }); return next(r, rocketAlien); }, timeout: () => { const r = R('rt_moon', { move: 'bunny', dur: 3, face: 'wonder', fx: 'stars' }); return next(r, rocketAlien); } });
      return R('rt_3', { move: 'hover', dur: 3, face: 'wonder', fx: 'jet' });
    }
    function rocketAlien() {
      expect('any', 9000, [{ e: '👋', done: true }], { any: () => next(R('rt_5', { move: 'wave', dur: 2.4, face: 'joy', fx: 'sparkle' }), rocketComet), timeout: () => next(R('rt_5', { move: 'wave', dur: 2.4, face: 'joy', fx: 'sparkle' }), rocketComet) }, { sticky: true });
      return R('rt_4', { move: 'lookUp', dur: 2.4, face: 'wonder' });
    }
    function rocketComet() {
      const go = i => next(R(i ? 'rt_slow' : 'rt_fast', { move: i ? 'sway' : 'rocket', dur: 3, face: i ? 'happy' : 'joy', fx: i ? 'stars' : 'jet' }), rocketHome);
      expect('opt', 11000, optBtns({ e: '🐇', word: 'fast', alt: ['faster', 'zoom'] }, { e: '🐢', word: 'slow', alt: ['slowly'] }), { opt: go, timeout: () => go(0) });
      return R('rt_6', { move: 'hop', dur: 2.6, face: 'surprised', fx: 'star' });
    }
    function rocketHome() {
      expect('any', 9000, [{ e: '👋', done: true }], { any: () => rocketEnd(), timeout: () => rocketEnd() }, { sticky: true });
      return R('rt_7', { move: 'wave', dur: 2.4, face: 'happy' });
    }
    const rocketEnd = () => endOrAgain('rocket', 'rt_8');
    function teaStart() { return next(R('tp_1', { move: 'sway', dur: 3, face: 'joy', fx: 'sparkle' }), teaSugar); }
    function teaSugar() {
      const a = yes => next(R(yes ? 'tp_yes' : 'tp_no', { move: yes ? 'cheer' : 'nod', dur: 2.6, face: yes ? 'star' : 'happy', fx: yes ? 'stars' : null }), teaSip);
      expect('yn', 10000, [{ e: '🍬', yes: true }, { e: '🚫', no: true }], { yes: () => a(true), no: () => a(false), timeout: () => a(true) });
      return R('tp_2', { move: 'think', dur: 1.8, face: 'curious' });
    }
    function teaSip() { return R('tp_3', { move: 'tea', dur: 3.6, face: 'happy', fx: 'sparkle', then: () => { if (D.game === 'tea') D.env_play(teaCookie()); } }); }
    function teaCookie() {
      const a = yes => next(R(yes ? 'tp_cookie' : 'tp_nocookie', { move: 'chomp', dur: 2.6, face: 'joy', fx: 'chomp' }), () => endOrAgain('tea', 'tp_5'));
      expect('yn', 10000, [{ e: '🍪', yes: true }, { e: '🚫', no: true }], { yes: () => a(true), no: () => a(false), timeout: () => a(true) });
      return R('tp_4', { move: 'lookL', dur: 1.6, face: 'curious' });
    }
    function dinoStart() { return next(R('ds_1', { move: 'stomp', dur: 2.8, face: 'determined', fx: 'roar' }), dinoSize); }
    function dinoSize() {
      const go = i => next(R(i ? 'ds_small' : 'ds_big', { move: i ? 'tiptoe' : 'stomp', dur: 3, face: i ? 'happy' : 'determined', fx: i ? null : 'roar' }), dinoSneak);
      expect('opt', 11000, optBtns({ e: '🦖', word: 'big', alt: ['large', 'huge'] }, { e: '🐣', word: 'small', alt: ['tiny', 'little', 'baby'] }), { opt: go, timeout: () => go(0) });
      return R('ds_2', { move: 'lookUp', dur: 2.2, face: 'curious' });
    }
    function dinoSneak() { return R('ds_3', { move: 'tiptoe', dur: 3, face: 'curious', then: () => { if (D.game === 'dino') D.env_play(R('ds_4', { move: 'hop', dur: 2.6, face: 'surprised', fx: 'roar', then: () => { if (D.game === 'dino') D.env_play(dinoRoar()); } })); } }); }
    function dinoRoar() {
      expect('any', 9000, [{ e: '🦖', done: true }], { any: () => dinoEnd(), timeout: () => dinoEnd() }, { sticky: true });
      return R('ds_5', { move: 'roar', dur: 3, face: 'determined', fx: 'roar' });
    }
    function dinoEnd() { return next(R('ds_6', { move: 'roar', dur: 2.6, face: 'star', fx: 'roar' }), () => endOrAgain('dino', 'ds_7')); }
    // ---- silly or real ----
    const SILLY = ['sr_s1', 'sr_s2', 'sr_s3', 'sr_s4', 'sr_s5', 'sr_s6'], REAL = ['sr_r1', 'sr_r2', 'sr_r3', 'sr_r4', 'sr_r5', 'sr_r6'];
    function sillyStart() {
      const mix = SILLY.slice().sort(() => rng() - .5).slice(0, 3).map(id => ({ id, silly: true })).concat(REAL.slice().sort(() => rng() - .5).slice(0, 2).map(id => ({ id, silly: false }))).sort(() => rng() - .5);
      D.gs.items = mix; D.gs.round = 0; return next(R('sr_intro', { move: 'think', dur: 2.6, face: 'curious' }), sillyRound);
    }
    function sillyRound() {
      const it = D.gs.items[D.gs.round]; if (!it) return endOrAgain('silly', 'sr_end'); D.gs.round++;
      const answer = pickSilly => { const right = pickSilly === it.silly; const r = R([it.silly ? 'sr_isS' : 'sr_isR', right ? pick(['sr_yes_1', 'sr_yes_2', 'sr_yes_3']) : pick(['sr_close_1', 'sr_close_2', 'sr_close_3'])], { move: it.silly ? 'laugh' : 'nod', dur: 3.4, face: it.silly ? 'giggle' : 'happy', fx: right ? 'stars' : 'giggle' }); r.then = () => { if (D.game === 'silly') D.env_play(sillyRound()); }; return r; };
      expect('opt', 11000, optBtns({ e: '🤪', word: 'silly', alt: ['funny'] }, { e: '✅', word: 'real', alt: ['true', 'really'] }), { opt: i => answer(i === 0), timeout: () => answer(it.silly) });
      return R(it.id, { move: it.silly ? 'think' : 'nod', dur: 2.2, face: 'curious' });
    }
    // ---- counting on fingers ----
    function countStart() { D.gs.ns = [2, 3, 1, 4, 5].sort(() => rng() - .5).slice(0, 4); D.gs.round = 0; return next(R('cf_intro', { move: 'flex', dur: 2, face: 'star', fx: 'sparkle' }), countRound); }
    function countRound() {
      const n = D.gs.ns[D.gs.round]; if (!n) return endOrAgain('count', 'cf_end'); D.gs.round++;
      const ok = () => { const r = R(['ct_' + n, 'cf_ok_' + (1 + Math.floor(rng() * 3))], { move: 'clap', dur: .6 * n + 1.4, face: 'star', fx: 'stars' }); r.then = () => { if (D.game === 'count') D.env_play(countRound()); }; return r; };
      expect('any', 9000, tapDone, { any: ok, timeout: ok }, { sticky: true, fingers: n });
      return R('cf_' + n, { move: 'point', dur: 2, face: 'curious', fingers: n });
    }
    // ---- freeze dance ----
    function freezeStart() { return next(R('fd_1', { move: 'wave', dur: 2.6, face: 'star' }), freezeRound); }
    function freezeRound() {
      if (D.gs.round >= 3) return endOrAgain('freeze', 'fd_6'); D.gs.round++;
      const r = R('fd_2', { move: 'dance', dur: 3.8, face: 'cool', fx: 'disco', wait: 2200 });
      r.then = () => { if (D.game !== 'freeze') return; D.env_play(R('fd_3', { move: 'freeze', dur: 3.4, face: 'shh', then: () => { if (D.game === 'freeze') D.env_play(R(D.gs.round < 3 ? 'fd_4' : 'fd_4', { move: 'laugh', dur: 1.8, face: 'giggle', fx: 'giggle', then: () => { if (D.game === 'freeze') D.env_play(freezeRound()); } })); }, wait: 1800 })); };
      return r;
    }
    // ---- knock knock ----
    // Alex rule (Anton): no assuring lines, so the 'Boo who? Don't cry!' joke is out (kj_boo/kj_boo_p kept in clips.js, never played).
    const JOKES = [['kj_cow', 'kj_cow_p'], ['kj_let', 'kj_let_p']];
    function knockStart() {
      const mine = JOKES.filter(j => okClip(j[0]) && okClip(j[1])); const un = mine.filter(j => !D.session.jokes.includes(j[0])); const j = pick(un.length ? un : mine); D.session.jokes.push(j[0]); D.gs.joke = j;
      const who = [{ e: '❓', done: true }];
      const stage2 = () => { expect('any', 8000, who, { any: punch, timeout: punch }, { sticky: true }); return R(j[0], { move: 'point', dur: 1.4, face: 'wink' }); };
      const punch = () => { const r = R(j[1], { move: 'laugh', dur: 2.6, face: 'giggle', fx: 'giggle' }); r.then = () => { if (D.game === 'knock') D.env_play(R('kj_laugh', { move: 'tickle', dur: 2, face: 'joy', fx: 'giggle', then: () => { if (D.game === 'knock') D.env_play(endOrAgain('knock', 'kj_end')); } })); }; return r; };
      expect('any', 9000, who, { any: stage2, timeout: n => n === 1 ? (expect('any', 8000, who, { any: stage2, timeout: stage2 }, { sticky: true }), R('kj_wait', { move: 'lookL', dur: 1.8, face: 'curious' })) : stage2() }, { sticky: true });
      return R('kj_kk', { move: 'point', dur: 1.2, face: 'wink' });
    }
    // ---- peekaboo ----
    function peekStart() {
      const r = R('pb_1', { move: 'peek', dur: 3.6, face: 'wonder' });
      r.then = () => { if (D.game !== 'peek') return; expect('any', 6000, tapDone, { any: pop, timeout: pop }, { sticky: true }); };
      const pop = () => next(R('pb_2', { move: 'hop', dur: 1.6, face: 'surprised', fx: 'stars' }), () => R('pb_3', { move: 'cheer', dur: 1.8, face: 'giggle', fx: 'giggle', then: () => { if (D.game === 'peek') D.env_play(endOrAgain('peek', 'pb_4')); } }));
      return r;
    }
    // ---- goodnight wind-down (ends with Bolt asleep) ----
    function nightStart() {
      const steps = ['gn_1', 'gn_2', 'gn_3', 'gn_4', 'gn_5', 'gn_6', 'gn_7']; let i = 0;
      const MV = { gn_1: 'sway', gn_2: 'breathe', gn_3: 'lookUp', gn_4: 'lookUp', gn_5: 'wave', gn_6: 'sway', gn_7: 'yawn' };
      const step = () => {
        const id = steps[i++];
        if (!id) { D.gs.played = true; const fin = R(okClip('@N:gn_8') ? '@N:gn_8' : 'gn_8', { move: 'yawn', dur: 3, face: 'sleepy', dim: 1, sleep: true }); D.endGame(); return fin; }
        const r = R(id, { move: MV[id], dur: 3.2, face: id === 'gn_7' ? 'sleepy' : id === 'gn_6' ? 'love' : 'happy', dim: Math.min(.85, .15 + i * .1), wait: 1200 });
        r.then = () => { if (D.game === 'night') expect('any', 5200, [{ e: '🌙', done: true }], { any: step, timeout: step }, { sticky: true }); };
        return r;
      };
      return step();
    }
    // ---- pets: "Do you have one at home?" -> the pet's name (browser voice, confirmed) -> remembered ----
    function petAsk(kind) {
      if (!PET_KINDS.has(kind) || !mem || !env.ttsReady || !env.ttsReady()) return false;
      if (mem.pet(kind) || mem.seenN('petask_' + kind) >= 2 || D.session.asked['pet' + kind] || D.exp || D.game) return false;
      D.session.asked['pet' + kind] = 1; mem.markSeen('petask_' + kind);
      expect('yn', 10000, YN, { yes: () => { D.pendingPet = kind; const r = R('pt_name', { move: 'lookL', dur: 1.4, face: 'curious' }); r.askPetName = kind; return r; }, no: () => R('pt_no', { move: 'nod', dur: 1.4, face: 'happy' }), timeout: () => null });
      D.env_play(R('hk_pet', { move: 'lookUp', dur: 1.4, face: 'curious' })); return true;
    }
    D.petNamed = (kind, name) => {
      if (!mem || !mem.addPet(kind, name)) return null; mem.engage('animals', 2);
      return R('pt_great', { move: 'cheer', dur: 1.8, face: 'happy', fx: 'sparkle', petName: name });
    };
    // ---------------- session greeting: time of day + something Bolt remembers ----------------
    // world-awareness: one short remark about today (holiday today/tomorrow/soon, weather, season, day), only if the clip is rendered
    D.worldClip = () => {
      const w = env.world && env.world(); if (!w) return null;
      const c = [], add = (id, wt) => { if (okClip(id)) c.push([id, wt]); };
      if (w.next && w.next.days <= 14) add('wl_h_' + w.next.id + (w.next.days === 0 ? '_0' : w.next.days === 1 ? '_1' : '_n'), w.next.days <= 1 ? 8 : 3);
      const wx = w.weather; if (wx) { add('wl_wx_' + (wx.cold ? 'cold' : wx.hot ? 'hot' : ({ sun: 'clear', cloud: 'cloud', rain: 'rain', snow: 'snow', storm: 'storm', fog: 'fog' }[wx.kind] || 'x')), 4); }
      add('wl_sea_' + w.season, 1); add('wl_day_' + ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'][w.dow], 2);
      return c.length ? wpick(c, o => o[1])[0] : null;
    };
    D.greet = () => {
      const hr = env.hour ? env.hour() : 12, md = mem ? mem.data : null;
      const gap = D.sessionInfo ? D.sessionInfo.gap : 0, first = D.sessionInfo ? D.sessionInfo.first : true;
      const tod = hr >= 5 && hr < 12 ? 'tm_morning' : hr >= 12 && hr < 17 ? 'tm_afternoon' : hr >= 17 && hr < 19.5 ? 'tm_evening' : hr >= 19.5 || hr < 5 ? 'tm_bedtime' : 'tm_morning';
      D.session.greeted = true; D.todKey = tod;
      if (first || !md || !md.sessions) { return R(choose('start'), { move: 'spinHappy', dur: 1.2, face: 'joy', fx: 'sparkle' }); }
      const lead = choose(tod) || choose('start');
      const r = R(lead, { move: 'wave', dur: 1.8, face: tod === 'tm_bedtime' ? 'sleepy' : 'joy', fx: 'sparkle' });
      // then something Bolt remembers (never twice in one visit)
      const opts = [];
      if (md.last.game && GAME_AGAIN[md.last.game] && okClip(GAME_AGAIN[md.last.game])) opts.push(['game', 3]);
      if (md.pets[0] && env.ttsReady && env.ttsReady()) opts.push(['pet', 3]);
      if (gap > 1000 * 3600 * 20) opts.push(['welcome', 2]);
      if (tod === 'tm_bedtime') opts.push(['night', 4]);
      const wclip = D.worldClip(); if (wclip) opts.push(['world', 4]);
      const what = opts.length ? wpick(opts, o => o[1])[0] : null;
      if (what) r.then = () => {
        if (D.exp || D.game) return;
        if (what === 'game') { const g = md.last.game; const startIt = () => { const sg = ({ gobble: () => startAppGame('gobble'), rocketride: () => startAppGame('rocket'), hero: () => startAppGame('hero') }[g] || (() => startGame(g)))(); return sg; };
          expect('yn', 10000, YN, { yes: startIt, no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); D.env_play(R(GAME_AGAIN[g], { move: 'hop', dur: 1.3, face: 'star' })); }
        else if (what === 'pet') { const p = md.pets[0]; expect('any', 10000, [{ e: '😀', done: true }], { any: () => R(choose('delight') && 'pt_aww', { move: 'nod', dur: 2, face: 'happy', fx: 'sparkle' }), timeout: () => null }); D.env_play(R(['pt_how_a', { say: p.name, name: true }, 'pt_how_b'], { move: 'lookL', dur: 2.2, face: 'curious' })); }
        else if (what === 'welcome') D.env_play(R(choose('welcome'), { move: 'cheer', dur: 1.8, face: 'happy', fx: 'sparkle' }));
        else if (what === 'world') D.env_play(R(wclip, { move: 'wave', dur: 1.8, face: 'joy', fx: 'sparkle' }));
        else if (what === 'night') { expect('yn', 10000, YN, { yes: () => startGame('night'), no: () => R(choose('no'), { move: 'nod', face: 'happy' }), timeout: () => null }); D.env_play(R('gi_night', { move: 'yawn', dur: 1.6, face: 'sleepy' })); }
      };
      return r;
    };
    D.startSession = (t) => { D.sessionInfo = mem ? mem.startSession(t) : { gap: 0, first: true }; D.session = { gags: 0, sneezes: 0, greeted: false, asked: {}, jokes: [] }; D.mem2 = { color: null, animal: null, food: null }; D.chain = 0; return D.sessionInfo; };
    // ---------------- quiet: ~9 s of silence ----------------
    D.quiet = () => {
      if (D.exp && D.exp.until == null) return null;
      const opts = [['ask', 3], ['nudge', 2], ['surprise', 3], ['gag', 2]];
      if (D.session.gags >= 3) opts.length = 2;
      const w = wpick(opts, o => o[1])[0];
      if (w === 'ask') return gameInvite();
      if (w === 'surprise') { D.session.gags++; return surprise(); }
      if (w === 'gag') { D.session.gags++; return sneeze(); }
      return R(choose('nudge'), { move: 'smallWave', dur: 1.3, face: 'curious' });
    };
    function surprise() { const id = choose('surprise'); const fx = { rg_star: 'starshower', rg_bubbles: 'bubbles', rg_dance: null }[id]; return R(id, { move: { rg_dance: 'tinyDance', rg_clumsy: 'trip', rg_star: 'hover', rg_bubbles: 'spinHappy', rg_secret: 'lookL' }[id] || 'hop', dur: 2.4, face: id === 'rg_secret' ? 'shy' : 'wonder', fx: fx || 'sparkle' }); }
    function sneeze() { D.session.sneezes++; return R(D.session.sneezes > 1 ? 'rg_sneeze_2' : 'rg_sneeze_1', { move: 'sneeze', dur: 3.6, face: 'sneeze', fx: 'bubbles' }); }
    D.sneeze = sneeze;
    // ---------------- touch reactions (talk.js decides which gesture) ----------------
    D.touch = kind => {
      switch (kind) {
        case 'tickle': return replyTo('tickle');
        case 'antenna': return R(choose('antenna'), { move: 'boing', dur: 1.2, face: 'surprised', fx: 'boing' });
        case 'swipe': return R(choose('swipe'), { move: 'spinHappy', dur: 1.4, face: 'dizzy', fx: 'sparkle' });
        case 'drag': return R(choose('drag'), { move: 'wobble', dur: 1.6, face: 'giggle', fx: 'giggle' });
        case 'wake': return R(choose('wake'), { move: 'stretch', dur: 1.6, face: 'surprised', fx: 'sparkle' });
      }
      return null;
    };
    D.hookFor = hookFor; D.gameInvite = gameInvite; D.choose = choose; D.peekNext = peekNext; D.POOLS = POOLS; D.okClip = okClip; D.COLOR_PAL = COLOR_PAL; D.fallback = fallback; D.startAppGame = startAppGame;
    D.env_play = D.env_play || (() => {}); D.env_do = D.env_do || (() => {});
    return D;
  }
  const ANIM_EMOJI = { cow: '🐮', dog: '🐶', cat: '🐱', pig: '🐷', duck: '🦆', frog: '🐸', lion: '🦁', horse: '🐴' };
  const exp = { Dialog, COLOR_PAL, ANIM_MOVE, THING_MOVE, SOUND_ANIMALS, GAME_IDS, SIMON, ANIM_EMOJI, BOLT_ONLY };
  if (typeof module !== 'undefined' && module.exports) module.exports = exp; else Object.assign(root, { DIALOG: exp, Dialog });
})(typeof window !== 'undefined' ? window : globalThis);
