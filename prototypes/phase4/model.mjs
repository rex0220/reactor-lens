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
/** いまの熱の差の合計が、そのまま 10 分続いたときに、源と釣り合う量が動く割合（設計書 8.4） */
export function drift(plant, state) {
  const { fuelCapacity, waterCapacity, steamSideCapacity } = plant.heat;
  const warming = (heatOf(plant, state).stores.reduce((sum, store) => sum + store, 0) * 600) / (fuelCapacity + waterCapacity + steamSideCapacity);
  return Math.abs(((plant.reactivity.doppler + plant.reactivity.moderator) * warming) / rho(plant, state));
}
/** 「落ち着いた」（設計書 8.4 の `isSettled`）。負荷も着いていて、どの熱の差も 0.5 MW より小さく、この先の 10 分で、釣り合う量が 0.1% より動かない */
export const isSettled = (plant, state) => isNearGoal(plant, state) && state.load === state.controls.load && heatOf(plant, state).stores.every((store) => Math.abs(store) < 0.5e6) && drift(plant, state) < 0.001;
/**
 * 中性子が、この先に通る量。遅い群から k 個を、いまのままとし、残りは中性子と釣り合ったとみなす。k = 0 は、源と釣り合う量。
 * 遅い群ほど、釣り合うまでに長くかかるので、速い群から順に釣り合っていくとみなしている（付録 G.3 の「通り過ぎる途中」）
 */
export function ahead(plant, state) {
  const { source, generationTime, delayedFraction } = plant.kinetics;
  let [supply, loss] = [source * generationTime, -rho(plant, state)];
  const levels = [supply / loss];
  DELAYED_GROUPS.slice(0, -1).forEach(({ share }, i) => {
    supply += share * delayedFraction * state.precursors[i];
    loss += share * delayedFraction;
    levels.push(supply / loss);
  });
  return levels;
}
/** この先に通る量が、どれも、いまの量から、釣り合う量の 1% 以内か */
export const isHeld = (plant, state) => {
  const goal = goalOf(plant, state);
  return goal !== null && ahead(plant, state).every((level) => Math.abs(level - state.neutron) < 0.01 * goal);
};
/** 1 刻み先まで進めて求めた、核分裂の出力の増える速さ（1/s） */
export function growth(plant, state) {
  const next = advanceTick(plant, state);
  return typeof next === 'string' ? null : Math.log(next.state.neutron / state.neutron) / plant.tickSeconds;
}
export const tenfold = (rate) => Math.LN10 / rate;

/** 「臨界に届いた」の決まり。`level`（定格の 0.01%）より小さい出力から、反応度が負から 0 以上に変わった。出力は、刻みの初めで見る */
export const reached = (plant, before, after, level = 1e-4) => rho(plant, before) < 0 && rho(plant, after) >= 0 && before.neutron < level;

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
