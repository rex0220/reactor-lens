// 沸騰水型の、1 刻みの計算（設計書 7.4）。順は、加圧水型（tick.ts）と同じ
import type { BwrChange, BwrPlant } from '../definition/bwr-compile';
import { advanceDecay, advanceNeutrons, decayHeat, thermalPower } from '../kinetics';
import type { Failure, TickResult } from '../reactor';
import { toward } from '../tick';
import { rodAfter } from './rods';
import { firstTrip, isRelieving, type RangeEnd, rangeEnd, reactivityParts, scrammed, type ScramReason, type State, totalReactivity, trippedAt } from './state';
import { isBypassed, moveBy, type Moving, ratesOf, steamFlows, valveRate } from './vessel';

/** できごと（STP-09・STP-16）。`tick` は、起きた時刻。始めからの刻みの数で、端数がある */
export type PlantEvent =
  /** 予定の操作。`skipped` は、スクラムの後なので入れなかった項目 */
  | { readonly kind: 'scheduled'; readonly tick: number; readonly change: BwrChange; readonly skipped: readonly ('rod' | 'valve' | 'scram')[] }
  | { readonly kind: 'rod-arrived'; readonly tick: number }
  /** 再循環の流量と、手で動かす弁が、目標に着いた */
  | { readonly kind: 'flow-arrived'; readonly tick: number }
  | { readonly kind: 'valve-arrived'; readonly tick: number }
  /** 逃がし弁が、開き始めた、閉じきった */
  | { readonly kind: 'relief-open'; readonly tick: number }
  | { readonly kind: 'relief-close'; readonly tick: number }
  | { readonly kind: 'scram'; readonly tick: number; readonly reason: ScramReason }
  | { readonly kind: 'range-end'; readonly tick: number; readonly reason: RangeEnd };

/** 刻みの間に出入りした熱（J） */
export interface Heats {
  readonly fission: number;
  readonly decay: number;
  readonly turbine: number;
  /** 復水器への弁と、逃がし弁 */
  readonly bypass: number;
  readonly relief: number;
}

const NO_EVENTS: readonly PlantEvent[] = [];

/** 1 刻み進める。計算できなければ、理由を返す。渡した状態は書き換えない */
export function advanceTick(plant: BwrPlant, state: State): TickResult<'bwr'> | Failure {
  // 越えたまま自動スクラムを入れ直すと、刻みの初めにスクラムする。手でスクラムしたのと、同じ計算にする（3C-01）
  const reason = state.controls.autoScram && !state.scram ? trippedAt(plant, state) : null;
  if (!reason) return moveOn(plant, state);
  const { tick } = state;
  const result = moveOn(plant, { ...state, scram: { reason, tick }, controls: scrammed(state.controls) });
  if (typeof result === 'string') return result;
  // 同じ時刻に開いた逃がし弁は、スクラムより先に並べる（7.5、3F-02）。`sort` は、同じ時刻なら、いまの順を保つ
  const events: PlantEvent[] = [...result.events, { kind: 'scram', tick, reason }];
  return { ...result, events: events.sort((a, b) => a.tick - b.tick) };
}

