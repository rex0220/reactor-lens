// Phase 3 の試作（設計書 7 章、付録 F）。沸騰水型の熱と圧力を、製品の中性子と崩壊熱の計算につなぐ。使い捨て。
// 使い方: node --import ../phase1/hooks.mjs check-….mjs
import { parsePlant } from '../../src/engine/index.ts';
import { boilingPoint, rodShare } from '../../src/engine/constants.ts';
import { compilePlant } from '../../src/engine/definition/compile.ts';
import { advanceDecay, advanceNeutrons, decayHeat, thermalPower } from '../../src/engine/kinetics.ts';
import { SAMPLES } from '../../src/samples/index.ts';

const MPA = 1e6;
/** 圧力が 1 MPa 上がると、飽和した水 1 kg と、蒸気 1 m³ に入る熱（MJ）。IF97 の 7.03 MPa での値 */
const WATER_HEAT = 51.4e-3, STEAM_HEAT = 8.78;
/** 値。温度は ℃、圧力は MPa、熱は MW、反応度は pcm。割合は定格や全体を 1 とする */
export const VALUES = {
  power: 3000, beta: 650, life: 45, decay: true,
  fuel: 700, capacity: 57, doppler: -1.8, void: -100,
  rodWorth: 10000, rod: 0.15, rodTime: 190,
  pressure: 7.03, quality: 0.129, slip: 1.33, lag: 0.7, collapse: 1.3,
  water: 210, steam: 280, mix: 1,
  width: 0.207, valveLag: 0.3, valveMax: 1.1, valveRate: 0.0025, flowRate: 0.01,
  powerHigh: 1.18, pressureHigh: 7.29, reliefFrom: 7.72, reliefFull: 7.86, relief: 0.68,
  safety: 8.58, low: 6.0, fuelLimit: 1500, bypass: 0.25,
  start: 1, hfw: 815.4,
};
/** 蒸気と水の密度の比、水を蒸気にする熱 ÷ 給水を蒸気にする熱。IF97 の値に合わせた式。x は MPa − 7 */
export const densityRatio = (p) => { const x = p / MPA - 7; return 0.0493686 + x * (0.00909716 + x * 0.000396217); };
export const boilShare = (p) => { const x = p / MPA - 7; return 0.769066 + x * (-0.0279359 + x * 0.000653342); };
/** 釣り合ったときの、炉心の平均の泡の割合。`ratio` は、水に伝わる熱 ÷ 流量（定格を 1 とする） */
export function voidAt(v, ratio, p) {
  const r = v.slip * densityRatio(p);
  const k = (v.quality * Math.max(ratio, 0) * (1 - r)) / r;
  const inner = k < 1e-3 ? k / 2 - (k * k) / 3 : 1 - Math.log1p(k) / k;
  return (boilShare(p) * inner) / (1 - r);
}
/** スクラムで棒が動いた距離（全長を 1 とする）。NEA/NSC/DOC(2001)1 の表 5.3.5（12 フィート） */
const TRAVEL = [[0, 0], [0.12, 0], [0.16, 0.0935], [0.247, 0.5], [0.354, 1], [0.457, 1.5], [2.5, 10.2], [3.08, 12]];
export function travel(seconds) {
  if (seconds >= 3.08) return 1;
  for (let i = 1; i < TRAVEL.length; i += 1) if (seconds < TRAVEL[i][0]) { const [[a, x], [b, y]] = [TRAVEL[i - 1], TRAVEL[i]]; return (x + ((y - x) * (seconds - a)) / (b - a)) / 12; }
  return 1;
}
const toward = (value, target, reach) => (Math.abs(target - value) <= reach * (1 + 1e-6) ? target : value < target ? value + reach : value - reach);

