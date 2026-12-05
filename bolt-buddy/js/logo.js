'use strict';
// BOLTY wordmark (Anton 2026-11-26 10:06: "his name is bolt, he a robot - be creative and original"). Hand-built in canvas, no font:
// chunky bolted-metal plate letters (chamfered robot corners, hex-bolt rivets, steel bevel, 3-D extrude), the O is a hex NUT with a
// glowing power ring, and the gold Y is a lightning bolt (same family as his ear and chest bolts) whose stem drops below the line.
// Load: plates drop in one by one and lock with a squash + spark, rivets twist tight, then the Y zaps in. Idle: tiny staggered bob,
// a light glint sweeps the metal, and the Y crackles with a small electric arc now and then. Reduced motion: drawn still, no fx.
// Units: cap height 100. Even spacing: every letter has its own advance box and one fixed GAP between boxes.
const LOGO_GAP = 15;
const LOGO_GLYPHS = {
  B: { w: 74, o: [[0, 0], [54, 0], [70, 14], [70, 38], [62, 47], [74, 58], [74, 86], [60, 100], [0, 100]],
       h: [[[25, 20], [44, 20], [47, 24], [47, 36], [44, 40], [25, 40]], [[25, 58], [47, 58], [50, 62], [50, 77], [47, 81], [25, 81]]],
       r: [[11, 10], [11, 90]] },
  O: { w: 82, o: [[0, 50], [21, 0], [61, 0], [82, 50], [61, 100], [21, 100]], c: [41, 50, 19], r: [] },
  L: { w: 62, o: [[0, 0], [26, 0], [26, 74], [62, 74], [62, 100], [0, 100]], r: [[13, 10], [51, 87]] },
  T: { w: 76, o: [[0, 0], [76, 0], [76, 26], [51, 26], [51, 100], [25, 100], [25, 26], [0, 26]], r: [[10, 13], [66, 13]] },
  Y: { w: 84, o: [[0, 0], [27, 0], [42, 25], [57, 0], [84, 0], [56, 52], [70, 52], [30, 118], [40, 70], [22, 70], [30, 50]], r: [], gold: true },
};
const LOGO_PAL = {
  blue: { g: ['#f4fdff', '#b4e2ff', '#4f97f4', '#2d63d8'], ext: '#1f2f8c', line: '#140e4e' },
  gold: { g: ['#fffbd0', '#ffe25a', '#ffb81f', '#f08a00'], ext: '#9a4a00', line: '#3a1a08' },
};
function logoPath(g) {
  const p = new Path2D(), poly = pts => { pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); };
  poly(g.o); (g.h || []).forEach(poly); if (g.c) { p.moveTo(g.c[0] + g.c[2], g.c[1]); p.arc(g.c[0], g.c[1], g.c[2], 0, TAU, true); }
  return p;
}
for (const k in LOGO_GLYPHS) LOGO_GLYPHS[k].path = logoPath(LOGO_GLYPHS[k]);
function logoLayout(word) {
  const L = [...word].filter(c => LOGO_GLYPHS[c]); let x = 0; const out = [];
  L.forEach((c, i) => { out.push({ c, x, g: LOGO_GLYPHS[c], i }); x += LOGO_GLYPHS[c].w + (i < L.length - 1 ? LOGO_GAP : 0); });
  return { items: out, w: x };
}
const easeInQ = t => t * t;
function logoRivet(x, y, r, spin) {
  cx.save(); cx.translate(x, y); cx.rotate(spin);
  cx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * PI / 3; cx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } cx.closePath();
  const g = cx.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#ffffff'); g.addColorStop(.5, '#c3cde6'); g.addColorStop(1, '#6f7ba6');
  cx.fillStyle = g; cx.fill(); cx.lineWidth = 1.6; cx.strokeStyle = '#2a2766'; cx.stroke();
  cx.beginPath(); cx.moveTo(-r * .55, 0); cx.lineTo(r * .55, 0); cx.lineWidth = 1.5; cx.strokeStyle = 'rgba(40,40,100,.75)'; cx.stroke();
  cx.restore();
}
// one jagged electric arc from (x0,y0) to (x1,y1); seed changes ~16x a second so it flickers
function logoArc(x0, y0, x1, y1, seed, a) {
  let s = seed; const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - .5; };
  cx.beginPath(); cx.moveTo(x0, y0); const n = 6;
  for (let i = 1; i < n; i++) { const k = i / n; cx.lineTo(x0 + (x1 - x0) * k + r() * 14, y0 + (y1 - y0) * k + r() * 14); }
  cx.lineTo(x1, y1);
  cx.save(); cx.globalCompositeOperation = 'lighter'; cx.lineJoin = 'round'; cx.lineCap = 'round';
  cx.strokeStyle = 'rgba(120,230,255,' + .55 * a + ')'; cx.lineWidth = 7; cx.stroke();
  cx.strokeStyle = 'rgba(255,255,255,' + a + ')'; cx.lineWidth = 2.4; cx.stroke(); cx.restore();
}
// drawLogo(x, y, size, t): x/y = centre of the cap-height band, size = px per unit, t = seconds since the title appeared
function drawLogo(x, y, s, t) {
  const word = String((typeof EDITION !== 'undefined' && EDITION.title) || 'BOLTY').toUpperCase();
  if ([...word].some(c => !LOGO_GLYPHS[c])) return drawLogoText(x, y, word, t);   // a title the plate letters can't spell (Alex's "Bolt Buddy"): its own text logo
  const LY = logoLayout(word), still = RM, T = now() / 1000, n = LY.items.length;
  if (t == null) t = 99;
  cx.save(); cx.translate(x, y); cx.scale(s, s); cx.rotate(-.025); cx.translate(-LY.w / 2, -50);
  // timing: plates drop 0.1 s apart (0.30 s fall), the gold bolt zaps in last
  const tLand = i => .12 + i * .11 + .3, last = n - 1, gold = it => it.g.gold || (it.i === last && word === 'BOLTY');
  const sweep = ((T % 3.6) / 3.6) * 1.9 - .45;          // glint position (fraction of word width), ~0.8 s visible every 3.6 s
  // pass 1: extrude + outline, pass 2: faces (so neighbours never overlap a face)
  const st = LY.items.map(it => {
    const isG = gold(it), tl = tLand(it.i), u = t - (tl - .3);
    let dy = 0, sx = 1, sy = 1, alpha = 1, flash = 0;
    if (!still) {
      if (isG) {   // zap in: appear big + white, snap to size with overshoot
        const k = clamp((t - (tl - .05)) / .32, 0, 1); alpha = k > 0 ? 1 : 0; const e = k < 1 ? 1 + 1.1 * Math.pow(1 - k, 2) * Math.cos(k * 9) * (k > 0 ? 1 : 0) : 1;
        sx = sy = e; flash = k > 0 ? Math.max(0, 1 - k * 1.6) : 0;
      } else if (u < .3) { const k = clamp(u / .3, 0, 1); dy = -260 * (1 - easeInQ(k)); alpha = k > 0 ? 1 : 0; }
      else { const v = t - tl; if (v < .45) { const w = Math.exp(-v * 9) * Math.cos(v * 26); sy = 1 - .22 * w; sx = 1 + .14 * w; } }
      if (t > tLand(last) + .4) dy += Math.sin(T * 3.1 - it.i * .7) * 2.2;     // idle: little staggered bob
    }
    return { it, isG, dy, sx, sy, alpha, flash, tl };
  });
  for (const pass of [0, 1]) for (const q of st) {
    if (q.alpha <= 0) continue; const { it, isG } = q, P = isG ? LOGO_PAL.gold : LOGO_PAL.blue, g = it.g;
    cx.save(); cx.translate(it.x + g.w / 2, 100 + q.dy); cx.scale(q.sx, q.sy); cx.translate(-g.w / 2, -100);
    if (pass === 0) {
      cx.lineJoin = 'round'; cx.fillStyle = P.ext;
      for (let d = 2; d <= 10; d += 2) { cx.save(); cx.translate(d * .25, d); cx.fill(g.path, 'evenodd'); cx.restore(); }
      cx.save(); cx.translate(2.5, 10); cx.lineWidth = 12; cx.strokeStyle = P.line; cx.stroke(g.path); cx.restore();
      cx.lineWidth = 12; cx.strokeStyle = P.line; cx.stroke(g.path);
      (g.h || []).forEach(h => { cx.beginPath(); h.forEach(([hx, hy], j) => j ? cx.lineTo(hx, hy) : cx.moveTo(hx, hy)); cx.closePath(); cx.fillStyle = P.line; cx.fill(); });   // B counters: solid inner wall, no see-through slivers
      if (isG && !still) { glow(g.w / 2, 55, 95, 'rgba(255,214,80,1)', .28 + .12 * Math.sin(T * 4)); }
    } else {
      const gr = cx.createLinearGradient(0, -4, 0, isG ? 118 : 100); gr.addColorStop(0, P.g[0]); gr.addColorStop(.42, P.g[1]); gr.addColorStop(.58, P.g[2]); gr.addColorStop(1, P.g[3]);
      cx.fillStyle = gr; cx.fill(g.path, 'evenodd');
      cx.save(); cx.clip(g.path, 'evenodd');
      cx.translate(2.5, 3.5); cx.lineWidth = 5; cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.stroke(g.path);          // bevel highlight (top/left)
      cx.translate(-5, -7); cx.lineWidth = 5; cx.strokeStyle = isG ? 'rgba(150,60,0,.35)' : 'rgba(10,30,120,.35)'; cx.stroke(g.path);   // bevel shade (bottom/right)
      cx.restore();
      if (g.c) {   // hex-nut O: glowing power ring in the hole
        const pr = .75 + (still ? 0 : .25 * Math.sin(T * 3));
        cx.save(); cx.globalCompositeOperation = 'lighter'; cx.lineWidth = 4; cx.strokeStyle = 'rgba(120,255,250,' + (.7 * pr) + ')';
        cx.beginPath(); cx.arc(g.c[0], g.c[1], g.c[2] - 4, 0, TAU); cx.stroke(); cx.restore();
        cx.lineWidth = 3; cx.strokeStyle = 'rgba(20,14,78,.9)'; cx.beginPath(); cx.arc(g.c[0], g.c[1], g.c[2], 0, TAU); cx.stroke();
      }
      const tw = still ? 0 : clamp((t - q.tl) / .35, 0, 1);                     // rivets twist tight after the plate lands
      g.r.forEach(([rx, ry]) => logoRivet(rx, ry, 5.2, (1 - easeOut(tw)) * PI * 1.5 + .2));
      if (!still) {   // glint sweep across the metal
        const gx = sweep * LY.w - it.x;
        if (gx > -40 && gx < g.w + 40) {
          cx.save(); cx.clip(g.path, 'evenodd'); cx.globalCompositeOperation = 'lighter';
          const sg = cx.createLinearGradient(gx - 22, 0, gx + 22, 0); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(.5, 'rgba(255,255,255,.6)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
          cx.fillStyle = sg; cx.translate(0, 0); cx.transform(1, 0, -.35, 1, 35, 0); cx.fillRect(gx - 22, -10, 44, 140); cx.restore();
        }
      }
      if (q.flash > 0) { cx.save(); cx.globalAlpha = q.flash; cx.fillStyle = '#fff'; cx.fill(g.path, 'evenodd'); cx.restore(); }
    }
    cx.restore();
  }
  if (!still) {
    // landing sparks: little white/gold streaks out of each plate's feet for 0.25 s
    for (const q of st) {
      if (q.isG) continue; const v = t - q.tl; if (v < 0 || v > .28) continue; const a = 1 - v / .28, gx = q.it.x, gw = q.it.g.w;
      cx.save(); cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'round'; cx.lineWidth = 3.2;
      for (let j = 0; j < 4; j++) {
        const sd = j < 2 ? -1 : 1, bx = sd < 0 ? gx : gx + gw, ang = sd * (.35 + (j % 2) * .45), L = 14 + v * 90;
        cx.strokeStyle = j % 2 ? 'rgba(255,220,110,' + a + ')' : 'rgba(255,255,255,' + a + ')';
        cx.beginPath(); cx.moveTo(bx + Math.sin(ang) * v * 60, 104 - Math.cos(ang) * v * 30); cx.lineTo(bx + Math.sin(ang) * (v * 60 + L), 104 - Math.cos(ang) * (v * 30 + L * .5)); cx.stroke();
      }
      cx.restore();
    }
    // electric crackle on the gold bolt: on its zap-in, then a short burst every ~2.6 s
    const Y = st.find(q => q.isG);
    if (Y && Y.alpha > 0) {
      const y0 = Y.it.x, zin = t - (Y.tl - .05), ph = (T % 2.6), on = zin < .55 ? 1 - zin / .55 : ph < .32 ? Math.sin(ph / .32 * PI) : 0;
      if (on > 0) {
        const seed = Math.floor(T * 16) * 7 + 3;
        logoArc(y0 + 70, 52, y0 + 104, 22, seed, on); logoArc(y0 + 30, 118, y0 + 6, 138, seed + 11, on * .9);
        logoArc(y0 + 4, 4, y0 - 20, -16, seed + 23, on * .8);
      }
    }
  }
  cx.restore();
}

// Text logo for a title the robot-plate glyphs don't cover (Alex's edition "Bolt Buddy"): the original two-tone BOLT BUDDY title
// (first word steel blue, the rest gold), springing in on load and bobbing gently.
function drawLogoText(x, y, word, t) {
  const k = easeBack(Math.min(1, (t == null ? 99 : t) / .8)), parts = word.split(/\s+/), a = parts[0], b = parts.slice(1).join(' ');
  cx.save(); cx.translate(x, y - 4); cx.scale(k, k); cx.rotate(-.04);
  const T = now() / 1000, bob = RM ? 0 : 1; cx.font = '900 110px ' + FONT;
  const w1 = cx.measureText(a).width, w2 = b ? cx.measureText(b).width : 0, gap = b ? 34 : 0, tot = w1 + gap + w2;
  txt(a, -tot / 2 + w1 / 2, Math.sin(T * 3) * 4 * bob, 110, '#fff', { grad: ['#e9fbff', '#4da6ff'], lw: 20, stroke: '#1a1260' });
  if (b) txt(b, tot / 2 - w2 / 2, Math.sin(T * 3 + 1) * 4 * bob + 6, 110, '#fff', { grad: ['#fff3a0', '#ffb21f'], lw: 20, stroke: '#1a1260' });
  cx.restore();
}
