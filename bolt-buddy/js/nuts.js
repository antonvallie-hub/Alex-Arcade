'use strict';
// Bolty's catchphrase on screen: "Wow, that's nuts!" + a nuts-and-bolts burst out of the top of his head, timed to the word "nuts".
// The WHEN (cap, gaps, variants) lives in catchcap.js; this file plays it: voice clip (cp_nuts_*), the metal burst, a short clink SFX.
// Drawn in code, glossy like the other effects: small hex nuts and bolts (silver, one gold) pop up with a spin, arc down and fade
// (~1 s). Cached sprites + the shared particle pool: only position/rotation/alpha change per frame. Reduced motion: fewer, smaller, no spin.
const CATCH = CATCHCAP.Catchphrase({ now: () => Date.now() });
window.__catch = { last: 0, count: 0, log: [] };   // last = Date.now() of the latest burst (read via window.__bb.lastCatchphrase)

const HWSPR = {};
function hwSprite(kind, gold) {
  const key = kind + (gold ? 'g' : 's'); if (HWSPR[key]) return HWSPR[key];
  const c = document.createElement('canvas'); c.width = c.height = 80; const g = c.getContext('2d');
  const stops = gold ? ['#fff4b0', '#f2b81f', '#a9740b'] : ['#ffffff', '#b4bdc9', '#5d6878'], line = '#2a2f55';
  const lin = (x0, y0, x1, y1) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, stops[0]); q.addColorStop(.5, stops[1]); q.addColorStop(1, stops[2]); return q; };
  const hex = (x, y, r) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); };
  g.lineJoin = 'round'; g.lineCap = 'round';
  if (kind === 'nut') {
    hex(40, 40, 32); g.fillStyle = lin(10, 8, 70, 72); g.fill(); g.lineWidth = 5; g.strokeStyle = line; g.stroke();   // body
    hex(40, 40, 23); g.fillStyle = lin(66, 70, 14, 12); g.globalAlpha = .55; g.fill(); g.globalAlpha = 1; g.lineWidth = 2; g.strokeStyle = 'rgba(42,47,85,.55)'; g.stroke();   // bevel
    g.beginPath(); g.arc(40, 40, 11, 0, Math.PI * 2); g.fillStyle = '#2b2f58'; g.fill(); g.lineWidth = 3; g.strokeStyle = line; g.stroke();   // hole
    g.beginPath(); g.arc(40, 40, 11, Math.PI * .85, Math.PI * 1.45); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.35)'; g.stroke();
  } else {   // bolt, side view: hex head on a threaded shank
    g.beginPath(); g.rect(30, 30, 20, 44); g.fillStyle = lin(30, 30, 50, 30); g.fill(); g.lineWidth = 5; g.strokeStyle = line; g.stroke();   // shank
    g.lineWidth = 2.5; g.strokeStyle = 'rgba(42,47,85,.7)'; for (let y = 40; y < 72; y += 8) { g.beginPath(); g.moveTo(30, y + 5); g.lineTo(50, y - 1); g.stroke(); }   // thread
    g.beginPath(); g.moveTo(14, 30); g.lineTo(20, 8); g.lineTo(60, 8); g.lineTo(66, 30); g.closePath(); g.fillStyle = lin(14, 8, 66, 30); g.fill(); g.lineWidth = 5; g.strokeStyle = line; g.stroke();   // head
    g.beginPath(); g.moveTo(40, 9); g.lineTo(40, 29); g.lineWidth = 2; g.strokeStyle = 'rgba(42,47,85,.35)'; g.stroke();
  }
  g.beginPath(); g.ellipse(kind === 'nut' ? 27 : 31, kind === 'nut' ? 24 : 16, 9, 4.5, -.6, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.8)'; g.fill();   // gloss highlight
  return HWSPR[key] = c;
}
// drawFx hook (core.js): one hex nut / bolt particle
function drawHW(f) { const s = hwSprite(f.hw, f.gold), z = f.s; cx.save(); cx.translate(f.x, f.y); cx.rotate(f.rot); cx.drawImage(s, -z / 2, -z / 2, z, z); cx.restore(); }

// the burst: x, y = top of the head, k = size factor of the character on that screen
function nutsBurst(x, y, k) {
  k = k || 1; const n = RM ? 4 : LITE ? 5 : 9, big = RM ? .75 : 1;
  for (let i = 0; i < n; i++) {
    const a = rnd(-.85, .85), sp = RM ? rnd(330, 450) : rnd(560, 860);
    fx({ k: 'hw', hw: i % 3 === 2 ? 'bolt' : 'nut', gold: i === 1, x: x + rnd(-22, 22) * k, y: y - 6, vx: Math.sin(a) * sp * (RM ? .5 : .6), vy: -Math.cos(a) * sp, g: RM ? 1000 : 1700,
      life: rnd(.85, 1.15) * (RM ? .9 : 1), s: rnd(32, 46) * big * k, rot: rnd(0, TAU), vr: RM ? 0 : rnd(-10, 10) });
  }
  fx({ k: 'glow', x, y, s: 80 * k, life: .3, c: 'rgba(255,255,255,1)' });
  if (!RM) burst(x, y, 6, { k: 'star', cols: ['#ffffff', '#ffd23f'], g: 260, size: .8, sp0: 160, sp1: 340, up: 160 });
  sfx('clink');
}

// catchMoment(trigger, anchor, o): maybe say the catchphrase now. anchor() -> {x, y, k} = top of Bolty's head on this screen.
// o.onEnd runs when the line is over (only if it played), o.force skips the cap (test hooks only). Returns true if it started.
function catchMoment(trigger, anchor, o) {
  o = o || {};
  const avail = CATCHCAP.IDS.filter(id => CLIPS[id]);
  const hit = CATCH.consider(trigger, avail, o.force); if (!hit) return false;
  let done = false;
  const pop = () => { if (done) return; done = true; const a = anchor() || { x: VW / 2, y: 200, k: 1 }; nutsBurst(a.x, a.y, a.k); const W = window.__catch; W.last = Date.now(); W.count++; W.log.push([trigger, hit.id, W.last]); if (W.log.length > 20) W.log.shift(); };
  if (CLIPS[hit.id]) say(hit.id, { who: 'b', onEnd: o.onEnd, onStart: () => setTimeout(pop, hit.at * 1000) });
  else {   // not rendered yet: show the line + the burst anyway, silently
    bubble = { text: hit.text, who: 'b', t0: now(), until: now() + 2000, tok: lineTok }; setTimeout(pop, hit.at * 1000); if (o.onEnd) setTimeout(o.onEnd, 1400);
  }
  return true;   // (if something interrupts the queued clip before it starts, there is simply no burst - nothing dangles)
}
