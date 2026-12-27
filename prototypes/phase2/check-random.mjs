// でたらめな操作に、ホウ素の操作と、長い時間を混ぜる（TST-09）。使い方: … check-random.mjs 種 秒数
import { goal, HOUR, partsOf, plantOf, run, scram, set, slowOf } from './model.mjs';
let seed = Number(process.argv[2]) * 7919;
const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(R() * list.length)];
const until = Date.now() + Number(process.argv[3]) * 1000, ends = new Map(); let [runs, bad, top, back, hours, over] = [0, 0, -1e9, 0, 0, 0];
while (Date.now() < until) {
  runs += 1;
  const plant = plantOf((j) => { j.core.doppler = pick([-2.5, 0, -5, -R() * 5]); j.core.moderator = pick([-20, 0, -40, -R() * 40]); j.core.decayHeat = R() < 0.8; j.start.autoScram = R() < 0.6; j.start.power = pick([100, 100, 50, 10]); }, 10);
  const slow = slowOf(plant, pick([1, 10, 800, 2000])), acts = []; let t = 1;
  for (let i = 0; i < 8; i += 1) {
    acts.push([t, pick([() => goal(pick([1, 10, 500, 800, 2000])), () => goal(1), () => set({ load: pick([0, 0.5, 0.9, 1, 1.1]) }), () => set({ rod: pick([0, 0.1, 0.2, 0.3, 1]) }), () => set({ pump: R() < 0.5 }), () => scram, () => scram])()]);
    t += pick([10, 60, 600, HOUR, 6 * HOUR]);
  }
  let peak = 0;
  const { state, events } = run(plant, slow, acts, t + 20 * HOUR, 0, (s) => {
    const p = partsOf(plant, slow, s);
    if (![s.neutron, s.fuel, s.water, s.pressure, s.iodine, s.xenon, s.boron, p.total, p.out].every(Number.isFinite) || s.iodine < 0 || s.xenon < 0 || s.boron < 1 || s.boron > 2000) bad += 1;
    top = Math.max(top, p.total); over = Math.max(over, s.xenon);
    if (s.scram && s.tick - s.scram.tick > 6000) peak = Math.max(peak, s.neutron);
  });
  if (peak > 1e-3) back += 1;
  hours += state.tick / 10 / HOUR;
  const last = events.at(-1)?.[0] ?? 'なし', name = last.startsWith('end') || last.startsWith('計算') ? last : '終わりまで';
  ends.set(name, (ends.get(name) ?? 0) + 1);
}
console.log(`種 ${process.argv[2]}: ${runs} 件、${hours.toFixed(0)} 時間ぶん。おかしな値 ${bad}、反応度の最大 ${top.toFixed(1)} pcm、キセノンの最大 ${over.toFixed(2)}、止めた後に臨界へ戻った ${back} 件、終わり方 ${JSON.stringify([...ends])}`);
