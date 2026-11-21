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

  // compact builder for Bolt's ORIGINAL songs: 'C4:1:Syl ...'  (new melodies and words, not borrowed from any known song)
  const N = str => str.trim().split(/\s+/).map(t => { const a = t.split(':'); return [a[0], +a[1], a[2] || '']; });
  const ph = (text, pic, str) => ({ text, pic, notes: N(str) });
  Object.assign(SONGS, {
    teeth: { id: 'teeth', title: 'Brush Brush Sparkle', season: 'daily', bpm: 100, beats: 4, kind: 'helper', phrases: [
      ph('Brush the top teeth, round and round', 'tooth', 'A4:1:Brush G4:1:the A4:1:top C5:1:teeth E5:1:round D5:1:and C5:2:round'),
      ph('Brush the bottom, down and up', 'tooth', 'E4:1:Brush G4:1:the A4:1:bot C5:1:tom D5:1:down C5:1:and A4:2:up'),
      ph('Front teeth, back teeth, sparkle bright', 'sparkle', 'G4:1:Front A4:1:teeth C5:1:back D5:1:teeth E5:1:spar D5:1:kle C5:2:bright'),
      ph('Tongue goes brush, brush, brush', 'tooth', 'A4:1:Tongue C5:1:goes D5:1:brush C5:1:brush A4:1:brush G4:3:-'),
      ph('Spit it out! Clean and shiny', 'sparkle', 'E5:1:Spit D5:1:it C5:2:out A4:1:Clean C5:1:and D5:1:shi E5:1:ny'),
    ] },
    cleanup: { id: 'cleanup', title: 'Toys Go Home', season: 'daily', bpm: 116, beats: 4, kind: 'helper', phrases: [
      ph('Pick up a toy, put it away', 'toy', 'D4:1:Pick F4:1:up G4:1:a A4:1:toy A4:1:put G4:1:it F4:2:a'),
      ph('Pick up a block, hooray hooray', 'toy', 'D4:1:Pick F4:1:up G4:1:a A4:1:block C5:1:hoo A4:1:ray G4:2:hoo'),
      ph('One more! One more! Bolt says wow', 'star', 'A4:1:One C5:1:more A4:1:one C5:1:more D5:1:Bolt C5:1:says A4:2:wow'),
      ph('Every toy is home, we did it!', 'star', 'G4:1:Ev A4:1:ry C5:1:toy D5:1:is E5:1:home D5:1:we C5:1:did A4:1:it'),
    ] },
    nice: { id: 'nice', title: 'Kind Hands', season: 'daily', bpm: 96, beats: 4, kind: 'helper', phrases: [
      ph('Kind hands, kind hands, gentle and slow', 'heart', 'E4:1:Kind G4:1:hands A4:1:kind C5:1:hands D5:1:gen C5:1:tle A4:1:and G4:1:slow'),
      ph('I share my toys, then you can go', 'heart', 'E4:1:I G4:1:share A4:1:my C5:1:toys D5:1:then C5:1:you A4:1:can G4:1:go'),
      ph('Take a turn, one two three', 'heart', 'G4:1:Take A4:1:a C5:1:turn D5:1:one E5:1:two D5:1:three C5:2:-'),
      ph('I say sorry, I say please', 'heart', 'E5:1:I D5:1:say C5:1:sor A4:1:ry G4:1:I A4:1:say C5:1:please G4:1:-'),
      ph('Friends are kind, friends are we', 'star', 'G4:1:Friends A4:1:are C5:1:kind D5:1:friends E5:1:are D5:1:we C5:2:-'),
    ] },
    breathe: { id: 'breathe', title: 'Breathe Like a Flower', season: 'daily', bpm: 60, beats: 4, kind: 'helper', phrases: [
      ph('Smell the flower, breathe in slow', 'flower', 'C4:1:Smell E4:1:the G4:2:flow D4:1:breathe F4:1:in A4:2:slow'.replace('G4:2:flow D4:1:breathe F4:1:in A4:2:slow','G4:2:flow-er')) ,
      ph('Blow the candle, out we go', 'candle', 'G4:1:Blow E4:1:the C4:2:can G4:1:dle E4:1:out C4:2:go'),
      ph('In through the nose, nice and deep', 'flower', 'C4:1:In E4:1:through G4:1:the C5:1:nose E4:1:nice G4:1:and C5:2:deep'),
      ph('Out through the mouth, soft as sleep', 'candle', 'C5:1:Out G4:1:through E4:1:the C4:1:mouth G4:1:soft E4:1:as C4:2:sleep'),
      ph('Calm and cozy, you and me', 'heart', 'E4:1:Calm G4:1:and C5:2:co G4:1:zy E4:1:you D4:1:and C4:1:me'),
    ] },
    snowbot: { id: 'snowbot', title: 'My Snow Robot Friend', season: 'winter', bpm: 104, beats: 4, kind: 'original', phrases: [
      ph('Snow robot, snow robot, beep beep boop', 'snow', 'E4:1:Snow G4:1:ro A4:1:bot C5:1:snow D5:1:ro C5:1:bot A4:1:beep G4:1:boop'),
      ph('Rolling round the winter, loop de loop', 'snow', 'E4:1:Roll G4:1:ing A4:1:round C5:1:the D5:1:win C5:1:ter A4:1:loop G4:1:-'),
      ph('Button eyes and a bolt for a nose', 'star', 'D5:1:But C5:1:ton A4:1:eyes G4:1:and A4:1:a C5:1:bolt D5:1:for E5:1:a'),
      ph('Warm little heart, wherever he goes', 'heart', 'D5:1:Warm C5:1:lit A4:1:tle G4:1:heart E4:1:wher G4:1:ev A4:1:er C5:1:he'),
      ph('Snow robot friend, beep beep boop!', 'snow', 'C5:1:Snow D5:1:ro E5:1:bot D5:1:friend C5:1:beep A4:1:beep G4:2:boop'),
    ] },
    santa: { id: 'santa', title: 'Santa Is Zooming Our Way', season: 'christmas', bpm: 120, beats: 4, kind: 'original', phrases: [
      ph('Jingle in the sky, what do I hear', 'sleigh', 'G4:1:Jin A4:1:gle C5:1:in E5:1:the D5:1:sky C5:1:what A4:1:do G4:1:I'),
      ph('Santa is zooming, he is near', 'sleigh', 'A4:1:San C5:1:ta E5:1:is D5:1:zoom C5:1:ing A4:1:he G4:1:is E4:1:near'),
      ph('Reindeer stomp and the stars go bright', 'star', 'E4:1:Rein G4:1:deer A4:1:stomp C5:1:and D5:1:the E5:1:stars D5:1:go C5:1:bright'),
      ph('Santa is coming by tonight', 'tree', 'A4:1:San C5:1:ta E5:1:is D5:1:com C5:1:ing A4:1:by G4:1:to E4:1:night'),
    ] },
  });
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
