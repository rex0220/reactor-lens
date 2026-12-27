// 刻みの長さで、結果がどれだけ違うか（TST-06・TST-08）。使い方: … check-steps.mjs 実験 1 秒の刻みの数 → 1 分ごとの値を JSON で書く
import { SAMPLES } from './check-samples.mjs';
import { partsOf, plantOf, run, slowOf } from './model.mjs';
const [kind, tps] = [process.argv[2], Number(process.argv[3])];
const { boron, act, end } = SAMPLES[kind], plant = plantOf(() => {}, tps), slow = slowOf(plant, boron), rows = [], from = Date.now();
const { events } = run(plant, slow, [[10, act]], end, 60, (s) => { const p = partsOf(plant, slow, s); rows.push([s.tick / tps, s.neutron, s.fuel, s.water, s.steamSide, s.pressure, s.iodine, s.xenon, s.boron, p.total, p.out]); });
console.log(JSON.stringify({ rows, events, ms: Date.now() - from }));
