// Phase 5（制御棒の自動の調整）の試作（使い捨て）。製品の 1 刻みの計算（src/engine/tick.ts）を写し、制御棒の動かし方だけを足す。
// 使い方: node --import ./prototypes/phase1/hooks.mjs prototypes/phase5/check-….mjs
import { readFileSync } from 'node:fs';

const engine = (name) => import(new URL(`../../src/engine/${name}.ts`, import.meta.url));
const { compilePlant } = await engine('definition/compile');
const { TURBINE_TRIP_RATE, NO_LOAD_TEMPERATURE } = await engine('constants');
const { advanceDecay, advanceNeutrons, decayHeat, reactivityParts, thermalPower, totalReactivity } = await engine('kinetics');
const { advancePressure } = await engine('pressurizer');
const { advanceSlow, slowReactivity } = await engine('slow');
const { boilingMargin, currentReactivity, firstTrip, initialState: started, rangeEnd } = await engine('state');
const { heatFlows, moveThermal, pumpHead, thermalRates } = await engine('thermal');
const { toward } = await engine('tick');
export { boilingMargin, currentReactivity, heatFlows, rangeEnd, thermalPower, totalReactivity };

/** 決めた値（設計書 9.2）。温度は ℃、食い違いは定格の %、速さは 1 分に動く歩数 */
export const ITEMS = { start: 0.83, stop: 0.56, slowTo: 1.67, fastFrom: 2.78, slowest: 8, fastest: 72, gain: 0.17, gainOver: 0.83, knee: 1, floor: 50, lag: 40 };
const JSONS = Object.fromEntries(['load-drop-1', 'xenon-day-1'].map((name) => [name, readFileSync(new URL(`../../src/samples/${name}.json`, import.meta.url), 'utf8')]));

/** `night` なら、キセノンとホウ素を計算し、負荷は 1 分に 5%。`changes` は [組.項目, 値] の並び */
export function build({ night = false, changes = [], tps = 200, items = {}, auto = true, edit = (plant) => plant } = {}) {
  const json = JSON.parse(JSONS[night ? 'xenon-day-1' : 'load-drop-1']);
  json.schedule = [];
  json.start.autoScram = auto;
  for (const [path, value] of changes) {
    const [group, name] = path.split('.');
    json[group][name] = value;
  }
  const made = compilePlant(json, tps);
  const it = { ...ITEMS, ...items };
  const rodControl = {
    noLoad: NO_LOAD_TEMPERATURE,
    slope: made.rated.water - NO_LOAD_TEMPERATURE,
    ...it,
    gain: it.gain * 100, // 食い違いを、定格を 1 とする比で受け取る
    gainOver: it.gainOver * 100,
    knee: it.knee / 100,
    floor: it.floor / 100,
    slowRate: (made.reactivity.rodRate * it.slowest) / it.fastest,
    keep: Math.exp(-made.tickSeconds / it.lag),
  };
  return edit({ ...made, secondary: night ? { ...made.secondary, loadRate: 5 / 100 / 60 } : made.secondary, rodControl });
}
/** 始めの状態。制御棒は、自動の調整にまかせる（`controls.rod` が `null`） */
export function initialState(plant, isAuto = true) {
  const first = started(plant);
  return { ...first, rodControl: { usual: 0, way: 0 }, controls: { ...first.controls, rod: isAuto ? null : first.rod } };
}
/** 操作を入れる。時間は進まない。手で棒を動かしたときと、スクラムしたときは、動かしている向きを 0 に戻す（5A-04） */
export function applyChange(state, { scram, rod, ...others }) {
  const moved = rod === undefined || state.scram ? {} : { rod };
  const isStopped = scram || typeof moved.rod === 'number';
  return { ...state, scram: state.scram ?? (scram ? { reason: 'manual', tick: state.tick } : null), controls: { ...state.controls, ...others, ...moved }, rodControl: isStopped ? { ...state.rodControl, way: 0 } : state.rodControl };
}

