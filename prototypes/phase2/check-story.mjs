// 解説の条件（設計書 6.9）。続いた区間に分け、書く文が、値のとおりかを数える。
// 使い方: … check-story.mjs pit|load|boron 1 件の長さ（秒） / … check-story.mjs random 種 件数 / … check-story.mjs back 1 件の長さ（秒）
import { SAMPLES } from './check-samples.mjs';
import { celsius, goal, HOUR, inspect, partsOf, plantOf, run, scram, set, slowOf } from './model.mjs';
/** 書いた桁（0.1）の数字 */
const w = (v) => Number(v.toFixed(1)), same = (a, b) => w(a) === w(b);
/** いまの、キセノンの反応度の速さ（pcm/時）。増減の 4 つの内訳の和から（2B-02） */
export const rateOf = (slow, s) => { const loss = slow.lamX + slow.burn * s.neutron, made = slow.gain * (slow.shareI * s.iodine + (1 - slow.shareI) * s.neutron); return -(made - loss * s.xenon) * slow.worth * 1e5 * HOUR; };

/** 「落ち着いている」に足す 6 つの条件（6.9、P38）。`strength` は係数の和の大きさ（pcm/K）、`warming` は水の温度のいまの速さ（℃/時） */
export const isStill = ({ live, strength, warming, total, s }) => Math.abs(live) < 1 && Math.abs(live) < 0.05 * strength && Math.abs(warming) < 0.05 && Math.abs(total) < 0.005 * strength && Math.abs(s.iodine - s.neutron) < 0.005 && s.boron === s.boronGoal;

