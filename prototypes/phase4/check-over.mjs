// 自動スクラムを切って棒を抜いたときの、出力の最大と、範囲の端から行き過ぎた量（設計書 8.6、付録 G.8）
// 使い方: … check-over.mjs ドップラーの係数
import { boilingMargin, build, pcm, rho, run } from './model.mjs';
const { PWR } = await import(new URL('../../src/engine/pwr.ts', import.meta.url));
const { PRESSURE_LIMIT, VOLUME_LIMIT } = await import(new URL('../../src/engine/constants.ts', import.meta.url));
const { waterVolume, steamVolume } = await import(new URL('../../src/engine/pressurizer.ts', import.meta.url));
const doppler = Number(process.argv[2]);
const most = { neutron: 0, precursors: 0, decay: 0, prompt: 0, boiling: 0, pressure: 0, fuel: 0, volume: 0, rejected: 0 };
const ends = {};
const see = (name, value) => { most[name] = Math.max(most[name], value); };
for (const moderator of [0, -1, -5, -10, -20, -40]) for (const decay of [true, false]) for (const ops of [
  [[10, { rod: 0 }]],
  [[10, { rod: 0.2 }]],
  [[10, { rod: 0.36 }]],
  [[10, { rod: 0.42 }], [130, { rod: 0, load: 0.1 }]],
  [[10, { rod: 0.45 }], [120, { load: 0.05 }], [170, { rod: 0 }]],
  [[10, { rod: 0 }], [60, { pump: false }]],
  [[10, { rod: 0 }], [125, { pump: false }]],
  [[10, { rod: 0, pumpSpeed: 0.5 }]],
]) {
  const made = build({ auto: false, changes: [['core.doppler', doppler], ['core.moderator', moderator], ['core.decayHeat', decay]] });
  const { plant } = made;
  const { state, why } = run(made, ops, 1500, (now) => {
    if (now.neutron < 1) return;
    see('neutron', now.neutron);
    see('precursors', Math.max(...now.precursors));
    if (decay) see('decay', Math.max(...now.decay));
  });
  ends[why ?? '終わりまで'] = (ends[why ?? '終わりまで'] ?? 0) + 1;
  see('prompt', pcm(rho(plant, state)) - 650);
  see('boiling', -boilingMargin(plant, state));
  see('pressure', (state.pressure - PRESSURE_LIMIT) / 1e6);
  see('fuel', state.fuel - plant.fuelLimit);
  see('volume', VOLUME_LIMIT - Math.min(waterVolume(plant, state.water), steamVolume(plant, state.water)));
  if (!PWR.restorer.isWithinReach(plant, Object.freeze(state)) || state.neutron > 10) most.rejected += 1;
}
console.log(`ドップラー ${doppler}`, JSON.stringify(ends), JSON.stringify(most, (_, value) => (typeof value === 'number' ? Number(value.toPrecision(4)) : value)));
