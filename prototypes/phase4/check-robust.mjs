// 12 個の値を ±20% 増減した組み合わせ（設計書 8.7 の TST-17、付録 G.7）。63 個おきの 66 通りを、いくつかの組に分けて動かす
// 使い方: … check-robust.mjs approach|cross|zero 組 組の数
import { build, growth, heatOf, pcm, rho, run, tenfold } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const [kind, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const cornerOf = (mask) => TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]);
const seen = {};
const see = (name, value) => {
  seen[name] ??= [Infinity, -Infinity];
  seen[name] = [Math.min(seen[name][0], value), Math.max(seen[name][1], value)];
};
for (let mask = 0, i = 0; mask < 4096; mask += 63, i += 1) {
  if (i % parts !== part) continue;
  const zero = kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [];
  const made = build({ changes: [...cornerOf(mask), ...zero] });
  const { plant, power } = made;
  const at = (seconds, then) => [seconds * 200, then];
  const times = (now) => now.neutron / power;
  if (kind === 'approach') {
    const marks = new Map([300, 600, 900].map((s, n) => at(s + 10, (now) => see(`倍率 ${n + 1}`, times(now)))));
    const { why } = run(made, [[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 910, (now) => void marks.get(now.tick)?.(now));
    see('途中で終わった', why === null ? 0 : 1);
  } else if (kind === 'zero') {
    const { why, state } = run(made, [[10, { rod: 0.42 }]], 5400);
    see('スクラムの時刻', state.tick / 200);
    see('25% のスクラムでない', why === 'scram power' ? 0 : 1);
  } else {
    let peak = [0, 0];
    let after = 0;
    let low = Infinity;
    let arrived = null; // 棒が着いた時点の反応度
    const marks = new Map([
      at(1200, (now) => { see('20 分の 10 倍', tenfold(growth(plant, now))); see('20 分の熱 %', now.neutron * 100); see('20 分の反応度', pcm(rho(plant, now))); see('20 分の反応度 ÷ 棒が着いた時点', rho(plant, now) / arrived); }),
      at(3600, (now) => { see('1 時間の核分裂 %', now.neutron * 100); see('1 時間の反応度', pcm(rho(plant, now))); see('燃料 +', now.fuel - plant.start.fuel); see('水 +', now.water - plant.start.water); see('そこまでの山 %', peak[0] * 100); see('山の時刻', peak[1]); }),
      at(5400, (now) => { see('負荷 5% の 30 分後 %', now.neutron * 100); see('負荷 5% の 30 分後の熱出力 %', (heatOf(plant, now).power / plant.rated.power) * 100); }),
      at(7200, (now) => see('負荷 10% の 30 分後 %', now.neutron * 100)),
    ]);
    const { why } = run(made, [[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]], 7200, (now) => {
      if (arrived === null && now.tick > 2000 && now.rod === now.controls.rod) arrived = rho(plant, now);
      if (now.tick <= 720000) { if (now.neutron > peak[0]) peak = [now.neutron, now.tick / 200]; } else { after = Math.max(after, now.neutron); low = Math.min(low, now.pressure); }
      marks.get(now.tick)?.(now);
    });
    see('負荷の後の山 %', after * 100);
    see('負荷の後の圧力の底 MPa', low / 1e6);
    see('途中で終わった', why === null ? 0 : 1);
  }
}
console.log(JSON.stringify(seen));
