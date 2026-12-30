// 臨界の手前で落ち着くまでの時間と、2 つの点から見込んだ臨界の位置（設計書 8.9、付録 G.3）
import { balanced, build, goalOf, growth, rho, run, tenfold } from './model.mjs';
const made = build();
const { plant, power } = made;
console.log('棒を着けてから、源と釣り合う量との差が 1% 未満・0.1% 未満になるまで（秒）と、そのときの 10 倍になるまでの時間');
for (const goal of [90, 80, 70, 60, 54, 50, 46, 44, 43.5, 43]) {
  let [arrived, one, tenth, rate] = [null, null, null, null];
  run(made, [[10, { rod: goal / 100 }]], 7200, (now) => {
    if (arrived === null && now.tick > 2000 && now.rod === now.controls.rod) arrived = now.tick; // 操作は 10 秒（2,000 刻み）
    if (arrived === null) return null;
    const off = 1 - now.neutron / balanced(plant, rho(plant, now));
    if (one === null && off < 0.01) { one = now.tick; rate = growth(plant, now); }
    if (tenth === null && off < 0.001) tenth = now.tick;
    return tenth === null ? null : '済';
  });
  const after = (tick) => (tick === null ? '−' : ((tick - arrived) / 200).toFixed(1));
  console.log(`棒 ${goal}%  1%: ${after(one)}  0.1%: ${after(tenth)}  10 倍: ${rate ? tenfold(rate).toFixed(0) : '−'}`);
}
const line = ([r1, m1], [r2, m2]) => r2 - ((r1 - r2) * (1 / m2)) / (1 / m1 - 1 / m2);
console.log('\n落ち着いた点（着いてから 5 分）からの見込み');
for (const stops of [[60, 54, 50], [60, 54, 50, 46, 44], [80, 60, 50, 45], [70, 60, 50], [50], [46]]) {
  let from = [100, 1];
  const told = [];
  const ops = stops.map((rod, i) => [10 + 300 * i, { rod: rod / 100 }]);
  const marks = new Map(ops.map(([at], i) => [(at + 300) * 200, stops[i]]));
  run(made, ops, 10 + 300 * stops.length, (now) => {
    const rod = marks.get(now.tick);
    if (rod === undefined) return null;
    const here = [rod, goalOf(plant, now) / power]; // 結ぶのは、源と釣り合う量どうし
    told.push(`${rod}% ${(now.neutron / power).toFixed(3)} 倍（釣り合う ${here[1].toFixed(3)}） → ${line(from, here).toFixed(1)}%（始めの点から ${line([100, 1], here).toFixed(1)}%）`);
    from = here;
    return null;
  });
  console.log(told.join('  '));
}

console.log('\n「臨界に近づける」の、段ごとの落ち着き方（1% 以内）と、棒が着いた直後の 10 倍までの時間');
{
  let [arrived, told] = [null, false];
  run(made, [[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 910, (now, before) => {
    if (before.rod !== now.rod && now.rod === now.controls.rod) {
      [arrived, told] = [now.tick, false];
      console.log(`棒 ${now.rod * 100}% 着いた ${(now.tick / 200).toFixed(1)} 秒  ${(now.neutron / power).toFixed(3)} 倍（向かう先 ${(balanced(plant, rho(plant, now)) / power).toFixed(3)}） 10 倍まで ${tenfold(growth(plant, now)).toFixed(0)} 秒`);
    }
    if (arrived !== null && !told && now.rod === now.controls.rod && Math.abs(now.neutron / balanced(plant, rho(plant, now)) - 1) < 0.01) {
      told = true;
      console.log(`  落ち着いた ${((now.tick - arrived) / 200).toFixed(1)} 秒後  ${(now.neutron / power).toFixed(3)} 倍`);
    }
    return null;
  });
}
const still = run(made, [], 6000).state;
console.log(`始めのまま 100 分: 核分裂の出力の動き ${(still.neutron / power - 1).toExponential(2)}、水 ${(still.water - plant.start.water).toExponential(2)} ℃`);
