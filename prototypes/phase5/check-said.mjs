// 解説の「棒が動いたか」「止まったわけ」「打ち消し合った」（設計書 9.9、付録 H.8）を、区間の長さを変えて、すべての刻みと比べる
// 使い方: … check-said.mjs step|zero|night|dilute [stop]。stop を足すと、負荷を下げて 5 秒後に切り、20 秒後に入れ直す
import { build, currentReactivity, DROP, heatFlows, HOUR, nightOps, run, signalOf, wayOf } from './model.mjs';
const [kind, extra] = process.argv.slice(2);
const night = kind === 'night' || kind === 'dilute';
const tps = night ? 10 : 200;
const plant = build({ night, tps, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
const base = night ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : DROP;
const LENGTHS = [1, 10, 60, 600, 3600];
const written = (value) => Math.round(Number((value * 100).toFixed(1)) * 10);
const tally = {};
const open = {};
const examples = {};
let held = null; // 切るときは、そのときの位置で止める
const see = (now, past) => {
  for (const length of LENGTHS) {
    const one = (open[length] ??= { from: past, moved: 0, into: 0, out: 0, lack: 0, stop: null });
    const step = now.rod - past.rod;
    if (now.rodControl.way !== 0 && step !== 0) { one.moved += 1; one[step > 0 ? 'into' : 'out'] += Math.abs(step); }
    if (past.rodControl.way !== 0 && now.rodControl.way === 0 && now.controls.rod === null) one.stop = signalOf(plant, past).total * past.rodControl.way; // 止まった刻みで、動かしていた向きに見た合計
    one.lack = Math.max(one.lack, now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power);
    if (now.tick % (length * tps) !== 0) continue;
    delete open[length];
    const t = (tally[length] ??= { 区間: 0, 動いた: 0, わずかに: 0, 行き来: 0, 止まった: 0, いまも: 0, これから: 0, 足りない: 0, 端のまま: 0, 打ち消し合った: 0, 差し引き: 0, 止まったわけの誤り: 0, 終わりの値で書くと誤り: 0, 向きの誤り: 0, 前の決め方なら誤り: 0 });
    t.区間 += 1;
    if (one.lack >= 0.0005) t.足りない += 1;
    const { total } = signalOf(plant, now);
    const next = now.controls.rod === null ? wayOf(plant, total, now.rodControl.way) : 0;
    const isStuck = next !== 0 && now.rod === (next > 0 ? 1 : 0);
    if (isStuck) t.端のまま += 1;
    if (one.moved === 0) { if (next !== 0 && !isStuck) t.これから += 1; continue; }
    t.動いた += 1;
    const sum = (one.into + one.out) * 100;
    const isBack = one.into > 0 && one.out > 0; // 両方の向きに動かした
    if (written(one.from.rod) === written(now.rod)) { t[isBack ? '行き来' : 'わずかに'] += 1; if (sum < 0.05) t.前の決め方なら誤り += 1; }
    else if (!isBack && Math.sign(now.rod - one.from.rod) !== (one.into > 0 ? 1 : -1)) t.向きの誤り += 1; // 手で動かさなければ、位置の前と後と、向きが合う
    if (next !== 0 && !isStuck) t.いまも += 1;
    if (next === 0 && now.controls.rod === null) {
      t.止まった += 1;
      if (one.stop !== null && one.stop >= plant.rodControl.stop) t.止まったわけの誤り += 1;
      if (Math.abs(total) >= plant.rodControl.stop) t.終わりの値で書くと誤り += 1;
    }
    const [a, b] = [currentReactivity(plant, one.from), currentReactivity(plant, now)];
    const parts = Object.keys(b).map((key) => [key, (b[key] - a[key]) * 1e5]);
    const [whole, largest] = [parts.reduce((all, [, value]) => all + value, 0), Math.max(...parts.map(([, value]) => Math.abs(value)))];
    const isEven = largest >= 0.05 && Math.abs(whole) * 10 < largest;
    t[isEven ? '打ち消し合った' : '差し引き'] += 1;
    (examples[length] ??= []).push(`${one.from.tick / tps} 秒から ${parts.filter(([, value]) => Math.abs(value) >= 0.05).map(([key, value]) => `${key} ${value.toFixed(1)}`).join(' ')} 計 ${whole.toFixed(1)}`);
  }
};
const end = night ? 24 * HOUR : HOUR;
if (extra === 'stop') {
  const { state } = run(plant, base.slice(0, 1), 15, see);
  held = state.rod;
  run(plant, [[15, { rod: held }], [35, { rod: null }], ...base.slice(1)], end, see, state);
} else run(plant, base, end, see);
for (const length of LENGTHS) if (tally[length]) console.log(`${length} 秒`, JSON.stringify(tally[length]), (examples[length] ?? []).slice(0, 2).join(' / '));