function moveOn(plant: BwrPlant, state: State): TickResult<'bwr'> | Failure {
  const { kinetics, rated, tickSeconds } = plant;
  const { controls, scram } = state;
  const goal = controls.valve; // スクラムの後は、いつも `null`

  // 棒・流量・手で動かす弁は、決まった速さで動く。`share` は、刻みの中の時刻
  const rodReach = plant.reactivity.rodRate * tickSeconds;
  const flowReach = plant.flowRate * tickSeconds;
  const valveReach = plant.turbine.valveRate * tickSeconds;
  const dropped = scram && (state.tick - scram.tick) * tickSeconds;
  const rodAt = (share: number): number => (dropped === null ? toward(state.rod, controls.rod, rodReach * share) : rodAfter(state.rod, dropped, dropped + share * tickSeconds));
  const flowAt = (share: number): number => toward(state.flow, controls.flow, flowReach * share);
  const valveAt = (share: number, target: number): number => toward(state.valve, target, valveReach * share);
  const reactivityAt = (share: number, at: Moving): number => totalReactivity(reactivityParts(plant, rodAt(share), at));

  // いまの傾きで、半分先と終わりを見積もり、中性子を解く
  const rates = ratesOf(plant, state, state.flow, steamFlows(plant, state), rated.power * thermalPower(kinetics, state.neutron, state.decay));
  const halfway = moveBy(state, rates, tickSeconds / 2);
  const middle = goal === null ? halfway : { ...halfway, valve: valveAt(0.5, goal) };
  const neutrons = advanceNeutrons(kinetics, state, reactivityAt(0.5, middle), reactivityAt(1, moveBy(state, rates, tickSeconds)));
  if (!neutrons) return 'neutron';
  const decay = advanceDecay(kinetics, state.decay, neutrons.mean);

  // 半分先の値で熱を求め直し、燃料・泡・圧力・弁を進める
  const fissionPower = rated.power * kinetics.promptShare * neutrons.mean;
  const decayPower = (rated.power * (decayHeat(kinetics, state.decay) + decayHeat(kinetics, decay))) / 2;
  const flows = steamFlows(plant, middle);
  const { fuel, void: bubbles, pressure, boilingPressure, valve: adjusted } = moveBy(state, ratesOf(plant, middle, flowAt(0.5), flows, fissionPower + decayPower), tickSeconds);
  if (!(Number.isFinite(fuel + bubbles + pressure + boilingPressure + adjusted) && pressure > 0)) return 'not-finite';

  // スクラムの条件。越えた時刻に、動いていた棒を止める。残りの時間は、まだ入り始めない（初めの 0.12 秒は動かない）。手で動かしていた弁は、残りの時間だけ、圧力の調整で動かす
  const trip = controls.autoScram && !scram ? firstTrip(plant, state, { neutron: neutrons.neutron, pressure }) : null;
  const until = trip ? trip.at : 1;
  const rodMoved = rodAt(until);
  const valveMoved = goal === null ? adjusted : valveAt(until, goal);
  const next: State = {
    type: 'bwr',
    tick: state.tick + 1,
    neutron: neutrons.neutron,
    precursors: neutrons.precursors,
    decay,
    fuel,
    void: bubbles,
    flow: flowAt(1),
    pressure,
    boilingPressure,
    valve: trip && goal !== null ? valveMoved + valveRate(plant, pressure, valveMoved) * (1 - trip.at) * tickSeconds : valveMoved,
    rod: rodMoved,
    scram: trip ? { reason: trip.reason, tick: state.tick + trip.at } : scram,
    slow: null,
    applied: state.applied,
    controls: trip ? scrammed(controls) : controls,
  };
  const steam = flows.valve * tickSeconds;
  const isOff = isBypassed(plant, scram !== null, flows.valve);
  const heats: Heats = { fission: fissionPower * tickSeconds, decay: decayPower * tickSeconds, turbine: isOff ? 0 : steam, bypass: isOff ? steam : 0, relief: flows.relief * tickSeconds };

  // できごと。同じ時刻なら、下の順に並べる
  const rodArrived = !scram && state.rod !== controls.rod && rodMoved === controls.rod;
  const flowArrived = state.flow !== controls.flow && next.flow === controls.flow;
  const valveArrived = goal !== null && state.valve !== goal && valveMoved === goal;
  const isOpen = isRelieving(plant, next);
  const relieved = isRelieving(plant, state) !== isOpen;
  const end = rangeEnd(plant, next);
  if (!rodArrived && !flowArrived && !valveArrived && !relieved && !trip && !end) return { state: next, events: NO_EVENTS, heats };
  const arrival = (from: number, to: number, reach: number): number => state.tick + Math.min(until, Math.abs(to - from) / reach);
  const events: PlantEvent[] = [];
  if (rodArrived) events.push({ kind: 'rod-arrived', tick: arrival(state.rod, controls.rod, rodReach) });
  if (flowArrived) events.push({ kind: 'flow-arrived', tick: state.tick + Math.min(1, Math.abs(controls.flow - state.flow) / flowReach) });
  if (valveArrived) events.push({ kind: 'valve-arrived', tick: arrival(state.valve, goal, valveReach) });
  if (relieved) events.push({ kind: isOpen ? 'relief-open' : 'relief-close', tick: state.tick + (plant.vessel.reliefOpen - state.pressure) / (pressure - state.pressure) });
  if (trip) events.push({ kind: 'scram', tick: state.tick + trip.at, reason: trip.reason });
  if (end) events.push({ kind: 'range-end', tick: next.tick, reason: end });
  return { state: next, events: events.sort((a, b) => a.tick - b.tick), heats };
}
