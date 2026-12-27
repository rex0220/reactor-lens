// 「落ち着いている」の条件の候補を比べる（設計書 6.9、付録 B.11・E.6、P38）
// 使い方: … check-calm.mjs grid 組 組の数（252 通りを分けて動かす） / … check-calm.mjs fine 0〜4（製品の刻みで 90 分）
import { rateOf } from './check-story.mjs';
import { celsius, goal, HOUR, inspect, partsOf, plantOf, run, set, slowOf } from './model.mjs';
/** 足す条件。温度と、その速さ（℃/時） */
const RULES = {
  '2A・2B の 4 つ': (x) => x.pace < 0.1,
  '水 0.1、反応度 0.01': (x) => x.pace < 0.1 && x.warming < 0.1 && x.back < 0.01,
  '水 0.05、反応度 0.005': (x) => x.pace < 0.1 && x.warming < 0.05 && x.back < 0.005,
  '案（さらに、キセノン 0.05）': (x) => x.pace < 0.05 && x.warming < 0.05 && x.back < 0.005,
};
const load = (change) => (s) => set({ load: Math.max(0, s.controls.load + change) })(s), rod = set({ rod: 0.195 }), pump = set({ pumpSpeed: 0.95 });
const ACTS = [['ホウ素 −1', goal(799)], ['ホウ素 −10', goal(790)], ['ホウ素 +4', goal(804)], ['負荷 −2%', load(-0.02)], ['負荷 −10%', load(-0.1)], ['棒 −0.5%', rod], ['ポンプ 95%', pump]];
const PAIRS = [[-2.5, 0], [-2.5, -20], [0, -20], [-1, 0], [0, -3], [-0.5, -2], [-5, -40], [-5, 0], [-0.5, 0], [0, -1], [-0.3, -0.5], [-1, -5]];
const GRID = PAIRS.flatMap((pair) => [100, 50, 10].flatMap((power) => ACTS.map((act) => [...pair, power, ...act])));
/** 製品の刻みで確かめる 5 つ。2RB-01 の例、動きの大きかった組、標準の値 */
const FINE = [[-2.5, 0, 100, 'ホウ素 −1', goal(799)], [0, -3, 100, '棒 −0.5%', rod], [-1, 0, 10, 'ポンプ 95%', pump], [-2.5, -20, 100, 'ホウ素 −10', goal(790)], [0, -1, 10, 'ポンプ 95%', pump]];
const sum = Object.fromEntries(Object.keys(RULES).map((name) => [name, { 測った: 0, 超えた: 0, 最大: 0, 所: '' }]));
let open = 0;
/** 操作の後、1 秒ごとの時刻のうち条件に当てはまったものすべてから、10 分後までの水の動きを測る */
function watch([doppler, moderator, power, name, act], tps, end) {
  const plant = plantOf((j) => { j.core.doppler = doppler; j.core.moderator = moderator; j.start.power = power; }, tps), slow = slowOf(plant, 800), strength = Math.abs(doppler + moderator), waits = [];
  let calm = 0, head = 0;
  run(plant, slow, [[10, act]], end, 0.1, (s) => {
    const t = s.tick / tps, r = inspect(plant, s), { total } = partsOf(plant, slow, s), water = celsius(s.water), stores = [r.power - r.fuelToWater, r.fuelToWater - r.waterToSteam, r.waterToSteam - r.turbine - r.dump];
    calm = t > 10.05 && Math.abs(total) < 0.1 && stores.every((x) => Math.abs(x) < 5e5) ? calm + 0.1 : 0;
    for (; head < waits.length && t >= waits[head].t + 600 - 1e-6; head += 1) {
      const from = waits[head], move = Math.abs(water - from.water) * 6;
      for (const [key, rule] of Object.entries(RULES)) if (rule(from)) { const z = sum[key]; z.測った += 1; if (move > 0.1) z.超えた += 1; if (move > z.最大) { z.最大 = move; z.所 = `${doppler}・${moderator} ${power}% ${name} ${from.t.toFixed(0)} 秒`; } }
    }
    const live = Math.abs(rateOf(slow, s));
    if (s.tick % tps === 0 && calm >= 10 && live < 1 && Math.abs(s.iodine - s.neutron) < 0.005 && s.boron === s.boronGoal) waits.push({ t, water, pace: live / strength, warming: Math.abs(stores[1] / plant.heat.waterCapacity) * HOUR, back: Math.abs(total) / strength });
  });
  open += waits.length - head;
}
const [kind, a, b] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
if (kind === 'fine') watch(FINE[a], 200, 5400);
else GRID.forEach((one, i) => { if (i % b === a) watch(one, 10, 3 * HOUR); });
console.log(JSON.stringify({ kind, a, sum, open }));
