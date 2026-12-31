// 「落ち着いている」に、誤って当てはまらないか（付録 H.6）。0.1 秒ごとに条件を見て、10 秒続いた後に、操作をしなくても棒が動いた回数を数える
// 使い方: … check-calm.mjs step|zero|night|half|again|long（キセノンの条件 isStill も足し、100 時間まで。0.05 秒の刻み）
import { build, currentReactivity, DROP, goalOf, heatFlows, HOUR, nightOps, run, signalOf, thermalPower, totalReactivity } from './model.mjs';
const { isStill } = await import(new URL('../../src/explain/slow.ts', import.meta.url));
const { xenonRates } = await import(new URL('../../src/engine/slow.ts', import.meta.url));
const kind = process.argv[2];
const long = kind === 'long';
const night = kind === 'night' || long;
const tps = long ? 20 : 200;
const plant = build({ night, tps, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
const OPS = { step: DROP, zero: DROP, night: nightOps(), long: nightOps(), half: [[10, { load: 0.5 }]], again: [[10, { load: 0.9, rod: 0.2 }], [1800, { rod: null }]] }[kind];
const opsAt = OPS.map(([at]) => at);
let [since, before, calmFor, hidden, moves, calm, first, ends] = [null, null, 0, 0, 0, false, null, 0];
const list = [];
const spans = [];
const out = run(plant, OPS, long ? 100 * HOUR : night ? 24 * HOUR : HOUR, (now, past) => {
  if (now.rod !== past.rod && calm) { list.push([past.tick / tps, now.tick / tps]); calm = false; moves += 1; }
  if (now.tick % (tps / 10) !== 0) return;
  const at = now.tick / tps;
  const { neutron, load, rod } = now;
  const flows = heatFlows(plant, now, load);
  const power = plant.rated.power * thermalPower(plant.kinetics, neutron, now.decay);
  const quiet = Math.abs(totalReactivity(currentReactivity(plant, now))) < 1e-6 && [power - flows.fuelToWater, flows.fuelToWater - flows.waterToSteam, flows.waterToSteam - flows.turbine - flows.dump].every((store) => Math.abs(store) < 0.5e6);
  const still = now.rod === before?.rod && (!long || isStill(plant, now, { slow: { ...now.slow, rates: xenonRates(plant.slow, now.slow, now.neutron) }, neutron: now.neutron, fuelToWater: flows.fuelToWater, waterToSteam: flows.waterToSteam, reactivity: { total: totalReactivity(currentReactivity(plant, now)) } }));
  if (quiet && !still) hidden += 1; // 条件に合うが、棒が動いている
  since = quiet && still ? (since ?? at) : null;
  const was = calm;
  calm = since !== null && at - since >= 10;
  if (calm) { calmFor += 0.1; first ??= at; }
  if (!was && calm) spans.push([at, at]);
  if (calm) spans.at(-1)[1] = at;
  if (was && !calm) ends += 1;
  before = now;
});
const { state } = out;
if (long) console.log("当てはまった時間（時）", spans.map(([a, b]) => `${(a / 3600).toFixed(2)}〜${(b / 3600).toFixed(2)}`).join(" "));
console.log(`${kind}: 落ち着いていた ${(calmFor / 60).toFixed(1)} 分（初め ${first}）、条件に合うのに棒が動いていた ${(hidden / 10).toFixed(1)} 秒、落ち着いた後に棒が動いた ${moves} 回（${list.slice(0, 6).map(([, b]) => b.toFixed(1)).join(' ')}）、終わりの差 ${(state.water - goalOf(plant, state.load)).toFixed(3)} 合計 ${signalOf(plant, state).total.toFixed(3)} 棒 ${(state.rod * 100).toFixed(2)}`, out.events.map(({ kind: k, at }) => `${k}@${at.toFixed(1)}`).join(' '));
