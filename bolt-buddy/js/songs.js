'use strict';
// Sing-along song data + scheduler (pure logic; the WebAudio synth/backing is in the screens that play it).
// PUBLIC DOMAIN melodies only (traditional / pre-1930): Jingle Bells (1857), Happy Birthday (PD since 2016).
// Originals (Bolt's own songs) are added in songs_orig.js later. Notes: 'E4' etc, beats (quarter = 1), '-' = rest. Each phrase = one lyric line
// Bolt can lead as call-and-response ("Jingle bells!" -> "your turn!"); `pic` is the big picture cue shown for the line.
(function (root) {
  const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const hz = n => { if (n === '-') return 0; const m = /^([A-G])([#b]?)(\d)$/.exec(n); if (!m) throw new Error('bad note ' + n); const s = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12; return 440 * Math.pow(2, (s - 69) / 12); };
  // phrase: { text, pic, notes: [[note, beats, syllable?], ...] } in 4/4 (3/4 for birthday)
  const SONGS = {
    jingle: { id: 'jingle', title: 'Jingle Bells', season: 'christmas', bpm: 112, beats: 4, kind: 'pd', phrases: [
      { text: 'Jingle bells, jingle bells', pic: 'bell', notes: [['E4', 1, 'Jin'], ['E4', 1, 'gle'], ['E4', 2, 'bells'], ['E4', 1, 'jin'], ['E4', 1, 'gle'], ['E4', 2, 'bells']] },
      { text: 'Jingle all the way', pic: 'bell', notes: [['E4', 1, 'Jin'], ['G4', 1, 'gle'], ['C4', 1.5, 'all'], ['D4', .5, 'the'], ['E4', 4, 'way']] },
      { text: 'Oh what fun it is to ride', pic: 'sleigh', notes: [['F4', 1, 'Oh'], ['F4', 1, 'what'], ['F4', 1.5, 'fun'], ['F4', .5, 'it'], ['F4', 1, 'is'], ['E4', 1, 'to'], ['E4', 1, 'ride'], ['E4', .5, 'in'], ['E4', .5, 'a']] },
      { text: 'One-horse open sleigh', pic: 'sleigh', notes: [['E4', 1, 'one'], ['D4', 1, 'horse'], ['D4', 1, 'o'], ['E4', 1, 'pen'], ['D4', 2, 'sleigh'], ['G4', 2, 'hey!']] },
    ] },
    deck: { id: 'deck', title: 'Deck the Halls', season: 'christmas', bpm: 108, beats: 4, kind: 'pd', phrases: [
      { text: 'Deck the halls with boughs of holly', pic: 'tree', notes: [['G4', 1.5, 'Deck'], ['F4', .5, 'the'], ['E4', 1, 'halls'], ['D4', 1, 'with'], ['C4', 1, 'boughs'], ['D4', 1, 'of'], ['E4', 1, 'hol'], ['C4', 1, 'ly']] },
      { text: 'Fa la la la la, la la la la', pic: 'star', notes: [['D4', 1, 'Fa'], ['E4', 1, 'la'], ['F4', 1, 'la'], ['D4', 1, 'la'], ['E4', 1.5, 'la'], ['D4', .5, 'la'], ['C4', 1, 'la'], ['B3', 1, 'la']] },
      { text: "'Tis the season to be jolly", pic: 'snow', notes: [['G4', 1.5, 'Tis'], ['F4', .5, 'the'], ['E4', 1, 'sea'], ['D4', 1, 'son'], ['C4', 1, 'to'], ['D4', 1, 'be'], ['E4', 1, 'jol'], ['C4', 1, 'ly']] },
      { text: 'Fa la la la la, la la la la', pic: 'star', notes: [['D4', 1, 'Fa'], ['E4', 1, 'la'], ['F4', 1, 'la'], ['D4', 1, 'la'], ['E4', 1.5, 'la'], ['D4', .5, 'la'], ['C4', 2, 'la']] },
    ] },
    birthday: { id: 'birthday', title: 'Happy Birthday', season: 'birthday', bpm: 96, beats: 3, kind: 'pd', phrases: [
      { text: 'Happy birthday to you', pic: 'cake', notes: [['C4', .75, 'Hap'], ['C4', .25, 'py'], ['D4', 1, 'birth'], ['C4', 1, 'day'], ['F4', 1, 'to'], ['E4', 2, 'you']] },
      { text: 'Happy birthday to you', pic: 'cake', notes: [['C4', .75, 'Hap'], ['C4', .25, 'py'], ['D4', 1, 'birth'], ['C4', 1, 'day'], ['G4', 1, 'to'], ['F4', 2, 'you']] },
      { text: 'Happy birthday dear friend', pic: 'balloon', notes: [['C4', .75, 'Hap'], ['C4', .25, 'py'], ['C5', 1, 'birth'], ['A4', 1, 'day'], ['F4', 1, 'dear'], ['E4', 1, 'friend'], ['D4', 1, '-']] },
      { text: 'Happy birthday to you', pic: 'cake', notes: [['Bb4', .75, 'Hap'], ['Bb4', .25, 'py'], ['A4', 1, 'birth'], ['F4', 1, 'day'], ['G4', 1, 'to'], ['F4', 2, 'you']] },
    ] },
  };
  // phrase length in beats
  const phraseBeats = p => p.notes.reduce((a, n) => a + n[1], 0);
  // schedule a phrase: [{t (s from start), dur (s), hz, syl}] ; learn = slower (x1.6 longer)
  function schedule(song, i, opt) {
    opt = opt || {}; const spb = 60 / song.bpm * (opt.learn ? 1.6 : 1), out = []; let t = opt.t0 || 0;
    for (const [n, b, syl] of song.phrases[i].notes) { out.push({ t, dur: b * spb * .92, hz: hz(n), syl: syl || '' }); t += b * spb; }
    return { events: out, end: t };
  }
  // the whole song, call-and-response: Bolt sings phrase i, then leaves a gap of the same length for the child ("your turn!")
  function plan(song, opt) {
    opt = opt || {}; const steps = []; let t = 0;
    song.phrases.forEach((p, i) => { const s = schedule(song, i, { t0: t, learn: opt.learn }); steps.push({ who: 'bolt', i, from: t, to: s.end, events: s.events, text: p.text, pic: p.pic }); t = s.end;
      if (opt.callResponse) { const len = s.end - steps[steps.length - 1].from; steps.push({ who: 'child', i, from: t, to: t + len, events: [], text: p.text, pic: p.pic }); t += len; } });
    return { steps, total: t };
  }
  const forSeason = id => Object.values(SONGS).filter(s => s.season === id);
  const API = { SONGS, hz, phraseBeats, schedule, plan, forSeason };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SONGS = API;
})(typeof window !== 'undefined' ? window : globalThis);
