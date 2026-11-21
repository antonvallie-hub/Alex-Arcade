#!/usr/bin/env node
// One command to bring the shared Bolt Buddy code to the other edition:
//   node tools/sync-edition.js /path/to/other/bolt-buddy [--dry] [--test]
// Copies everything shared (index.html, aaa-music.js, js/*, img/, music/, vosk/, tests/, tools/, content/, and every voice clip that is in
// js/clips.js) from THIS folder to the target and deletes shared files the source no longer has. It NEVER touches the per-edition files:
//   js/edition.js, manifest.webmanifest, sw.js (regenerated here by tools/make-sw.js), icons/thumbnails (*.png), and the target's own
//   edition-only voice clips (those listed in ITS js/edition.js "clips"). Refuses to run unless the target repo is on a bolt-* work
//   branch (never main / master / verse-generic) and the target edition id differs from the source.  --dry shows what would change,
//   --test runs the target's node tests afterwards.   Run from either edition: the source is always the folder this script lives in.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const src = path.resolve(__dirname, '..'), args = process.argv.slice(2), dry = args.includes('--dry'), runTests = args.includes('--test');
const tgtArg = args.find(a => !a.startsWith('--')); if (!tgtArg) { console.error('usage: node tools/sync-edition.js /path/to/other/bolt-buddy [--dry] [--test]'); process.exit(2); }
const dst = path.resolve(tgtArg);
const load = (root, f) => { delete require.cache[require.resolve(path.join(root, f))]; return require(path.join(root, f)); };
if (!fs.existsSync(path.join(dst, 'js/edition.js'))) { console.error('target has no js/edition.js - is it a Bolt Buddy folder?'); process.exit(2); }
const EDs = load(src, 'js/edition.js'), EDt = load(dst, 'js/edition.js');
if (EDs.id === EDt.id) { console.error('source and target are the same edition (' + EDs.id + ')'); process.exit(2); }
let branch = ''; try { branch = cp.execSync('git rev-parse --abbrev-ref HEAD', { cwd: dst }).toString().trim(); } catch (e) {}
if (!branch || /^(main|master|verse-generic)$/.test(branch)) { console.error('refusing: target repo branch is "' + branch + '" (must be a work branch such as bolt-ultimate)'); process.exit(2); }
const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const walk = (root, d) => { const a = path.join(root, d); if (!fs.existsSync(a)) return []; return fs.readdirSync(a, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(root, path.posix.join(d, e.name)) : [path.posix.join(d, e.name)]); };
const CLIPS_SRC = new Function(fs.readFileSync(path.join(src, 'js/clips.js'), 'utf8').replace(/^'use strict';/, '') + '; return CLIPS_BASE;')();
const keepVoice = new Set([...Object.keys(CLIPS_SRC), ...Object.keys(EDt.clips || {})]);
const isNever = f => f === 'js/edition.js' || f === 'manifest.webmanifest' || f === 'sw.js' || /\.png$/.test(f) && !f.includes('/');
const want = new Set(['index.html', 'aaa-music.js']);
for (const d of ['js', 'img', 'music', 'vosk', 'tests', 'tools', 'content']) for (const f of walk(src, d)) want.add(f);
for (const id of Object.keys(CLIPS_SRC)) { const f = 'voice/' + id + '.mp3'; if (fs.existsSync(path.join(src, f))) want.add(f); else console.warn('WARNING: clip in table has no mp3 in source:', id); }
let copied = 0, same = 0, deleted = 0; const log = [];
for (const f of [...want].sort()) {
  if (isNever(f)) continue; const a = path.join(src, f), b = path.join(dst, f);
  if (fs.existsSync(b) && fs.statSync(a).size === fs.statSync(b).size && sha(a) === sha(b)) { same++; continue; }
  copied++; log.push('copy ' + f); if (!dry) { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); }
}
for (const d of ['js', 'img', 'music', 'vosk', 'tests', 'tools', 'content', 'voice']) for (const f of walk(dst, d)) {
  if (isNever(f) || want.has(f)) continue;
  if (d === 'voice' && keepVoice.has(path.basename(f, '.mp3'))) continue;     // the target's own edition clips
  deleted++; log.push('delete ' + f); if (!dry) fs.unlinkSync(path.join(dst, f));
}
console.log((dry ? '[dry run] ' : '') + 'sync ' + EDs.id + ' -> ' + EDt.id + ' (' + branch + '): ' + copied + ' copied, ' + same + ' identical, ' + deleted + ' removed');
if (dry || args.includes('--verbose')) console.log(log.join('\n'));
if (!dry) {
  cp.execSync('node tools/make-sw.js', { cwd: dst, stdio: 'inherit' });
  // sanity: every clip the target can say has an mp3 and vice versa
  const CT = Object.assign({}, new Function(fs.readFileSync(path.join(dst, 'js/clips.js'), 'utf8').replace(/^'use strict';/, '') + '; return CLIPS_BASE;')(), EDt.clips || {});
  const have = new Set(walk(dst, 'voice').map(f => path.basename(f, '.mp3'))), miss = Object.keys(CT).filter(k => !have.has(k)), extra = [...have].filter(k => !CT[k]);
  if (miss.length || extra.length) { console.error('CLIP MISMATCH in target. missing mp3: ' + miss.join(',') + ' | mp3 without clip row: ' + extra.join(',')); process.exitCode = 1; }
  if (runTests) for (const t of fs.readdirSync(path.join(dst, 'tests')).filter(f => /^test_.*\.js$/.test(f))) { const r = cp.spawnSync('node', ['tests/' + t], { cwd: dst, encoding: 'utf8' }); const last = (r.stdout || '').trim().split('\n').pop(); console.log((r.status ? 'FAIL ' : 'ok   ') + t + ' - ' + last); if (r.status) process.exitCode = 1; }
}
