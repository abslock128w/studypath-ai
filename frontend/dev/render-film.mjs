// Renders dev/film.html to numbered JPEG frames in a headless Chromium browser.
//   node frontend/dev/render-film.mjs <outdir> <fps> <from> <to> [stills: t1,t2,...]
// Needs the local server with STUDYPATH_DEV_PAGES=1. BROWSER and FILM_URL can be set.
// FILM_TEAM (JSON list of [name, detail]) adds names to the end card.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [, , outdir, fpsArg, fromArg, toArg, stills] = process.argv;
const fps = Number(fpsArg);
const from = Math.round(Number(fromArg) * fps);
const to = Math.round(Number(toArg) * fps);
const url = process.env.FILM_URL || 'http://127.0.0.1:5077/dev/film.html';
const browser = process.env.BROWSER || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
fs.mkdirSync(outdir, { recursive: true });

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'film-'));
const proc = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-background-networking', '--force-color-profile=srgb', `--user-data-dir=${profile}`, '--window-size=1920,1080', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const endpoint = await new Promise((ok, no) => {
    let text = '';
    proc.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    setTimeout(() => no(new Error('the browser did not start')), 20000);
  });
  let page; // the first tab can take a moment to appear when several browsers start at once
  for (let i = 0; i < 100 && !page; i += 1) {
    const pages = await (await fetch(`http://127.0.0.1:${new URL(endpoint).port}/json`)).json();
    page = pages.find((p) => p.type === 'page');
    if (!page) await sleep(100);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') console.error('page error:', m.params.exceptionDetails.exception?.description);
    const w = waiting.get(m.id);
    if (w) { waiting.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); }
  };
  const send = (method, params = {}) => new Promise((ok, no) => { id += 1; waiting.set(id, [ok, no]); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error');
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  // A clock that only moves when told to: the particle field animates in film time.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.FILM_TEAM = ${process.env.FILM_TEAM || 'null'};
    let now = 1000, queue = [], n = 0;
    performance.now = () => now; Date.now = () => 1.7e12 + now;
    window.requestAnimationFrame = (f) => { queue.push([++n, f]); return n; };
    window.cancelAnimationFrame = (i) => { queue = queue.filter((q) => q[0] !== i); };
    window.step = (ms) => { now += ms; const q = queue; queue = []; for (const [, f] of q) f(now); };` });
  await send('Page.navigate', { url });
  for (let i = 0; i < 200 && !(await run('window.filmReady === true').catch(() => false)); i += 1) await sleep(100);

  const shoot = async (file) => {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true });
    fs.writeFileSync(path.join(outdir, file), Buffer.from(shot.data, 'base64'));
  };
  // Two seconds of run-up, so eased values in the particle field match a film played from the start.
  const settle = (t) => run(`for (let i = 60; i > 0; i--) { seek(Math.max(0, ${t} - i / 30)); step(1000 / 30); }`);
  if (stills) {
    let i = 0;
    for (const t of stills.split(',').map(Number)) { await settle(t); await run(`seek(${t}); step(16)`); await shoot(`s-${String(i += 1).padStart(2, '0')}.jpg`); }
  } else {
    await settle(from / fps);
    for (let f = from; f < to; f += 1) { await run(`seek(${f / fps}); step(${1000 / fps})`); await shoot(`f${String(f).padStart(5, '0')}.jpg`); }
  }
  socket.close();
} finally {
  proc.kill();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
