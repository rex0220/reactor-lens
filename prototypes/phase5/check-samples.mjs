// 2 つの実験と、見どころの操作（設計書 9.7、付録 H.1）。使い方: … check-samples.mjs step|manual|zero|zero-manual|night|dilute|night-manual
import { applyChange, build, celsius, currentReactivity, DROP, eventText, goalOf, heatFlows, HOUR, initialState, nightOps, run, signalOf, thermalPower, totalReactivity } from './model.mjs';
const kind = process.argv[2];
const isNight = kind.includes('night') || kind === 'dilute';
const plant = build({ night: isNight, changes: kind.startsWith('zero') ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
const seconds = isNight ? 24 * HOUR : HOUR;
const marks = isNight ? [10, 600, 1200, ...[1, 2, 3, 4, 5, 6, 7, 8].map((h) => h * HOUR), 8.1 * HOUR, 8.15 * HOUR, 8.5 * HOUR, ...[9, 9.5, 10, 11, 12, 14, 16, 20, 24].map((h) => h * HOUR)] : [10, 11, 12, 15, 20, 30, 40, 60, 120, 300, 600, 1200, 3600];
const ops = isNight ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : DROP;
const wide = {};
const see = (key, value, at) => {
  wide[key] ??= [value, at, value, at];
  if (value < wide[key][0]) wide[key].splice(0, 2, value, at);
  if (value > wide[key][2]) wide[key].splice(2, 2, value, at);
};
let [turns, last, outFor, short, shortTicks] = [0, 0, 0, 0, 0];
const rows = [];
const { state, events, why } = run(plant, ops, seconds, (now) => {
  const at = now.tick / 200;
  const { way } = now.rodControl;
  if (way !== 0 && way !== last) { if (last !== 0) turns += 1; last = way; }
  if (now.rod === 0) outFor += 1;
  const lack = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power;
  if (lack > 1e-9) { shortTicks += 1; short = Math.max(short, lack); }
  see('核分裂', now.neutron * 100, at); see('水', celsius(now.water), at); see('水 − 目標', now.water - goalOf(plant, now.load), at); see('棒', now.rod * 100, at); see('圧力', now.pressure / 1e6, at);
  if (marks.some((mark) => Math.round(mark * 200) === now.tick)) {
    const parts = currentReactivity(plant, now);
    const { error, lead } = signalOf(plant, now);
    rows.push(`${isNight ? (at / HOUR).toFixed(2) + ' h' : at + ' s'} 熱 ${(thermalPower(plant.kinetics, now.neutron, now.decay) * 100).toFixed(2)} 核 ${(now.neutron * 100).toFixed(2)} 負荷 ${(now.load * 100).toFixed(1)} 水 ${celsius(now.water).toFixed(2)}（${celsius(goalOf(plant, now.load)).toFixed(2)}） 棒 ${(now.rod * 100).toFixed(2)} 向き ${way} 差 ${error.toFixed(2)} 食い違い ${lead.toFixed(2)} | ${Object.entries(parts).map(([k, v]) => `${k} ${(v * 1e5).toFixed(1)}`).join(' ')} 計 ${(totalReactivity(parts) * 1e5).toFixed(2)}`);
  }
}, initialState(plant, !kind.includes('manual')));
console.log(kind, why ?? '終わりまで', events.map(eventText).join(' '), `向き ${turns} 回、抜けたまま ${(outFor / 12000).toFixed(1)} 分、負荷に届かない ${(shortTicks / 12000).toFixed(1)} 分・最大 ${(short * 100).toFixed(2)}`);
console.log(Object.entries(wide).map(([k, [a, b, c, d]]) => `${k} ${a.toFixed(2)}@${b.toFixed(0)}〜${c.toFixed(2)}@${d.toFixed(0)}`).join(' / '));
console.log(rows.join('\n'));
