// Phase 2 の試作（設計書 6 章、付録 E）。製品のエンジンの部品を使い、1 刻みの計算に、ヨウ素・キセノン・ホウ素を足す。使い捨て。
// 使い方: node --import ../phase1/hooks.mjs check-….mjs
import { parsePlant, inspect, initialState } from '../../src/engine/index.ts';
import { rodShare } from '../../src/engine/constants.ts';
import { compilePlant } from '../../src/engine/definition/compile.ts';
import { advanceDecay, advanceNeutrons, decayHeat, reactivityParts, thermalPower } from '../../src/engine/kinetics.ts';
import { advancePressure } from '../../src/engine/pressurizer.ts';
import { firstTrip, rangeEnd } from '../../src/engine/state.ts';
import { heatFlows, moveThermal, pumpHead, thermalRates } from '../../src/engine/thermal.ts';
import { TURBINE_TRIP_RATE } from '../../src/engine/constants.ts';
import { SAMPLES } from '../../src/samples/index.ts';

export const HOUR = 3600;
/** 製品のエンジンが、キセノンとホウ素の分も受け取るようになったので、ここでは 0 を渡す（2026-12-28、実装の 1） */
const NONE = { xenon: 0, boron: 0 };
/** 値。効き目は pcm、半減期は時間、割合は核分裂 1 回あたり。ホウ素は ppm と、1 時間に入れ替わる水の割合 */
export const VALUES = { worth: 2850, iodineHalfLife: 6.6, xenonHalfLife: 9.1, iodineYield: 5.9, xenonYield: 0.3, burnup: 3.3, boronWorth: -8, dilution: 0.12, boration: 0.03, acid: 7000 };

/** 刻みごとの係数にする */
export function slowOf(plant, boron, values = {}) {
  const v = { ...VALUES, ...values };
  const [lamI, lamX] = [Math.LN2 / v.iodineHalfLife / HOUR, Math.LN2 / v.xenonHalfLife / HOUR];
  const burn = v.burnup * lamX;
  const dt = plant.tickSeconds;
  const equilibrium = (n) => ((lamX + burn) * n) / (lamX + burn * n);
  return { worth: v.worth / 1e5, lamI, lamX, burn, gain: lamX + burn, shareI: v.iodineYield / (v.iodineYield + v.xenonYield), keepI: Math.exp(-lamI * dt),
    boronWorth: v.boronWorth / 1e5, boron, keepDown: Math.exp((-v.dilution / HOUR) * dt), keepUp: Math.exp((-v.boration / HOUR) * dt), acid: v.acid, start: equilibrium(plant.start.power), equilibrium };
}
export function plantOf(change = () => {}, tps = 200) {
  const json = structuredClone(SAMPLES['steady-1']);
  change(json);
  const result = parsePlant(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return tps === 200 ? result.plant : compilePlant(result.plant.definition, tps);
}
export const startOf = (plant, slow) => ({ ...initialState(plant), iodine: plant.start.power, xenon: slow.start, boron: slow.boron, boronGoal: slow.boron });

export const slowReactivity = (slow, s) => ({ xenon: -slow.worth * (s.xenon - slow.start), boron: slow.boronWorth * (s.boron - slow.boron) });
/** 5 つの内訳と合計、棒を全部抜いたときの反応度（pcm） */
export function partsOf(plant, slow, s) {
  const dropping = s.scram && (s.tick - s.scram.tick) * plant.tickSeconds;
  const p = { ...reactivityParts(plant, s.rod, dropping, s.fuel, s.water, NONE), ...slowReactivity(slow, s) };
  const rest = p.doppler + p.moderator + p.xenon + p.boron;
  return { ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v * 1e5])), total: (rest + p.rods) * 1e5, out: (rest + plant.reactivity.rodWorth * rodShare(plant.start.rod)) * 1e5 };
}
const outOf = (plant, slow, s) => {
  const { reactivity: r, start } = plant;
  return r.doppler * (s.fuel - start.fuel) + r.moderator * (s.water - start.water) - slow.worth * (s.xenon - slow.start) + slow.boronWorth * (s.boron - slow.boron) + r.rodWorth * rodShare(start.rod);
};
/** 「即発臨界」のほかの端だけを見るための写し。製品の `rangeEnd` は、キセノンとホウ素を足さないので、そのままでは、濃くしたときに誤って届いたことになる */
const copies = new WeakMap();
const withoutPrompt = (plant) => copies.get(plant) ?? (copies.set(plant, { ...plant, kinetics: { ...plant.kinetics, delayedFraction: Infinity } }), copies.get(plant));
const toward = (value, target, reach) => (Math.abs(target - value) <= reach * (1 + 1e-6) ? target : value < target ? value + reach : value - reach);

