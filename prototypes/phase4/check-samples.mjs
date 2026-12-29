// 2 つの実験の結末（設計書 8.7、付録 G.1）
import { boilingMargin, build, growth, inhour, pcm, reached, rho, run, tenfold, thermalPower } from './model.mjs';

const show = (plant, start, state) => {
  const rate = growth(plant, state);
  const { doppler, moderator } = { doppler: plant.reactivity.doppler * (state.fuel - plant.start.fuel), moderator: plant.reactivity.moderator * (state.water - plant.start.water) };
  return [
    `${(state.tick / plant.ticksPerSecond).toFixed(0)} 秒`, `棒 ${(state.rod * 100).toFixed(1)}`, `核分裂 ${(state.neutron * 100).toPrecision(3)}%`, `熱 ${(thermalPower(plant.kinetics, state.neutron, state.decay) * 100).toPrecision(3)}%`, `${(state.neutron / start).toPrecision(4)} 倍`,
    `反応度 ${pcm(rho(plant, state)).toFixed(2)}（ド ${pcm(doppler).toFixed(1)} 減 ${pcm(moderator).toFixed(1)}）`, `10 倍 ${rate > 1e-9 ? tenfold(rate).toFixed(0) : '−'} 秒`, `燃 +${(state.fuel - plant.start.fuel).toFixed(2)} 水 +${(state.water - plant.start.water).toFixed(2)} ${(state.pressure / 1e6).toFixed(3)} MPa 余裕 ${boilingMargin(plant, state).toFixed(1)}`,
  ].join('  ');
};
const trace = (name, options, ops, seconds, times) => {
  const made = build(options);
  const { plant, power, under, state } = made;
  console.log(`\n■ ${name}  始め ${(power * 100).toPrecision(4)}%（${(power * 3e9).toFixed(2)} W） ${pcm(under).toFixed(1)} pcm`);
  console.log(show(plant, power, state));
  let peak = 0;
  const marks = new Set(times.map((t) => t * plant.ticksPerSecond));
  const result = run(made, ops, seconds, (now, before, events) => {
    peak = Math.max(peak, now.neutron);
    if (reached(plant, before, now)) console.log(`  臨界に届いた ${(now.tick / plant.ticksPerSecond).toFixed(2)} 秒  棒 ${(now.rod * 100).toFixed(2)}`);
    for (const { kind, tick } of events) if (kind === 'rod-arrived') console.log(`  棒が着いた ${(tick / plant.ticksPerSecond).toFixed(2)} 秒`);
    if (marks.has(now.tick)) console.log(show(plant, power, now));
  });
  console.log(`  終わり: ${result.why ?? '時間切れ'} ${(result.state.tick / plant.ticksPerSecond).toFixed(2)} 秒  出力の山 ${(peak * 100).toPrecision(3)}%`);
  return result;
};
trace('臨界に近づける', {}, [[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 1500, [86, 120, 180, 240, 310, 325, 360, 420, 480, 540, 610, 620, 660, 720, 780, 840, 910, 1210, 1500]);
trace('臨界を越える', {}, [[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]], 9000, [120, 180, 300, 600, 1200, 1800, 2400, 3000, 3600, 3660, 4200, 5400, 5460, 6000, 7200, 9000]);
trace('係数がどちらも 0', { changes: [['core.doppler', 0], ['core.moderator', 0]] }, [[10, { rod: 0.42 }]], 5400, []);
const { plant } = build();
for (const rho of [20, 45, 100, 200]) console.log(`+${rho} pcm: 逆時間方程式で 10 倍まで ${tenfold(inhour(plant, rho / 1e5)).toFixed(1)} 秒`);
