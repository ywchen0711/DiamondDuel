// Versions every module, the stylesheet and every asset by content hash, so a deploy can never mix fresh and cached files:
// GitHub Pages lets browsers cache for 10 minutes and ES module imports (./render.js) carry no ?v= of their own. Writes,
// between the <!-- stamp:begin --> and <!-- stamp:end --> markers of index.html: an import map sending each js/*.js and
// lib/**/*.js to its ?v=<hash> URL, the asset hash table (window.__ASSET_V, read by js/assets.js), style.css and the entry
// script with their hashes, and a guard that shows a reload message instead of a blank page if the code fails to load.
//   node tools/stamp.mjs          (--check: exit 1 if the stamp is stale)
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const hash = (f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 10);
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(dir + '/' + d.name) : [dir + '/' + d.name])).sort();
const GUARD = `<script>
// shown only if the code fails to load (window.__booted is set by the entry module once it runs)
(function () {
  function fail(why) {
    if (window.__booted || document.getElementById('bootfail')) return;
    var d = document.createElement('div'); d.id = 'bootfail';
    d.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#0f1a2b;color:#f2f5f8;font:16px sans-serif;text-align:center;padding:16px';
    d.innerHTML = '<div>載入失敗，可能是瀏覽器還留著舊版的檔案。<br>Loading failed (an old cached copy?).</div><button style="font:inherit;padding:8px 18px;border-radius:6px;border:1px solid #f2c230;background:#1b2a40;color:#f2f5f8">重新載入 Reload</button><div style="font-size:12px;opacity:.6"></div>';
    d.querySelector('div:last-child').textContent = String(why || '').slice(0, 160);
    d.querySelector('button').onclick = function () { location.reload(); };
    (document.body || document.documentElement).appendChild(d);
  }
  window.__bootFail = fail;
  addEventListener('error', function (e) { if (!window.__booted) fail(e.message || (e.target && e.target.src) || 'error'); }, true);
  addEventListener('unhandledrejection', function (e) { if (!window.__booted) fail(e.reason && e.reason.message); });
})();
</script>`;
function block() {
  const mods = [...walk('js'), ...walk('lib')].filter((f) => f.endsWith('.js'));
  const imports = Object.fromEntries(mods.map((f) => ['./' + f, './' + f + '?v=' + hash(f)]));
  const assets = Object.fromEntries(walk('assets').map((f) => [f, hash(f)]));
  return ['<!-- stamp:begin (tools/stamp.mjs writes this block; do not edit by hand) -->',
    '<link rel="stylesheet" href="style.css?v=' + hash('style.css') + '">',
    '<script type="importmap">' + JSON.stringify({ imports }) + '</script>',
    '<script>window.__ASSET_V = ' + JSON.stringify(assets) + ';</script>', GUARD,
    '<script type="module" src="' + imports['./js/main.js'] + '"></script>', '<!-- stamp:end -->'].join('\n');
}
const RE = /<!-- stamp:begin[\s\S]*?<!-- stamp:end -->/;
export function stamped() { const s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'); const m = s.match(RE); return !!m && m[0] === block(); }
if (process.argv[1] && process.argv[1].endsWith('stamp.mjs')) {
  if (process.argv.includes('--check')) { const ok = stamped(); console.log(ok ? 'stamp ok' : 'STALE: index.html (run node tools/stamp.mjs)'); process.exit(ok ? 0 : 1); }
  const f = path.join(ROOT, 'index.html'); let s = fs.readFileSync(f, 'utf8');
  if (!RE.test(s)) throw new Error('index.html: no <!-- stamp:begin --> ... <!-- stamp:end --> markers');
  fs.writeFileSync(f, s.replace(RE, block())); console.log('stamped index.html');
}
