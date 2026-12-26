// 刻みの誤差（ENG-05）。粗い側のすべての刻みで、細かい計算と比べる。温度は K、3 つとも
// 引数: 場合の名前、秒数、基準の 1 秒の刻みの数。無ければ、全部の場合を 60 秒、粗さを変えて比べる
import { STANDARD, compile, initial, tick, apply, heat } from './model.mjs';
const at = (set) => [{ at: 10, set }], zero = { doppler: 0, moderator: 0 };
const ALL = { 定格: {}, 抜く: { schedule: at({ rod: 0.17 }) }, 負荷: { schedule: at({ load: 0.9 }) }, ポンプ: { schedule: at({ pump: false }) }, '抜く・係数 0': { ...zero, schedule: at({ rod: 0.17 }) }, '負荷 10%': { schedule: at({ load: 0.1 }) }, '負荷 0%': { schedule: at({ load: 0 }) } };
const [pick, sec = 60, ref = 6400] = [process.argv[2], +(process.argv[3] ?? 60), +(process.argv[4] ?? 6400)];
if (pick && !ALL[pick]) throw new Error(`場合の名前は ${Object.keys(ALL).join('、')} のどれか`);
const go = (m) => { apply(m.e, m.s); for (const x of tick(m.e, m.s)) m.log.push(x === 'scram' ? `scram:${m.s.reason}@${(m.s.tick / m.e.tps - m.s.drop).toFixed(5)}` : x); };
for (const [name, def] of Object.entries(pick ? { [pick]: ALL[pick] } : ALL)) for (const tps of pick ? [200] : [50, 100, 200, 400]) {
  const mk = (n) => { const e = compile({ ...STANDARD, ...def }, n); return { e, s: initial(e), log: [] }; }, a = mk(tps), b = mk(ref), w = {};
  const put = (k, x, y) => { const d = Math.abs(x / y - 1); if (d > (w[k]?.[0] ?? -1)) w[k] = [d, a.s.tick / tps]; };
  for (let i = 0; i < sec * tps; i++) { go(a); for (let j = 0; j < ref / tps; j++) go(b); put('熱', heat(a.e, a.s), heat(b.e, b.s)); put('核分裂', a.s.n, b.s.n); for (const k of ['tf', 'tm', 'ts']) put(k, a.s[k] + 273.15, b.s[k] + 273.15); put('圧力', a.s.p, b.s.p); put('流量', a.s.w, b.s.w); }
  const kinds = (l) => l.map((x) => x.split('@')[0]).join(','), sc = (l) => l.find((x) => x.startsWith('scram'))?.split('@')[1] ?? '';
  console.log(`${name} ${sec} 秒 ${tps}/${ref}:`, Object.entries(w).map(([k, [d, t]]) => `${k} ${(d * 100).toFixed(4)}%@${t}`).join(' '), kinds(a.log) === kinds(b.log) ? '順は同じ' : '順が違う', sc(a.log), sc(b.log));
}