/** 1 刻み。`tick.ts` の写しに、ゆっくり変わる 3 つの量を足した。反応度には、刻みの初めの値を使う */
export function advance(plant, slow, state) {
  const { kinetics, rated, tickSeconds: dt } = plant;
  const { controls, scram } = state;
  const rodReach = plant.reactivity.rodRate * dt;
  const rodAt = (x) => (scram ? state.rod : toward(state.rod, controls.rod, rodReach * x));
  const dropped = scram && (state.tick - scram.tick) * dt;
  const loadGoal = scram ? 0 : controls.load;
  const loadReach = (scram ? TURBINE_TRIP_RATE : plant.secondary.loadRate) * dt;
  const { xenon: poison, boron: acid } = slowReactivity(slow, state);
  const rho = (x, { fuel, water }) => { const p = reactivityParts(plant, rodAt(x), dropped === null ? null : dropped + x * dt, fuel, water, NONE); return p.rods + p.doppler + p.moderator + poison + acid; };
  const head = pumpHead(plant, controls.pump, controls.pumpSpeed);
  const rates = thermalRates(plant, state, heatFlows(plant, state, state.load), rated.power * thermalPower(kinetics, state.neutron, state.decay), head);
  const middle = moveThermal(state, rates, dt / 2);
  const neutrons = advanceNeutrons(kinetics, state, rho(0.5, middle), rho(1, moveThermal(state, rates, dt)));
  if (!neutrons) return 'neutron';
  const n = neutrons.mean;
  const decay = advanceDecay(kinetics, state.decay, n);
  const power = rated.power * (kinetics.promptShare * n + (decayHeat(kinetics, state.decay) + decayHeat(kinetics, decay)) / 2);
  const flows = heatFlows(plant, middle, toward(state.load, loadGoal, loadReach / 2));
  const { fuel, water, steamSide, flow } = moveThermal(state, thermalRates(plant, middle, flows, power, head), dt);
  const { pressure, boilingPressure, reliefOpen, switchedAt } = advancePressure(plant, state, state.water, water, controls.pump);
  if (!(Number.isFinite(fuel + water + steamSide + flow + pressure) && flow > 0 && pressure > 0)) return 'not-finite';
  const trip = controls.autoScram && !scram ? firstTrip(plant, state, { neutron: neutrons.neutron, pressure, flow }) : null;

  // ヨウ素は崩壊熱の群と同じ式。キセノンは、刻みの間のヨウ素の平均と、出力の平均で、2 次の精度まで
  const iodine = n + (state.iodine - n) * slow.keepI;
  const loss = slow.lamX + slow.burn * n;
  const made = slow.gain * ((slow.shareI * (state.iodine + iodine)) / 2 + (1 - slow.shareI) * n);
  const xenon = state.xenon + (made - loss * state.xenon) * dt * (1 - (loss * dt) / 2);
  const down = state.boronGoal < state.boron, moved = state.boronGoal === state.boron ? state.boron : down ? state.boron * slow.keepDown : slow.acid - (slow.acid - state.boron) * slow.keepUp;
  const boronArrives = state.boronGoal !== state.boron && (down ? moved <= state.boronGoal : moved >= state.boronGoal);
  const boron = boronArrives ? state.boronGoal : moved;

  const next = { tick: state.tick + 1, neutron: neutrons.neutron, precursors: neutrons.precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen,
    rod: rodAt(trip ? trip.at : 1), load: toward(state.load, loadGoal, loadReach), scram: trip ? { reason: trip.reason, tick: state.tick + trip.at } : scram, applied: state.applied, controls, iodine, xenon, boron, boronGoal: state.boronGoal };
  const events = [];
  if (!scram && state.rod !== controls.rod && next.rod === controls.rod) events.push(['rod-arrived', next.tick]);
  if (boronArrives) events.push(['boron-arrived', state.tick + (state.boronGoal - state.boron) / (moved - state.boron)]);
  if (switchedAt !== null) events.push([reliefOpen ? 'relief-open' : 'relief-close', state.tick + switchedAt]);
  if (trip) events.push([`scram ${trip.reason}`, state.tick + trip.at]);
  if (scram) {
    const [from, to] = [outOf(plant, slow, state), outOf(plant, slow, next)];
    if (from >= 0 !== to >= 0) events.push([to >= 0 ? 'regained' : 'lost', state.tick + from / (from - to)]);
  }
  // 範囲の端の「即発臨界」は、製品の判断がキセノンとホウ素を知らないので、ここで見る
  const end = partsOf(plant, slow, next).total / 1e5 >= kinetics.delayedFraction ? 'prompt' : rangeEnd(withoutPrompt(plant), next);
  if (end) events.push([`end ${end}`, next.tick]);
  return { state: next, events, end };
}

