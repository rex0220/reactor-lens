// 1 区間の計算の差を、CPU どうしで比べる（設計書 5.3 の 4、付録 D.1）。
// 使い方: node --import ./hooks.mjs check-cpu.mjs 書く ファイル / 別の CPU の node で: … check-cpu.mjs 比べる ファイル
// 環境変数 ULP=4 を付けて「比べる」と、exp・log・sin・べき乗の答えの最後の桁を、でたらめに ±4 までずらす。ほかのブラウザーの違いの見積もり
import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const width = Number(process.env.ULP ?? 0);
if (width) {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const name of ['exp', 'log', 'sin', 'pow']) {
    const original = Math[name];
    Math[name] = (...a) => { const y = original(...a); return Number.isFinite(y) ? y * (1 + (Math.floor(random() * (2 * width + 1)) - width) * 2 ** -52) : y; };
  }
  // べき乗の演算子は差し替えられないので、読み込むときに Math.pow へ書き換える
  registerHooks({ load(url, context, next) { const result = next(url, context); return url.endsWith('/thermal.ts') ? { ...result, source: String(result.source).replace('flow ** -0.8', 'Math.pow(flow, -0.8)') } : result; } });
}
const { advance, createSession } = await import('../../src/engine/index.ts');
const { close } = await import('./restore.mjs');
const { plantOf } = await import('./trace.mjs');

const defs = ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1'].flatMap((id) => [0, 1, 2, 3, 4].map((k) => plantOf(id, (j) => { if (k & 1) j.core.doppler = 0; if (k & 2) j.core.moderator = 0; if (k === 4) j.core.decayHeat = false; })));
const [, , mode, file] = process.argv;
const kinds = (events) => events.map(({ kind, reason }) => `${kind} ${reason ?? ''}`).join();
if (mode === '書く') {
  let seed = 77;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const list = [];
  defs.forEach((plant, at) => {
    const session = createSession(plant);
    for (let i = 0; i < 160; i += 1) {
      if (random() < 0.12) session.control([{ rod: Math.round(random() * 200) / 200 }, { pump: random() < 0.4 }, { load: Math.round(random() * 110) / 100 }, { autoScram: random() < 0.5 }][Math.floor(random() * 4)]);
      const length = i > 145 ? 600 : [0.1, 0.1, 1, 1, 1, 60, 60, 600][Math.floor(random() * 8)];
      const before = session.current.state;
      if (session.step(length)) break;
      list.push([at, length, before, session.current.state, session.current.events]);
    }
  });
  writeFileSync(file, JSON.stringify(list));
  console.log(process.arch, `${list.length} 区間を書いた。流量の最小 ${Math.min(...list.map(([, , , s]) => s.flow))}`);
} else {
  const list = JSON.parse(readFileSync(file, 'utf8'));
  const worst = {};
  let [bits, apart, far] = [0, 0, 0];
  for (const [at, length, before, expected, events] of list) {
    const made = advance(defs[at], before, length);
    if (made.kind !== 'advanced' || made.state.tick !== expected.tick || kinds(made.events) !== kinds(events)) { apart += 1; continue; }
    const state = JSON.parse(JSON.stringify(made.state));
    if (JSON.stringify(state) === JSON.stringify(expected)) bits += 1;
    if (!close(state, expected)) far += 1;
    const see = (name, x, y) => { const w = (worst[name] ??= [0, 0]); w[0] = Math.max(w[0], x === y ? 0 : Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y))); w[1] = Math.max(w[1], Math.abs(x - y)); };
    for (const name of ['neutron', 'fuel', 'water', 'steamSide', 'flow', 'pressure', 'boilingPressure', 'rod', 'load']) see(name, state[name], expected[name]);
    state.precursors.forEach((x, i) => see('precursors', x, expected.precursors[i]));
    state.decay.forEach((x, i) => see('decay', x, expected.decay[i]));
    if (state.scram) see('scram.tick', state.scram.tick, expected.scram.tick);
  }
  console.log(`${process.arch}${width ? `、最後の桁を ±${width}` : ''}: ${list.length} 区間、ビットまで同じ ${bits}、できごとか止まる刻みが違う ${apart}、「合う」の幅から外れた ${far}`);
  console.log(`   割合と差の最大: ${Object.entries(worst).map(([k, [r, d]]) => `${k} ${r.toExponential(1)}・${d.toExponential(1)}`).join('、')}`);
}