export function plantOf(change = {}, tps = 200) {
  const v = { ...VALUES, ...change };
  const json = structuredClone(SAMPLES['steady-1']);
  json.core.decayHeat = v.decay;
  const base = parsePlant(json).plant;
  const definition = { ...base.definition, core: { ...base.definition.core, delayedFraction: v.beta, generationTime: v.life }, start: { ...base.definition.start, power: v.start * 100 } };
  const { kinetics } = compilePlant(definition, tps);
  const Q = v.power * 1e6, p0 = v.pressure * MPA, width = v.width * MPA, set = p0 - width;
  // 始めの釣り合い: 開き × 圧力 / 定格の圧力 = 出力、圧力 = 閉じる圧力 + 幅 × 開き
  const valve = (-set + Math.sqrt(set * set + 4 * width * v.start * p0)) / (2 * width);
  const pressure = set + width * valve;
  const resistance = (v.fuel + 273.15 - boilingPoint(p0)) / Q;
  const fuel = boilingPoint(pressure) + resistance * Q * v.start;
  return { v, tps, dt: 1 / tps, kinetics, Q, p0, width, set, resistance, capFuel: v.capacity * MPA, capWater: v.water * 1e3 * WATER_HEAT, capSteam: v.steam * STEAM_HEAT, conduct: (v.steam * STEAM_HEAT) / v.mix,
    start: { neutron: v.start, fuel, void: voidAt(v, v.start, pressure), pressure, valve, rod: v.rod },
    doppler: v.doppler * 1e-5, voidWorth: v.void * 1e-3, rodWorth: v.rodWorth * 1e-5 };
}
export function startOf(plant) {
  const { start: s, kinetics } = plant;
  return { tick: 0, neutron: s.neutron, precursors: kinetics.whole.groups.map(() => s.neutron), decay: kinetics.decayGroups.map(() => s.neutron), fuel: s.fuel, void: s.void, pressure: s.pressure, boilingPressure: s.pressure, flow: 1, valve: s.valve, rod: s.rod, scram: null,
    controls: { rod: s.rod, flow: 1, valve: null, autoScram: true } };
}
const rodsAt = (plant, rod) => plant.rodWorth * (rodShare(plant.start.rod) - rodShare(rod));
export function partsOf(plant, s) {
  const parts = { rods: rodsAt(plant, s.rod), doppler: plant.doppler * (s.fuel - plant.start.fuel), void: plant.voidWorth * (s.void - plant.start.void) };
  return { ...parts, total: parts.rods + parts.doppler + parts.void };
}
/** 熱の流れ（W）。弁は、圧力に比例して蒸気を通す。逃がし弁は 7.72 MPa で開き始め、7.86 MPa で全開 */
export function heats(plant, { fuel, pressure, valve }) {
  const { v, Q, p0, resistance } = plant;
  const core = (fuel - boilingPoint(pressure)) / resistance;
  const open = Math.min(Math.max((pressure / MPA - v.reliefFrom) / (v.reliefFull - v.reliefFrom), 0), 1);
  return { core, valve: (Q * valve * pressure) / p0, relief: Q * v.relief * open };
}
const auto = (s) => s.scram !== null || s.controls.valve === null;
function ratesOf(plant, s, power, h) {
  const { v, Q, capFuel, capWater, capSteam, conduct, set, width } = plant;
  const passed = (conduct * (s.pressure - s.boilingPressure)); // MJ/MPa/s × Pa = W
  const pressure = (h.core - h.valve - h.relief - passed) / capSteam; // Pa/s
  const goal = Math.min(Math.max((s.pressure - set) / width, 0), v.valveMax);
  return { fuel: (power - h.core) / capFuel, pressure, boilingPressure: passed / capWater, valve: auto(s) ? (goal - s.valve) / v.valveLag : 0,
    void: (voidAt(v, h.core / Q / s.flow, s.pressure) - s.void) / v.lag - (v.collapse / MPA) * s.void * pressure };
}
const move = (s, r, dt) => ({ ...s, fuel: s.fuel + r.fuel * dt, pressure: s.pressure + r.pressure * dt, boilingPressure: s.boilingPressure + r.boilingPressure * dt, valve: s.valve + r.valve * dt, void: s.void + r.void * dt });

