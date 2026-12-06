// Headless Chrome for screenshots and scripted runs. The game's files are served from disk by request interception, and
// WebGL runs on SwiftShader so the checks work on any machine.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire('C:/WulinBricks/package.json');
const puppeteer = require('puppeteer-core');
export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.json': 'application/json' };
export async function launch({ w = 1280, h = 720, touch = false, dpr = 1, query = 'q=med', url = null } = {}) {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => { if (!/fonts\.(googleapis|gstatic)/.test(r.url())) errors.push('requestfailed: ' + r.url()); });
  if (!url) {
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.hostname === 'game.local') {
        let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
        const f = path.join(ROOT, p);
        if (fs.existsSync(f)) req.respond({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
        else req.respond({ status: 404, body: 'nf' });
      } else req.continue();
    });
  }
  await page.goto(url || 'http://game.local/' + (query ? '?' + query : ''), { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.__dd && window.__dd.ready(), { timeout: 60000 }); } catch (e) { console.log('not ready; errors:', errors); await browser.close(); process.exit(1); }
  await page.evaluate(() => { window.__ddFreeze = true; });
  const shotDir = path.join(ROOT, 'shots'); fs.mkdirSync(shotDir, { recursive: true });
  return {
    browser, page, errors,
    ev: (fn, ...a) => page.evaluate(fn, ...a),
    async shot(name) { await page.evaluate(() => window.__dd.render()); const f = path.join(shotDir, name + '.png'); await page.screenshot({ path: f }); return f; },
  };
}
