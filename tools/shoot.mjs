// Takes the three dossier screenshots of out/dashboard with headless Chromium over the DevTools protocol.
// Each shot is a 1440 × SHOT_H (default 1080) JPEG whose quality is searched so the file lands between 300 and 350 KB.
//
//   node tools/shoot.mjs <out dir> <screenshots dir>
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = resolve(process.argv[2] ?? 'out');
const dest = resolve(process.argv[3] ?? 'screenshots');
const SHOTS = [
  ['1-board.jpg', '#/'],
  ['2-detail.jpg', '#/p/gauntlet'],
  ['3-filtered.jpg', '#/?seg=early&grow=1&tvl=10000000'],
];
const W = 1440, H = Number(process.env.SHOT_H || 1080), LO = 300 * 1024, HI = 350 * 1024;

const profile = mkdtempSync(join(tmpdir(), 'radar-shot-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME ?? 'chromium', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('chromium did not start');
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') process.stderr.write(`page error: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}\n`);
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const n = ++id;
  pending.set(n, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});

await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const base = pathToFileURL(join(out, 'dashboard', 'index.html')).href;
for (const [name, hash] of SHOTS) {
  await send('Page.navigate', { url: base + hash });
  await sleep(900);
  let lo = 40, hi = 100, best = null;
  while (lo <= hi) {
    const q = Math.floor((lo + hi) / 2);
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: q, clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
    const buf = Buffer.from(data, 'base64');
    if (buf.length > HI) hi = q - 1;
    else { best = { q, buf }; if (buf.length >= LO) break; lo = q + 1; }
  }
  if (!best) throw new Error(`${name}: no quality fits under ${HI} bytes`);
  writeFileSync(join(dest, name), best.buf);
  process.stdout.write(`${name}: q${best.q} ${(best.buf.length / 1024).toFixed(0)} KB${best.buf.length < LO ? ' (under 300 KB at max quality)' : ''}\n`);
}
ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
