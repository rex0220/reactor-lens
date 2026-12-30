// Phase 4（起動）の試作（使い捨て）。止まっている加圧水型を、製品の 1 刻みの計算（src/engine/tick.ts）で動かす。
// 設計書 8.4 の形にするため、製品の原子炉のうち、反応度の 0 の位置・源・スクラムの効き目・出力の条件・始めの状態だけを差し替える。
// 使い方: node --import ./prototypes/phase1/hooks.mjs prototypes/phase4/check-….mjs
import { readFileSync } from 'node:fs';

const engine = (name) => import(new URL(`../../src/engine/${name}.ts`, import.meta.url));
const { compilePlant } = await engine('definition/compile');
const { PWR_SHAPE } = await engine('definition/ranges');
export const { NEUTRON_SOURCE, rodShare, DELAYED_GROUPS } = await engine('constants');
export const { totalReactivity, thermalPower } = await engine('kinetics');
export const { initialState, applyChange, currentReactivity, rangeEnd, boilingMargin } = await engine('state');
export const { advanceTick } = await engine('tick');
const { heatFlows } = await engine('thermal');

const JSON_TEXT = readFileSync(new URL('../../src/samples/steady-1.json', import.meta.url), 'utf8');
/** 決めた値（設計書 8.2）: 臨界になる棒の位置（%）、スクラムで、臨界から数えて入る反応度（pcm）、起動のときの出力の条件 */
export const CRITICAL = 42.6;
export const SCRAM_WORTH = 3302;
export const STARTUP_TRIP = 0.25;

/** 画面とテストで増減する 12 個の値の、名前と範囲（TST-03） */
export const VARIED = PWR_SHAPE.groups.flatMap(([group, ranges]) => (group === 'start' ? [] : Object.entries(ranges).filter(([name, { min, max }]) => min !== max && name !== 'fuelLimit').map(([name, { min, max }]) => ({ group, name, min, max }))));

/** 止まっている原子炉。`changes` は [組.項目, 値] の並び */
export function build({ changes = [], tps = 200, auto = true, trip = STARTUP_TRIP } = {}) {
  const json = JSON.parse(JSON_TEXT);
  for (const [path, value] of changes) {
    const [group, name] = path.split('.');
    json[group][name] = value;
  }
  json.start.autoScram = auto;
  const worth = json.rods.worth / 1e5;
  const critical = CRITICAL / 100;
  const under = worth * (rodShare(critical) - rodShare(1)); // 始めの反応度。棒は全部入っている
  const power = (NEUTRON_SOURCE * json.core.generationTime * 1e-6) / -under;
  const made = compilePlant({ ...json, start: { ...json.start, power: power * 100 } }, tps);
  const plant = {
    ...made,
    kinetics: { ...made.kinetics, sourceBalance: 0 },
    reactivity: { ...made.reactivity, scramWorth: SCRAM_WORTH / 1e5 },
    trips: { ...made.trips, power: trip },
    start: { ...made.start, power, rod: critical }, // `rod` は、反応度を 0 とする位置
  };
  const first = initialState(plant);
  return { plant, power, under, state: { ...first, rod: 1, load: 0, controls: { ...first.controls, rod: 1, load: 0 } } };
}

export const rho = (plant, state) => totalReactivity(currentReactivity(plant, state));
export const pcm = (value) => value * 1e5;
/** 源と釣り合う、核分裂の出力（PHY-26）。臨界の手前だけ */
export const balanced = ({ kinetics }, reactivity) => (kinetics.source * kinetics.generationTime) / -reactivity;
/** 源と釣り合う量（`goal`）。臨界の手前で、出力も釣り合う量も 0.01% より小さいときだけ */
export function goalOf(plant, state) {
  const reactivity = rho(plant, state);
  if (!(reactivity < 0) || state.neutron >= 1e-4) return null;
  const goal = balanced(plant, reactivity);
  return goal >= 1e-4 ? null : goal;
}
/** 熱と、熱のたまる所の、入る熱と出る熱の差（W） */
export function heatOf(plant, state) {
  const flows = heatFlows(plant, state, state.load);
  const power = plant.rated.power * thermalPower(plant.kinetics, state.neutron, state.decay);
  return { power, ...flows, stores: [power - flows.fuelToWater, flows.fuelToWater - flows.waterToSteam, flows.waterToSteam - flows.turbine - flows.dump] };
}
/** 源と釣り合う量の 1% 以内か（棒が着いていて、スクラムしていない）。Codex のレビューの前の「落ち着いた」 */
export const isNearGoal = (plant, state) => {
  const goal = goalOf(plant, state);
  return state.scram === null && state.rod === state.controls.rod && goal !== null && Math.abs(state.neutron - goal) < 0.01 * goal;
};
/** 「落ち着いた」（設計書 8.4 の `isSettled`）。負荷も着いていて、どの熱の差も 0.5 MW より小さい */
export const isSettled = (plant, state) => isNearGoal(plant, state) && state.load === state.controls.load && heatOf(plant, state).stores.every((store) => Math.abs(store) < 0.5e6);
/** 1 刻み先まで進めて求めた、核分裂の出力の増える速さ（1/s） */
export function growth(plant, state) {
  const next = advanceTick(plant, state);
  return typeof next === 'string' ? null : Math.log(next.state.neutron / state.neutron) / plant.tickSeconds;
}
export const tenfold = (rate) => Math.LN10 / rate;

/** 「臨界に届いた」の決まり。`level`（定格の 0.01%）より小さい出力で、反応度が負から 0 以上に変わった */
export const reached = (plant, before, after, level = 1e-4) => rho(plant, before) < 0 && rho(plant, after) >= 0 && after.neutron < level;

/** `ops` は [秒, 操作] の並び。`see(次の状態, 前の状態, できごと)` が値を返せば、そこで止める。スクラムと範囲の端でも止める（`through` なら、スクラムでは止めない） */
export function run({ plant, state: from }, ops, seconds, see = () => null, through = false) {
  let state = from;
  const queue = [...ops];
  const end = Math.round(seconds * plant.ticksPerSecond);
  while (state.tick < end) {
    while (queue.length > 0 && queue[0][0] * plant.ticksPerSecond <= state.tick) state = applyChange(state, queue.shift()[1]);
    const next = advanceTick(plant, state);
    if (typeof next === 'string') return { state, why: next };
    const before = state;
    state = next.state;
    const why = see(state, before, next.events);
    if (why) return { state, why };
    const major = next.events.find(({ kind }) => kind === 'range-end' || (kind === 'scram' && !through));
    if (major) return { state, why: `${major.kind} ${major.reason}` };
  }
  return { state, why: null };
}

/** 種から、いつも同じ並びの乱数（0 以上 1 未満） */
export function randomOf(seed) {
  let now = seed >>> 0;
  return () => {
    now = (now + 0x6d2b79f5) >>> 0;
    let t = Math.imul(now ^ (now >>> 15), 1 | now);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 逆時間方程式を解いて、反応度から増える速さ（1/s）を求める。0 より大きい反応度だけ */
export function inhour({ kinetics: { delayedFraction, generationTime } }, reactivity) {
  let [low, high] = [0, 1000];
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    const value = middle * generationTime + DELAYED_GROUPS.reduce((sum, { share, decay }) => sum + (share * delayedFraction * middle) / (middle + decay), 0);
    if (value < reactivity) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