/** 1 刻みごとに見て、`isEnd` が真の刻みで、1 件の区間にまとめる */
function teller(plant, slow, isEnd, { told, moved, dropped, open, crossed }) {
  // 「落ち着いている」に当てはまった時刻は、すべて列に入れて、10 分後に測る（2RB-02）
  let first = null, band = [9, 0], calm = 0, waits = [], head = 0, sign = null, hasCrossed = false;
  const strength = Math.abs(plant.reactivity.doppler + plant.reactivity.moderator) * 1e5;
  return { act: () => { calm = 0; dropped(waits.length - head); waits = []; head = 0; }, end: () => open(waits.length - head), see(s) {
    const r = inspect(plant, s), p = partsOf(plant, slow, s), power = (r.power / plant.rated.power) * 100;
    const stores = [r.power - r.fuelToWater, r.fuelToWater - r.waterToSteam, r.waterToSteam - r.turbine - r.dump];
    calm = Math.abs(p.total) < 0.1 && stores.every((x) => Math.abs(x) < 5e5) ? calm + 1 / plant.ticksPerSecond : 0;
    const now = { t: s.tick / plant.ticksPerSecond, s, p, power, fission: (r.power - r.decayPower) / 1e6, water: celsius(s.water), dropped: r.dropped };
    while (head < waits.length && now.t >= waits[head].t + 600 - 1e-6) { moved((now.water - waits[head].water) * 6); head += 1; }
    if (s.scram && sign !== null && sign !== p.out >= 0) hasCrossed = true;
    sign = p.out >= 0;
    first ??= now; band = [Math.min(band[0], power), Math.max(band[1], power)];
    if (!isEnd(s) || now.t === first.t) return;
    const d = Object.fromEntries(Object.keys(p).map((k) => [k, p[k] - first.p[k]])), hours = (now.t - first.t) / HOUR, live = rateOf(slow, s);
    const isFlat = same(first.power, power) && w(band[0]) >= Math.min(w(first.power), w(power)) && w(band[1]) <= Math.max(w(first.power), w(power));
    const isOffset = !s.scram && band[1] - band[0] < 0.2 && Math.abs(d.xenon) >= 1 && [first.p.total, p.total].every((x) => Math.abs(x) < 0.1) && same(first.p.rods, p.rods) && same(first.p.boron, p.boron);
    const isSettled = !s.scram && isFlat && calm >= 10 && isStill({ live, strength, warming: ((r.fuelToWater - r.waterToSteam) / plant.heat.waterCapacity) * HOUR, total: p.total, s });
    const isBack = Boolean(s.scram) && now.dropped >= 1 && (p.total > 0 || (now.fission >= 3 && p.total >= -10));
    told({ first, now, d, hours, live, band, isFlat, isOffset, isSettled, isBack, hasXenon: Math.abs(d.xenon) >= 1, isSpeed: Math.abs(d.xenon) < 1 && Math.abs(live) >= 1 });
    if (isSettled) waits.push({ t: now.t, water: now.water });
    if (hasCrossed) { crossed(Math.abs(d.xenon) >= 1); hasCrossed = false; }
    first = now; band = [9e9, 0];
  } };
}
/** 数えるもの */
function counter() {
  const c = { 区間: 0, 打ち消し合い: 0, うち同じ桁でない: 0, 残りの最大: 0, ドップラーと減速材の向きが逆: 0, キセノンの速さ: 0, 区間と今の向きが逆: 0, 落ち着いている: 0, 初め: null, 測り終えた: 0, 操作で打ち切り: 0, 終わりで打ち切り: 0, 水の動きの最大: 0, 谷の境: 0, うちキセノンの話題が無い: 0, 臨界に戻った: 0, うち正になっただけ: 0, 正だが核分裂は減った: 0, 戻った後に負: 0, 戻っていないのに核分裂が残る: 0 };
  const top = (key, v) => { if (Math.abs(v) > c[key]) c[key] = Math.abs(v); };
  return { c, moved: (v) => { c.測り終えた += 1; top('水の動きの最大', v); }, dropped: (n) => { c.操作で打ち切り += n; }, open: (n) => { c.終わりで打ち切り += n; }, crossed: (hasXenon) => { c.谷の境 += 1; if (!hasXenon) c.うちキセノンの話題が無い += 1; }, told(r) {
    const { now, first, d } = r; c.区間 += 1;
    if (r.isOffset) { c.打ち消し合い += 1; if (!r.isFlat) c.うち同じ桁でない += 1; top('残りの最大', d.xenon + d.doppler + d.moderator); if (w(d.doppler) * w(d.moderator) < 0) c.ドップラーと減速材の向きが逆 += 1; }
    if (r.isSpeed) c.キセノンの速さ += 1;
    if (r.hasXenon && Math.abs(r.live) >= 1 && Math.sign(d.xenon) !== Math.sign(r.live)) c.区間と今の向きが逆 += 1;
    if (r.isSettled) { c.落ち着いている += 1; if (now.t > 60) c.初め ??= now.t; }
    if (r.isBack) { c.臨界に戻った += 1; if (now.fission < 3) { c.うち正になっただけ += 1; if (now.s.neutron < first.s.neutron) c.正だが核分裂は減った += 1; } if (now.p.total < 0) c.戻った後に負 += 1; }
    else if (now.s.scram && now.dropped >= 1 && now.t - now.s.scram.tick / 10 > 1800 && now.fission >= 3) c.戻っていないのに核分裂が残る += 1;
  } };
}
if (process.argv[1].endsWith('check-story.mjs')) {
  const [kind, a, b] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])], { c, ...sink } = counter();
  if (kind === 'random') {
    let seed = a * 7919; const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(R() * list.length)];
    for (let k = 0; k < b; k += 1) {
      const plant = plantOf((j) => { j.core.doppler = pick([-2.5, -2.5, 0, -5, -R() * 5]); j.core.moderator = pick([-20, -20, 0, -40, -R() * 40]); j.core.decayHeat = R() < 0.8; j.start.autoScram = R() < 0.6; j.start.power = pick([100, 100, 50, 10]); }, 10);
      const slow = slowOf(plant, pick([10, 800, 800, 2000])), acts = []; let t = 1, length = 10;
      const near = () => Math.max(1, Math.min(2000, Math.round(slow.boron + (R() - 0.5) * 12)));
      const one = teller(plant, slow, (s) => s.tick % (length * 10) === 0, { ...sink, told: (r) => { sink.told(r); length = pick([1, 60, 600, 600, 3600, 3600]); } });
      for (let i = 0; i < 6; i += 1) { const act = pick([() => goal(near()), () => goal(near()), () => goal(pick([1, 500, 2000])), () => set({ load: pick([0.5, 0.9, 0.98, 1, 1.05]) }), () => set({ rod: pick([0.18, 0.19, 0.2, 0.21, 0.3]) }), () => set({ pump: R() < 0.6 }), () => scram])(); acts.push([t, (s) => { one.act(); return act(s); }]); t += pick([60, 600, HOUR, 3 * HOUR, 6 * HOUR]); }
      run(plant, slow, acts, t + 20 * HOUR, 0, one.see);
      one.end();
    }
  } else {
    const back = kind === 'back', { boron, act, end } = back ? { boron: 800, act: scram, end: 40 * HOUR } : SAMPLES[kind], plant = plantOf(() => {}, 10), slow = slowOf(plant, boron), one = teller(plant, slow, (s) => s.tick % (a * 10) === 0, sink);
    const wrap = (f) => (s) => { one.act(); return f(s); };
    run(plant, slow, [[10, wrap(act)], ...(back ? [[20, wrap(goal(1))]] : [])], end, 0, one.see);
    one.end();
  }
  console.log(process.argv.slice(2).join(' '), JSON.stringify(c, (_, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(3)) : v)));
}
