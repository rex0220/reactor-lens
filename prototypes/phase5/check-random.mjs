// でたらめな操作（TST-23、付録 H.4）。使い方: … check-random.mjs 種 秒数 [night]
import { advanceTick, applyChange, build, goalOf, heatFlows, initialState, randomOf, signalOf } from './model.mjs';
const [seed, seconds, night] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4] === 'night'];
const R = randomOf(seed * 7919);
const pick = (list) => list[Math.floor(R() * list.length)];
const until = Date.now() + seconds * 1000;
const ends = new Map();
const out = { runs: 0, hours: 0, bad: 0, outside: 0, wrongWay: 0, stray: 0, limits: 0, twice: 0, usual: 0, total: 0, water: [Infinity, -Infinity], rate: 0, stuck: 0 };
const tps = night ? 20 : 200;
while (Date.now() < until) {
  out.runs += 1;
  const zero = R() < 0.25;
  const auto = R() < 0.6;
  const plant = build({ night, tps, auto, changes: [['core.doppler', zero ? 0 : -R() * 5], ['core.moderator', zero ? 0 : pick([-R() * 40, R() * 10 - 5])], ['core.decayHeat', R() < 0.8]] });
  let state = initialState(plant, R() < 0.7);
  let time = 1;
  const ops = [];
  for (let i = 0; i < 12; i += 1) {
    ops.push([time, pick([() => ({ rod: null }), () => ({ rod: null }), () => ({ rod: pick([0, 0.1, 0.2, 0.24, 1, R()]) }), () => ({ load: pick([0.15, 0.3, 0.5, 0.9, 1, 0.15 + R() * 0.85]) }), () => ({ load: pick([0.15, 1]) }), () => (R() < 0.3 ? { pump: R() < 0.5 } : { load: 1 }), () => ({ pumpSpeed: pick([0.5, 0.8, 1.1]) }), () => (night ? { boron: pick([0, 700, 740, 800, 860, 2000]) } : { load: 0.5 }), () => (R() < 0.15 ? { scram: true } : { rod: null })])()]);
    time += pick(night ? [10, 600, 3600, 14400, 36000] : [1, 10, 60, 300, 1200, 3600]);
  }
  const end = (time + 1200) * tps;
  let name = '終わりまで';
  while (state.tick < end) {
    while (ops.length > 0 && ops[0][0] * tps <= state.tick) {
      const { scram, ...rest } = ops.shift()[1];
      state = state.scram && 'rod' in rest ? state : scram ? { ...state, scram: state.scram ?? { reason: 'manual', tick: state.tick }, rodControl: { ...state.rodControl, way: 0 } } : applyChange(state, rest);
    }
    const before = state;
    const next = advanceTick(plant, state);
    if (typeof next === 'string') { name = `計算 ${next}`; break; }
    state = next.state;
    const { way, usual } = state.rodControl;
    if (![state.neutron, state.fuel, state.water, state.pressure, state.rod, usual].every(Number.isFinite) || state.neutron <= 0) out.bad += 1;
    if (state.rod < 0 || state.rod > 1) out.outside += 1;
    if (way !== 0 && (state.controls.rod !== null || state.scram)) out.stray += 1;
    if (way !== 0 && Math.sign(state.rod - before.rod) === -way) out.wrongWay += 1;
    const limit = next.events.filter(({ kind }) => kind === 'rod-limit');
    out.limits += limit.length;
    if (limit.length > 0 && (before.rod === state.rod || limit[0].tick < before.tick || limit[0].tick > state.tick)) out.twice += 1;
    out.rate = Math.max(out.rate, Math.abs(state.rod - before.rod) * tps);
    if (Math.abs(usual) > out.usual) out.usual = Math.abs(usual);
    if (!state.scram && state.controls.rod === null) out.total = Math.max(out.total, Math.abs(signalOf(plant, state).total));
    out.water = [Math.min(out.water[0], state.water - 273.15), Math.max(out.water[1], state.water - 273.15)];
    const last = next.events.find(({ kind }) => kind === 'range-end');
    if (last) { name = `端 ${last.reason}`; break; }
  }
  if (name === '終わりまで' && state.scram) name = `スクラム ${state.scram.reason}`;
  out.hours += state.tick / tps / 3600;
  ends.set(name, (ends.get(name) ?? 0) + 1);
}
console.log(JSON.stringify({ ...out, fastest: 72 / 228 / 60, ends: [...ends] }));