export const goalOf = ({ rodControl: { noLoad, slope } }, load) => noLoad + slope * load;
/** 動かす向きと速さを決める値（K）。正なら入れる。`error` は、水の温度 − 目標、`lead` は、食い違いが変わった分を温度に直したもの */
export function signalOf(plant, { water, load, neutron, rodControl: { usual } }) {
  const { gain, gainOver, knee, floor } = plant.rodControl;
  const excess = neutron - load - usual; // 出力が、負荷より多くなった分
  const size = Math.abs(excess);
  const lead = (Math.sign(excess) * (size <= knee ? gain * size : gain * knee + gainOver * (size - knee))) / Math.min(1, Math.max(floor, load));
  const error = water - goalOf(plant, load);
  return { error, lead, total: error + lead };
}
/** 入れるなら 1、抜くなら −1、動かさなければ 0。動いている向きだけ、止まる境（0.56 ℃）まで続ける */
export function wayOf({ rodControl: { start, stop } }, total, way) {
  if (total >= start || (way > 0 && total >= stop)) return 1;
  return total <= -start || (way < 0 && total <= -stop) ? -1 : 0;
}
/** 動かす速さ（1/s）。向きによらない */
export function rateOf({ reactivity: { rodRate }, rodControl: { slowTo, fastFrom, slowRate } }, total) {
  const share = (Math.abs(total) - slowTo) / (fastFrom - slowTo);
  return slowRate + (rodRate - slowRate) * Math.min(1, Math.max(0, share));
}

/** 1 刻み。src/engine/tick.ts と違うのは、`rodAt`・`rodControl`・できごと `rod-limit` だけ */
export function advanceTick(plant, state) {
  const { kinetics, rated, tickSeconds, rodControl: control } = plant;
  const { controls, scram } = state;
  const isAuto = controls.rod === null && !scram;
  const { total } = signalOf(plant, state);
  const way = isAuto ? wayOf(plant, total, state.rodControl.way) : 0;
  const auto = way === 0 ? 0 : way * rateOf(plant, total) * tickSeconds;
  const rodReach = plant.reactivity.rodRate * tickSeconds;
  const rodAt = (share) => (scram ? state.rod : isAuto ? (way === 0 ? state.rod : Math.min(1, Math.max(0, state.rod + auto * share))) : toward(state.rod, controls.rod, rodReach * share));
  const dropped = scram && (state.tick - scram.tick) * tickSeconds;
  const loadGoal = scram ? 0 : controls.load;
  const loadReach = (scram ? TURBINE_TRIP_RATE : plant.secondary.loadRate) * tickSeconds;
  const slowly = slowReactivity(plant, state.slow);
  const reactivityAt = (share, { fuel, water }) => totalReactivity(reactivityParts(plant, rodAt(share), dropped === null ? null : dropped + share * tickSeconds, fuel, water, slowly));
  const head = pumpHead(plant, controls.pump, controls.pumpSpeed);
  const rates = thermalRates(plant, state, heatFlows(plant, state, state.load), rated.power * thermalPower(kinetics, state.neutron, state.decay), head);
  const middle = moveThermal(state, rates, tickSeconds / 2);
  const neutrons = advanceNeutrons(kinetics, state, reactivityAt(0.5, middle), reactivityAt(1, moveThermal(state, rates, tickSeconds)));
  if (!neutrons) return 'neutron';
  const decay = advanceDecay(kinetics, state.decay, neutrons.mean);
  const fissionPower = rated.power * kinetics.promptShare * neutrons.mean;
  const decayPower = (rated.power * (decayHeat(kinetics, state.decay) + decayHeat(kinetics, decay))) / 2;
  const flows = heatFlows(plant, middle, toward(state.load, loadGoal, loadReach / 2));
  const { fuel, water, steamSide, flow } = moveThermal(state, thermalRates(plant, middle, flows, fissionPower + decayPower, head), tickSeconds);
  const { pressure, boilingPressure, reliefOpen, switchedAt } = advancePressure(plant, state, state.water, water, controls.pump);
  if (!(Number.isFinite(fuel + water + steamSide + flow + pressure) && flow > 0 && pressure > 0)) return 'not-finite';
  const slow = plant.slow && state.slow && controls.boron !== null ? advanceSlow(plant.slow, tickSeconds, state.slow, neutrons.mean, controls.boron) : null;
  const trip = controls.autoScram && !scram ? firstTrip(plant, state, { neutron: neutrons.neutron, pressure, flow }) : null;
  const load = toward(state.load, loadGoal, loadReach);
  const mismatch = state.neutron - state.load;
  const next = {
    type: 'pwr', tick: state.tick + 1, neutron: neutrons.neutron, precursors: neutrons.precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen,
    rod: rodAt(trip ? trip.at : 1), load,
    scram: trip ? { reason: trip.reason, tick: state.tick + trip.at } : scram,
    slow: slow && slow.slow, applied: state.applied, controls,
    rodControl: { usual: mismatch + (state.rodControl.usual - mismatch) * control.keep, way: trip ? 0 : way },
  };
  const events = [];
  const arrived = !scram && !isAuto && state.rod !== controls.rod && next.rod === controls.rod;
  if (arrived) events.push({ kind: 'rod-arrived', tick: next.tick });
  if (slow && slow.arrivedAt !== null) events.push({ kind: 'boron-arrived', tick: state.tick + slow.arrivedAt });
  if (switchedAt !== null) events.push({ kind: reliefOpen ? 'relief-open' : 'relief-close', tick: state.tick + switchedAt });
  // 自動の調整が、端まで動かした。手で端に置いたときと、端に着いたままの間は、出さない
  if (way !== 0 && next.rod !== state.rod && (next.rod === 0 || next.rod === 1)) events.push({ kind: 'rod-limit', tick: state.tick + Math.max(0, Math.min(trip ? trip.at : 1, (next.rod - state.rod) / auto)), end: next.rod === 0 ? 'out' : 'in' }); // 丸めで、刻みの外に出さない（5A-05）
  if (trip) events.push({ kind: 'scram', tick: state.tick + trip.at, reason: trip.reason });
  const end = rangeEnd(plant, next);
  if (end) events.push({ kind: 'range-end', tick: next.tick, reason: end });
  return { state: next, events };
}