export const set = (change) => (s) => ({ ...s, controls: { ...s.controls, ...change } });
export const goal = (boronGoal) => (s) => ({ ...s, boronGoal });
export const scram = (s) => ({ ...s, scram: s.scram ?? { reason: 'manual', tick: s.tick } });
/** `acts` は [秒, 状態を変える関数]。`show` は `every` 秒ごと（0 なら毎刻み）と、初めに呼ぶ */
export function run(plant, slow, acts, end, every, show, from = startOf(plant, slow)) {
  const tps = plant.ticksPerSecond;
  const queue = acts.map(([at, act]) => [Math.round(at * tps), act]);
  const [last, step] = [Math.round(end * tps), Math.max(Math.round(every * tps), 1)];
  const events = [];
  let state = from;
  show?.(state);
  while (state.tick < last) {
    while (queue.length > 0 && queue[0][0] <= state.tick) state = queue.shift()[1](state);
    const next = advance(plant, slow, state);
    if (typeof next === 'string') { events.push([`計算できない ${next}`, state.tick / tps]); break; }
    ({ state } = next);
    for (const [kind, tick] of next.events) events.push([kind, tick / tps]);
    if (state.tick % step === 0) show?.(state);
    if (next.end) break;
  }
  return { state, events };
}
/** 12 個の値の、±20% の端。`mask` のビットが 1 なら高いほう（tests/checks/corners.ts と同じ順） */
export const CORNERS = [['core', 'fuelHeatCapacity', 28.8, 43.2], ['primary', 'heatCapacity', 1000, 1500], ['secondary', 'heatCapacity', 720, 1080], ['core', 'fuelTemperature', 581.6, 718.4], ['secondary', 'temperature', 268.4, 281.6], ['core', 'doppler', -2, -3], ['core', 'moderator', -16, -24], ['primary', 'expansion', 0.7488, 1.1232], ['primary', 'coastdown', 8, 12], ['pressurizer', 'reliefFlow', 0.392, 0.588], ['pressurizer', 'spray', 0.16, 0.24], ['secondary', 'dumpSlope', 300, 450]];
export const cornerOf = (mask) => (json) => CORNERS.forEach(([group, key, low, high], bit) => { json[group][key] = (mask >> bit) & 1 ? high : low; });
export const celsius = (kelvin) => kelvin - 273.15;
export { inspect };
