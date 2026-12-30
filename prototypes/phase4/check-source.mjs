// 源の強さを変えたとき（設計書 8.2、付録 B.19 の 4A-10）。棒 42%
import { build, growth, run, tenfold } from './model.mjs';
for (const by of [0.5, 1, 2]) {
  const { plant: made, state: first } = build();
  const { kinetics } = made;
  const stronger = (step) => ({ ...step, supply: step.supply * by });
  const plant = { ...made, kinetics: { ...kinetics, source: kinetics.source * by, whole: stronger(kinetics.whole), half: stronger(kinetics.half) } };
  const times = (list) => list.map((value) => value * by);
  let state = { ...first, neutron: first.neutron * by, precursors: times(first.precursors), decay: times(first.decay) };
  const start = state.neutron;
  const told = [];
  for (const seconds of [300, 1200, 1800, 3600]) {
    state = run({ plant, state }, state.tick === 0 ? [[10, { rod: 0.42 }]] : [], seconds).state;
    told.push(`${seconds} 秒 ${(state.neutron / start).toPrecision(4)} 倍・10 倍まで ${tenfold(growth(plant, state)).toPrecision(4)} 秒`);
  }
  console.log(`源 ${by} 倍: ${told.join('  ')}`);
}
