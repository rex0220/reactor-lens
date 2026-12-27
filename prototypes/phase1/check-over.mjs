// 範囲の端からの行き過ぎの最大（設計書 5.3 の 3、付録 D.1）。使い方: node --import ./hooks.mjs check-over.mjs [乱数の種]
// 共有 URL で作れる定義（2 つの係数、崩壊熱、自動スクラム）と、端に届きやすい操作で調べる
import { createSession } from '../../src/engine/index.ts';
import { PRESSURE_LIMIT, VOLUME_LIMIT } from '../../src/engine/constants.ts';
import { totalReactivity } from '../../src/engine/kinetics.ts';
import { steamVolume, waterVolume } from '../../src/engine/pressurizer.ts';
import { boilingMargin, currentReactivity, rangeEnd } from '../../src/engine/state.ts';
import { plantOf } from './trace.mjs';

const OVER = {
  prompt: (p, s) => (totalReactivity(currentReactivity(p, s)) - p.kinetics.delayedFraction) * 1e5,
  boiling: (p, s) => -boilingMargin(p, s),
  fuel: (p, s) => s.fuel - p.fuelLimit,
  pressure: (_, s) => (s.pressure - PRESSURE_LIMIT) / 1e6,
  full: (p, s) => VOLUME_LIMIT - steamVolume(p, s.water),
  empty: (p, s) => VOLUME_LIMIT - waterVolume(p, s.water),
};
let seed = Number(process.argv[2] ?? 1) * 7919 + 13;
const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(R() * list.length)];
const ends = {};
let [runs, records, neutron] = [0, 0, 0];
const until = Date.now() + 45_000;
while (Date.now() < until) {
  runs += 1;
  const plant = plantOf(pick(['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1']), (j) => { j.core.doppler = pick([0, 0, -1, -2.5, -5]); j.core.moderator = pick([0, -5, -20, -40]); j.core.decayHeat = R() < 0.6; j.start.autoScram = R() < 0.2; });
  const session = createSession(plant);
  const style = R();
  for (let i = 0; i < 60; i += 1) {
    const late = i >= 6;
    if (R() < 0.5) session.control(style < 0.3 ? pick([{ rod: pick([0, 0, 0.1, 0.2]) }, { load: pick([0, 1.1, 1]) }, { pumpSpeed: 1.1 }, { autoScram: false }]) : style < 0.6 ? (late ? pick([{ rod: 0 }, { load: 1.1 }, { autoScram: false }]) : pick([{ rod: 1 }, { load: 0 }, { rod: 0.6 }])) : pick([{ rod: pick([0, 0.1, 0.5, 1, R()]) }, { load: pick([0, 0.1, 1.1, R()]) }, { pump: R() < 0.6 }, { pumpSpeed: pick([0.5, 1, 1.1]) }, { autoScram: R() < 0.3 }]));
    if (session.step(style >= 0.3 && style < 0.6 && late && i < 9 ? 600 : pick([1, 1, 60, 60, 0.1, 600]))) break;
    records += 1;
    neutron = Math.max(neutron, session.current.state.neutron);
  }
  const { state } = session.current;
  const end = rangeEnd(plant, state);
  if (!end) continue;
  const [count, most] = ends[end] ?? [0, 0];
  ends[end] = [count + 1, Math.max(most, OVER[end](plant, state))];
}
console.log(`${runs} 件、記録 ${records}、届いた端 ${Object.entries(ends).map(([k, [n, x]]) => `${k} ${n} 件（最大 ${x.toFixed(5)}）`).join('、')}、記録の核分裂の出力の最大 ${neutron.toFixed(2)}`);
