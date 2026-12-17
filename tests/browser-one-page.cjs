/* Shared headless Chrome checks for the single-page profile. Node 22 + Chrome only. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const ROOT = path.resolve(__dirname, '..');
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp'
};
const server = http.createServer((req, res) => {
  let uri;
  try { uri = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch (_) { res.writeHead(400); res.end(); return; }
  const file = path.resolve(ROOT, '.' + uri + (uri.endsWith('/') ? 'index.html' : ''));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  });
});
function chrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const result = spawnSync('which', [name], { encoding: 'utf8' });
    if (result.status === 0) return result.stdout.trim();
  }
  throw new Error('Chrome/Chromium is required');
}
async function until(check, label) {
  for (let i = 0; i < 120; i++) { try { if (await check()) return; } catch (_) {} await delay(100); }
  throw new Error('Timeout waiting for ' + label);
}
function client(socket) {
  let id = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    message.error ? task.reject(new Error(JSON.stringify(message.error))) : task.resolve(message.result);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id;
    pending.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next, method, params }));
    setTimeout(() => { if (pending.has(next)) { pending.delete(next); reject(new Error('CDP timeout ' + method)); } }, 15000).unref();
  });
}

async function run(mode) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'arad-' + mode + '-'));
  const browser = spawn(chrome(), [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
    '--no-first-run', '--disable-background-networking', '--no-proxy-server',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
  ], { stdio: 'ignore' });
  let socket;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    await until(() => fs.existsSync(portFile), 'Chrome debugging endpoint');
    const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    const tab = tabs.find(item => item.type === 'page');
    assert.ok(tab, 'Chrome page target exists');
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    const send = client(socket);
    await send('Page.enable');
    await send('Runtime.enable');
    async function js(expression) {
      new Function('return (' + expression + ')');
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    }
    async function visit(width, height = 900, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', {
        width, height, screenWidth: width, screenHeight: height,
        deviceScaleFactor: mobile ? 2 : 1, mobile
      });
      await send('Page.navigate', { url: base + '/' });
      await until(() => js(`document.readyState === 'complete' && location.pathname === '/'`), 'homepage ' + width);
      await delay(150);
      const state = await js(`(() => {
        const d = document.documentElement;
        const image = document.querySelector('.hero-portrait');
        const nav = document.querySelector('nav.site-nav');
        return {
          width: innerWidth, scroll: d.scrollWidth, title: document.title,
          h1: document.querySelectorAll('h1').length,
          sections: ['about', 'interests', 'skills', 'contact'].map(id => {
            const section = document.getElementById(id);
            return !!section && !!section.querySelector('h2');
          }),
          nav: !!nav, portrait: !!image && image.complete && image.naturalWidth > 0,
          links: [...document.querySelectorAll('nav.site-nav a')].map(a => a.getAttribute('href')),
          rail: !!document.querySelector('.interaction-rail')
        };
      })()`);
      assert.equal(state.width, width);
      assert.ok(state.title.includes('Neuroscience') && state.title.includes('Psychology'));
      assert.equal(state.h1, 1);
      assert.ok(state.sections.every(Boolean));
      assert.ok(state.nav && state.portrait);
      assert.equal(state.rail, false, 'portfolio toolbar must not appear');
      assert.ok(state.scroll <= width + 4, 'horizontal overflow: ' + JSON.stringify(state));
      for (const id of ['about', 'interests', 'skills', 'contact']) assert.ok(state.links.includes('#' + id));
      assert.ok(state.links.includes('/'));
      assert.ok(await js(`Array.from(document.querySelectorAll('a')).every(a => {
        const href = a.getAttribute('href') || '';
        return !['/projects/', '/skills/', '/research/', '/search/'].some(route => href.startsWith(route));
      })`), 'no secondary route links');
      return state;
    }

    if (mode === 'desktop') {
      for (const [width, height] of [[1440, 900], [1024, 800], [1280, 800], [1920, 1080]]) {
        await visit(width, height, false);
        if (width === 1440) {
          const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
          fs.mkdirSync(path.join(ROOT, 'test-artifacts'), { recursive: true });
          fs.writeFileSync(path.join(ROOT, 'test-artifacts', 'one-page-desktop.png'), Buffer.from(shot.data, 'base64'));
        }
        console.log('[desktop] PASS', width + 'x' + height);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await js(`document.querySelectorAll('nav.site-nav a')[2].click()`);
      await until(() => js(`location.hash === '#interests'`), 'interest anchor');
      await js(`document.querySelector('footer').scrollIntoView({ block: 'end', behavior: 'instant' })`);
      await delay(80);
      assert.ok(await js(`(() => { const rect = document.querySelector('footer').getBoundingClientRect(); return rect.top >= -2 && rect.bottom <= innerHeight + 2; })()`), 'footer reachable');
    } else if (mode === 'mobile') {
      for (const width of [320, 375, 430, 768]) {
        await visit(width, width >= 768 ? 1024 : 812, true);
        if (width < 768) {
          const menu = await js(`(() => {
            const nav = document.querySelector('.site-nav');
            const button = nav?.querySelector('.nav-toggle');
            const links = nav?.querySelector('.site-nav-links');
            const rect = button?.getBoundingClientRect();
            return { button: !!button, visible: !!button && getComputedStyle(button).display !== 'none',
              width: rect?.width, height: rect?.height, inert: links?.inert };
          })()`);
          assert.ok(menu.button && menu.visible && menu.width >= 44 && menu.height >= 44, 'mobile menu touch target: ' + JSON.stringify(menu));
          assert.equal(menu.inert, true, 'closed menu must be inert');
        }
        console.log('[mobile] PASS', width + 'px');
      }
      await visit(375, 812, true);
      assert.ok(await js(`(() => {
        const nav = document.querySelector('.site-nav');
        const button = nav.querySelector('.nav-toggle');
        const links = nav.querySelector('.site-nav-links');
        button.click();
        const opened = button.getAttribute('aria-expanded') === 'true' && !links.inert;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const closed = button.getAttribute('aria-expanded') === 'false' && links.inert;
        return opened && closed;
      })()`), 'mobile nav opens and closes on Escape');
      assert.ok(await js(`(() => {
        const nav = document.querySelector('.site-nav');
        const button = nav.querySelector('.nav-toggle');
        const links = nav.querySelector('.site-nav-links');
        button.click();
        links.querySelectorAll('a')[1].click();
        return location.hash === '#interests' && button.getAttribute('aria-expanded') === 'false' && links.inert;
      })()`), 'mobile anchor closes menu');
      await visit(375, 812, true);
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.mkdirSync(path.join(ROOT, 'test-artifacts'), { recursive: true });
      fs.writeFileSync(path.join(ROOT, 'test-artifacts', 'one-page-mobile.png'), Buffer.from(shot.data, 'base64'));
    } else if (mode === 'scroll') {
      const mobile = process.env.STORY_MOBILE === '1';
      const width = Number(process.env.STORY_WIDTH || (mobile ? 375 : 1440));
      await visit(width, 900, mobile);
      const ids = ['about', 'interests', 'skills', 'contact'];
      const initial = await js(`(() => ({
        height: document.documentElement.scrollHeight,
        scroll: document.documentElement.scrollWidth,
        sections: ${JSON.stringify(ids)}.map(id => {
          const section = document.getElementById(id);
          const rect = section.getBoundingClientRect();
          return { id, top: rect.top, height: rect.height, heading: !!section.querySelector('h2') };
        })
      }))()`);
      assert.ok(initial.height > 900, 'page should scroll vertically');
      assert.ok(initial.scroll <= width + 3, 'horizontal overflow');
      assert.ok(initial.sections.every(section => section.height > 0 && section.heading), 'all sections need headings');
      for (const id of ids) {
        await js(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'start', behavior: 'instant' })`);
        await delay(100);
        assert.ok(await js(`(() => {
          const rect = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
          return rect.bottom > 0 && rect.top < innerHeight;
        })()`), 'section ' + id + ' must be reachable');
      }
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.mkdirSync(path.join(ROOT, 'test-artifacts'), { recursive: true });
      fs.writeFileSync(path.join(ROOT, 'test-artifacts', 'one-page-scroll-' + width + '.png'), Buffer.from(shot.data, 'base64'));
      console.log('[one-page-scroll] PASS', width + 'px');
    }

    for (const route of ['/projects/', '/skills/', '/research/', '/search/']) {
      assert.equal((await fetch(base + route)).status, 404, route + ' should be retired');
    }
    console.log('[one-page] ' + mode + ' checks passed.');
  } finally {
    socket?.close();
    browser.kill('SIGTERM');
    await delay(250);
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch (_) {}
  }
}
module.exports = { run };