export function endOf(plant, s) {
  const { v } = plant;
  if (partsOf(plant, s).total >= plant.kinetics.delayedFraction) return 'prompt';
  if (s.fuel - 273.15 >= v.fuelLimit) return 'fuel';
  if (s.pressure >= v.safety * MPA) return 'pressure';
  return s.pressure <= v.low * MPA ? 'depressurized' : null;
}
/** 1 刻み。PWR の `advanceTick()` と同じ順。`forced` は試験との照合だけで使う、弁の開きの上書き */
export function advance(plant, s, forced) {
  const { v, kinetics, Q, dt } = plant;
  const { controls, scram } = s;
  const rodAt = (x) => (scram ? Math.min(1, s.rod + travel((s.tick + x - scram.tick) * dt) - travel((s.tick - scram.tick) * dt)) : toward(s.rod, controls.rod, (dt * x) / v.rodTime));
  const flowAt = (x) => toward(s.flow, controls.flow, v.flowRate * dt * x);
  const valveAt = (x, value) => (forced ? forced((s.tick + x) * dt) : auto(s) ? value : toward(s.valve, controls.valve, v.valveRate * dt * x));
  const at = (x, m) => ({ ...m, flow: flowAt(x), valve: valveAt(x, m.valve) });
  const rho = (x, m) => rodsAt(plant, rodAt(x)) + plant.doppler * (m.fuel - plant.start.fuel) + plant.voidWorth * (m.void - plant.start.void); // 源とのつりあいは、製品の `advanceNeutrons()` が入れる
  const first = at(0, s);
  const rates = ratesOf(plant, first, Q * thermalPower(kinetics, s.neutron, s.decay), heats(plant, first));
  const middle = at(0.5, move(s, rates, dt / 2));
  const neutrons = advanceNeutrons(kinetics, s, rho(0.5, middle), rho(1, move(s, rates, dt)));
  if (!neutrons) return 'neutron';
  const decay = advanceDecay(kinetics, s.decay, neutrons.mean);
  const power = Q * (kinetics.promptShare * neutrons.mean + (decayHeat(kinetics, s.decay) + decayHeat(kinetics, decay)) / 2);
  const h = heats(plant, middle);
  const next = at(1, move(s, ratesOf(plant, middle, power, h), dt));
  Object.assign(next, { tick: s.tick + 1, neutron: neutrons.neutron, precursors: neutrons.precursors, decay, rod: rodAt(1) });
  if (!Number.isFinite(next.fuel + next.pressure + next.void + next.neutron)) return 'not-finite';
  const events = [];
  if (!scram && controls.autoScram) {
    const trips = [['power', s.neutron, next.neutron, v.powerHigh], ['high-pressure', s.pressure, next.pressure, v.pressureHigh * MPA]].flatMap(([reason, a, b, limit]) => (a >= limit ? [{ reason, x: 0 }] : b >= limit ? [{ reason, x: (limit - a) / (b - a) }] : []));
    const trip = trips.sort((a, b) => a.x - b.x)[0];
    if (trip) { next.rod = rodAt(trip.x); if (!auto(s) && !forced) next.valve = valveAt(trip.x) + ratesOf(plant, { ...next, controls: { ...controls, valve: null } }, power, h).valve * (1 - trip.x) * dt; next.scram = { reason: trip.reason, tick: s.tick + trip.x }; events.push([`scram ${trip.reason}`, s.tick + trip.x]); }
  }
  const relief = v.reliefFrom * MPA;
  if (s.pressure > relief !== next.pressure > relief) events.push([next.pressure > relief ? 'relief-open' : 'relief-close', s.tick + (relief - s.pressure) / (next.pressure - s.pressure)]);
  const end = endOf(plant, next);
  if (end) events.push([`end ${end}`, next.tick]);
  return { state: next, events, end, energy: { made: power * dt, valve: h.valve * dt, relief: h.relief * dt } };
}
export const set = (change) => (s) => ({ ...s, controls: { ...s.controls, ...change } });
export const scram = (s) => (s.scram ? s : { ...s, scram: { reason: 'manual', tick: s.tick } });
/** `acts` は [秒, 状態を変える関数]。`show` は `every` 秒ごと（0 なら毎刻み） */
export function run(plant, acts, end, every, show, { from = startOf(plant), forced } = {}) {
  const { tps } = plant;
  const queue = acts.map(([at, act]) => [Math.round(at * tps), act]);
  const last = Math.round(end * tps), step = Math.max(Math.round(every * tps), 1);
  const events = [], sum = { made: 0, valve: 0, relief: 0 };
  let state = from, over = null;
  show?.(state);
  while (state.tick < last) {
    while (queue.length > 0 && queue[0][0] <= state.tick) state = queue.shift()[1](state);
    const next = advance(plant, state, forced);
    if (typeof next === 'string') { events.push([`計算できない ${next}`, state.tick / tps]); over = next; break; }
    ({ state } = next);
    for (const key of Object.keys(sum)) sum[key] += next.energy[key];
    for (const [kind, tick] of next.events) events.push([kind, tick / tps]);
    if (state.tick % step === 0) show?.(state);
    if (next.end) { over = next.end; break; }
  }
  const stored = plant.capFuel * (state.fuel - from.fuel) + plant.capSteam * (state.pressure - from.pressure) + plant.capWater * (state.boilingPressure - from.boilingPressure);
  return { state, events, over, residual: sum.made - sum.valve - sum.relief - stored };
}
export const pcm = (x) => (x * 1e5).toFixed(1);
export const line = (plant, s) => { const p = partsOf(plant, s); return `${(s.tick * plant.dt).toFixed(1).padStart(7)} s 中性子 ${(s.neutron * 100).toFixed(1).padStart(6)}% 熱 ${(thermalPower(plant.kinetics, s.neutron, s.decay) * 100).toFixed(1)}% 燃料 ${(s.fuel - 273.15).toFixed(1)}℃ 泡 ${(s.void * 100).toFixed(2)}% 圧力 ${(s.pressure / MPA).toFixed(3)} 流量 ${(s.flow * 100).toFixed(0)}% 開き ${(s.valve * 100).toFixed(1)}% 棒 ${pcm(p.rods)} ド ${pcm(p.doppler)} 泡 ${pcm(p.void)} 計 ${pcm(p.total)}`; };

/** 4 つの実験（設計書 7.7）。操作は、どれも 10 秒後 */
export const EXPERIMENTS = {
  'bwr-steady-1': { change: {}, acts: [], end: 600 },
  'bwr-flow-1': { change: {}, acts: [[10, set({ flow: 0.6 })]], end: 600 },
  'bwr-valve-1': { change: {}, acts: [[10, set({ valve: 0.95 })]], end: 600 },
  'bwr-void-1': { change: { void: 100 }, acts: [[10, set({ rod: 0.145 })]], end: 600 },
};
/** 調べる項目の、山と谷を集める */
export function watch(plant) {
  const seen = {};
  const see = (name, value, at) => { const r = (seen[name] ??= { low: Infinity, high: -Infinity }); if (value < r.low) [r.low, r.lowAt] = [value, at]; if (value > r.high) [r.high, r.highAt] = [value, at]; };
  return { seen, show: (s) => { const at = s.tick * plant.dt; if (s.scram) return; see('neutron', s.neutron, at); see('pressure', s.pressure / 1e6, at); see('void', s.void, at); see('fuel', s.fuel - 273.15, at); see('rho', partsOf(plant, s).total * 1e5, at); } };
}
