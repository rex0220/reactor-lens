// でたらめな操作（設計書 8.12 の TST-18、付録 G.8）。使い方: … check-random.mjs 種 秒数
import { advanceTick, applyChange, build, pcm, randomOf, reached, rho } from './model.mjs';
const [seed, seconds] = [Number(process.argv[2]), Number(process.argv[3])];
const R = randomOf(seed * 7919);
const pick = (list) => list[Math.floor(R() * list.length)];
const until = Date.now() + seconds * 1000;
const ends = new Map();
const out = { runs: 0, hours: 0, bad: 0, top: -Infinity, back: 0, most: 0, twice: 0, reachedMost: 0, over: 0, skipped: 0, low: Infinity, after: -Infinity };
const gaps = [1, 10, 60, 300, 1200, 3600];
while (Date.now() < until) {
  out.runs += 1;
  const zero = R() < 0.25;
  const auto = R() < 0.6;
  const { plant, state: from, power } = build({ auto, changes: [['core.doppler', zero ? 0 : pick([-2.5, -5, -R() * 5, 0])], ['core.moderator', zero ? 0 : pick([-20, -40, -R() * 40, 0])], ['core.decayHeat', R() < 0.8]] });
  let state = from;
  let found = 0;
  let time = 1;
  const ops = [];
  for (let i = 0; i < 10; i += 1) {
    ops.push([time, pick([() => ({ rod: pick([0, 0.2, 0.36, 0.4, 0.42, 0.425, 0.43, 0.45, 0.5, 1]) }), () => ({ rod: R() }), () => ({ rod: pick([0.4, 0.42]) }), () => ({ load: pick([0, 0.01, 0.05, 0.1]) }), () => ({ pump: R() < 0.5 }), () => ({ pumpSpeed: pick([0.5, 0.8, 1.1]) }), () => (R() < 0.3 ? { scram: true } : { rod: 0.41 })])()]);
    time += pick(gaps);
  }
  const end = (time + 1200) * 200;
  let name = '終わりまで';
  while (state.tick < end) {
    while (ops.length > 0 && ops[0][0] * 200 <= state.tick) {
      const { scram, ...rest } = ops.shift()[1];
      state = applyChange(state, scram ? { scram } : state.scram ? Object.fromEntries(Object.entries(rest).filter(([key]) => key !== 'rod')) : rest);
    }
    const next = advanceTick(plant, state);
    if (typeof next === 'string') { name = `計算 ${next}`; break; }
    const before = state;
    state = next.state;
    const value = rho(plant, state);
    if (![state.neutron, state.fuel, state.water, state.pressure, value].every(Number.isFinite) || state.neutron <= 0) out.bad += 1;
    out.top = Math.max(out.top, value);
    out.most = Math.max(out.most, state.neutron);
    out.low = Math.min(out.low, state.neutron / power);
    if (reached(plant, before, state)) {
      found += 1;
      out.reachedMost = Math.max(out.reachedMost, state.neutron);
      if (before.rod === state.rod) out.over += 1; // 棒が動いていないのに、臨界に届いた
    }
    if (state.neutron >= 1e-4 && state.neutron < 1e-3 && rho(plant, before) < 0 && value >= 0) out.skipped += 1; // 0.01〜0.1% でまたいだ
    if (state.scram && state.tick - state.scram.tick > 600) out.after = Math.max(out.after, value);
    const last = next.events.find(({ kind }) => kind === 'range-end');
    if (last) { name = `端 ${last.reason}`; break; }
  }
  if (found > 1) out.twice += 1;
  if (name === '終わりまで' && state.scram) name = `スクラム ${state.scram.reason}`;
  out.hours += state.tick / 720000;
  ends.set(name, (ends.get(name) ?? 0) + 1);
}
console.log(JSON.stringify({ ...out, top: pcm(out.top), after: pcm(out.after), ends: [...ends] }));
