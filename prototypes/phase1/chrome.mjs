// 画面なしの Chrome を 1 つ起動し、CDP で動かす小さな道具。npm の部品は使わない（macOS の Chrome の場所を決め打ち）
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export async function launch({ text = 16 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rl-chrome-'));
  // 利用者が、ブラウザーの設定で文字を大きくしたのと同じ。CSS で変えると、並びの切り替え（rem）に効かない
  if (text !== 16) { mkdirSync(join(dir, 'Default')); writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({ webkit: { webprefs: { default_font_size: text, default_fixed_font_size: text } } })); }
  const child = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((ok, no) => { let s = ''; child.stderr.on('data', (d) => { s += d; const m = s.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); }); setTimeout(() => no(new Error(s)), 15000); });
  const port = new URL(ws).port;
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
  const sock = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok) => (sock.onopen = ok));
  let id = 0; const wait = new Map(); const listeners = [];
  sock.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const [ok, no] = wait.get(m.id); wait.delete(m.id); m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result); } else listeners.forEach((f) => f(m)); };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); sock.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  const errors = []; listeners.push((m) => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? 'error'); });
  return {
    send, errors,
    size: (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    async open(url) { const done = new Promise((ok) => { const f = (m) => { if (m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(f), 1); ok(); } }; listeners.push(f); }); await send('Page.navigate', { url }); await done; },
    async run(expression) { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
    async shot(file) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(data, 'base64')); },
    async close() { const gone = new Promise((ok) => child.once('exit', ok)); sock.close(); child.kill(); await gone; child.stderr.destroy(); /* 残った補助プロセスが握っていると、Node が終われない */ rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  };
}
