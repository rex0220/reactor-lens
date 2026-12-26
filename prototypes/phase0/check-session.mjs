// 履歴 1 件の大きさ、10 分の区間の時間
import { STANDARD, compile, initial, tick } from './model.mjs';
const e = compile(STANDARD), copy = (s) => ({ ...s, c: [...s.c], d: [...s.d], controls: { ...s.controls } });
const s = initial(e), N = 20000, keep = []; global.gc(); const m0 = process.memoryUsage().heapUsed;
for (let i = 0; i < N; i++) { tick(e, s); keep.push({ state: copy(s), events: [], energy: { fission: 1.5, decay: 2.5, turbine: 3.5, dump: 0.5 } }); }
global.gc(); console.log(`1 件 ${((process.memoryUsage().heapUsed - m0) / N).toFixed(0)} バイト（${keep.length} 件）、JSON なら ${JSON.stringify(keep[0]).length} 文字`);
for (const sec of [0.1, 1, 60, 600]) { const a = initial(e), n = sec * 200, t = process.hrtime.bigint(); for (let i = 0; i < n; i++) tick(e, a); console.log(`${sec} 秒の区間: ${(Number(process.hrtime.bigint() - t) / 1e6).toFixed(2)} ms`); }
