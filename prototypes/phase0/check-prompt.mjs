// 出力がほぼ 0 になるまで待ってから棒を抜くと、反応度がどこまで上がるか（付録 A.7、P14）
// 引数: 探す i/n（決めた組み合わせ）、または でたらめ 種 件数（P9 の範囲と操作を種から選ぶ）
// 650 pcm に届いた刻みの様子も出す。ふつうは、そこで終わる（P14）。最後に「止めない」と書くと、終わらずに続け、どこまで上がるかを見る
import { STANDARD as S, compile, initial, tick, apply, reactivity } from './model.mjs';
const args = process.argv.slice(2), promptEnd = args.at(-1) !== '止めない', TPS = promptEnd ? 200 : 100, [mode, a, b] = args, o = { 件数: 0, 計算できない: 0, 届いた: { 自動あり: 0, 自動なし: 0 }, 終わり方: {}, 最大: {}, 届いた瞬間: { 行き過ぎ: 0, 核分裂: 0, 燃料: 0 } };
function trial(def, wait, after, label) {
  const e = compile({ ...def, promptEnd }, TPS), s = initial(e), beta = def.beta * 1e5, auto = def.controls.auto ? '自動あり' : '自動なし'; let top = -1e9, hit = false, end = 'なし';
  for (let k = 0; k < (1 + wait + after) * TPS; k++) {
    apply(e, s); const ev = tick(e, s); if (!ev) { o.計算できない++; end = '計算できない'; break; }
    const q = reactivity(e, s.rod, s.drop, s.tf, s.tm), z = (q.rods + q.doppler + q.moderator) * 1e5; if (z > top) top = z;
    if (z >= beta && !hit) { hit = true; o.届いた[auto]++; const h = o.届いた瞬間; h.行き過ぎ = Math.max(h.行き過ぎ, z - beta); h.核分裂 = Math.max(h.核分裂, s.n * 100); h.燃料 = Math.max(h.燃料, s.tf); }
    if (s.drop >= 0) { end = `scram:${s.reason}`; break; } const l = ev.find((x) => x.startsWith('limit')); if (l) { end = l; break; }
  }
  o.件数++; if (hit) o.終わり方[end] = (o.終わり方[end] ?? 0) + 1; const key = `${label}・${auto}`; if (!o.最大[key] || top > o.最大[key].反応度) o.最大[key] = { 反応度: +top.toFixed(1), 始め: def.start, 係数: [def.doppler * 1e5, def.moderator * 1e5], 操作: def.schedule, 終わり: end };
}
if (mode === '探す') {
  const [pi, pn] = a.split('/').map(Number); let i = 0;
  for (const auto of [true, false]) for (const start of [0.2, 0.6, 1]) for (const [label, doppler, moderator] of [['標準の係数', -2.5e-5, -2e-4], ['強い係数', -2.5e-5, -4e-4], ['強い係数', -5e-5, -4e-4]]) for (const rod of [0.4, 0.6]) for (const load of [0, 0.1]) for (const load2 of [0, 1.1]) for (const wait of [900, 3600]) for (const gap of [0, 30])
    if (i++ % pn === pi) trial({ ...S, start, doppler, moderator, controls: { ...S.controls, auto }, schedule: [{ at: 1, set: { rod, load: load * start } }, ...(gap ? [{ at: 1 + wait, set: { rod: 0 } }, { at: 1 + wait + gap, set: { load: load2 } }] : [{ at: 1 + wait, set: { rod: 0, load: load2 } }])] }, wait, 150, label);
} else {
  let x = +a * 7919 + 13; const r = () => (x = (x * 48271) % 2147483647) / 2147483647, u = (p, q) => p + (q - p) * r(), pick = (l) => l[Math.floor(r() * l.length)];
  for (let n = 0; n < +b; n++) {
    const d = { ...S, controls: { ...S.controls, auto: r() < 0.5 }, start: u(0.1, 1) }, std = r() < 0.3, wait = Math.round(u(300, 3600));
    if (!std) { d.doppler = pick([0, -2.5e-5, -5e-5]); d.moderator = pick([0, -2e-4, -4e-4]); d.decay = pick([0, 1]); for (const k of ['cf', 'cm', 'cs', 'expansion', 'relief', 'spray', 'coast', 'dumpSlope']) d[k] *= u(0.8, 1.2); d.tf = 308 + 342 * u(0.8, 1.2); d.ts = 308 - 33 * u(0.8, 1.2); }
    d.schedule = [{ at: 1, set: { rod: u(0.3, 1), load: pick([0, 0, 0.05]) } }, { at: 1 + wait, set: { rod: 0 } }, { at: 1 + wait + Math.round(u(5, 60)), set: { load: pick([0, 0.5, 1.1]) } }];
    trial(d, wait, 150, std ? '標準の値' : 'P9 の範囲');
  }
}
for (const k in o.届いた瞬間) o.届いた瞬間[k] = +o.届いた瞬間[k].toFixed(2);
console.log(JSON.stringify(o));