export const HOUR = 3600;
/** 2 つの実験の、予定の操作 */
export const DROP = [[10, { load: 0.9 }]];
export const nightOps = ({ low = 0.5, back = 8 * HOUR, boron = null } = {}) => [[10, { load: low }], ...(boron === null ? [] : [[3 * HOUR, { boron }]]), [back, { load: 1 }]];

/** `ops` は [秒, 操作] の並び。`see(次の状態, 前の状態, できごと)` を、刻みごとに呼ぶ。範囲の端で止める */
export function run(plant, ops, seconds, see = () => {}, from = initialState(plant)) {
  let state = from;
  const queue = [...ops];
  const end = Math.round(seconds * plant.ticksPerSecond);
  const events = [];
  while (state.tick < end) {
    while (queue.length > 0 && Math.round(queue[0][0] * plant.ticksPerSecond) <= state.tick) state = applyChange(state, queue.shift()[1]);
    const next = advanceTick(plant, state);
    if (typeof next === 'string') return { state, events, why: next };
    const before = state;
    state = next.state;
    for (const event of next.events) events.push({ ...event, at: event.tick / plant.ticksPerSecond });
    see(state, before, next.events);
    if (next.events.some(({ kind }) => kind === 'range-end')) return { state, events, why: 'range-end' };
  }
  return { state, events, why: null };
}
export const celsius = (kelvins) => kelvins - 273.15;
export const eventText = ({ kind, at, end = '', reason = '' }) => `${kind}${end || reason ? `(${end || reason})` : ''}@${at.toFixed(2)}`;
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
