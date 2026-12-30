// 刻みの長さの誤差（設計書 8.12 の TST-16、付録 G.5）。5 ミリ秒と 0.625 ミリ秒を、5 ミリ秒ごとに比べる
import { advanceTick, applyChange, build, rangeEnd, thermalPower } from './model.mjs';
const cases = {
  approach: [{}, [[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 910],
  cross: [{}, [[10, { rod: 0.42 }]], 3600],
  loads: [{}, [[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]], 5700],
  out: [{}, [[10, { rod: 0 }]], 300],
  outNoTrip: [{ auto: false }, [[10, { rod: 0 }]], 300],
  outNoDoppler: [{ auto: false, changes: [['core.doppler', 0]] }, [[10, { rod: 0 }]], 200],
  outWeak: [{ auto: false, changes: [['core.doppler', -0.5]] }, [[10, { rod: 0 }]], 200],
};
const name = process.argv[2];
const [options, ops, seconds] = cases[name];
const [coarse, fine] = [build(options), build({ ...options, tps: 1600 })];
let [a, b] = [coarse.state, fine.state];
const queue = [...ops];
const worst = {};
let end = '';
const see = (key, x, y, scale, tick) => {
  const off = Math.abs(x - y) / scale;
  if (!(off <= (worst[key]?.off ?? -1))) worst[key] = { off, at: tick / 200 };
};
for (let tick = 0; tick < seconds * 200; tick += 1) {
  while (queue.length > 0 && queue[0][0] * 200 <= tick) {
    const change = queue.shift()[1];
    [a, b] = [applyChange(a, change), applyChange(b, change)];
  }
  a = advanceTick(coarse.plant, a).state;
  for (let i = 0; i < 8; i += 1) b = advanceTick(fine.plant, b).state;
  const ends = [rangeEnd(coarse.plant, a), rangeEnd(fine.plant, b)];
  if (ends[0] || ends[1]) {
    // それぞれが、自分の端に届いた時刻と、そのときの出力
    while (!rangeEnd(coarse.plant, a)) a = advanceTick(coarse.plant, a).state;
    b = fine.state;
    for (const [at, change] of ops) {
      while (b.tick < at * 1600) b = advanceTick(fine.plant, b).state;
      b = applyChange(b, change);
    }
    while (!rangeEnd(fine.plant, b)) b = advanceTick(fine.plant, b).state;
    end = `  範囲の端 ${rangeEnd(coarse.plant, a)} ${(a.tick / 200).toFixed(4)} と ${(b.tick / 1600).toFixed(4)} 秒、そのときの出力 ${a.neutron.toPrecision(5)} と ${b.neutron.toPrecision(5)} 倍`;
    break; // 端の先は比べない
  }
  see('核分裂の出力（その値に対して）', a.neutron, b.neutron, b.neutron, tick + 1);
  see('熱出力（その値に対して）', thermalPower(coarse.plant.kinetics, a.neutron, a.decay), thermalPower(fine.plant.kinetics, b.neutron, b.decay), thermalPower(fine.plant.kinetics, b.neutron, b.decay), tick + 1);
  see('燃料', a.fuel, b.fuel, b.fuel, tick + 1);
  see('水', a.water, b.water, b.water, tick + 1);
  see('2 次側', a.steamSide, b.steamSide, b.steamSide, tick + 1);
  see('流量', a.flow, b.flow, b.flow, tick + 1);
  see('圧力', a.pressure, b.pressure, b.pressure, tick + 1);
  if (a.scram && b.scram && a.scram.tick * 8 !== worst.scram) worst.scram = `${(a.scram.tick / 200).toFixed(4)} と ${(b.scram.tick / 1600).toFixed(4)} 秒`;
}
console.log(`${name}: ${Object.entries(worst).map(([key, value]) => (typeof value === 'string' ? `スクラム ${value}` : `${key} ${(value.off * 100).toExponential(2)}%（${value.at.toFixed(1)} 秒）`)).join('  ')}${end}`);
