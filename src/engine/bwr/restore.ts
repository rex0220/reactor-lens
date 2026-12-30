// 外から来た沸騰水型の状態の、検査と比べ方（SHR-01・SHR-02。設計書 7.6）
import { BWR_CONTROL_RANGES } from '../definition/bwr-ranges';
import type { BwrPlant } from '../definition/bwr-compile';
import { fieldsOf, isSwitch, isTemperature, isWithin, near } from '../fields';
import type { Restorer } from '../reactor';
import { fromPcm, fromPercent, MPA } from '../units';
import { DEPRESSURIZED, SAFETY_PRESSURE } from './constants';
import { SCRAM_TIME, travelIn } from './rods';
import { type Controls, currentReactivity, isRelieving, type RangeEnd, rangeEnd, type Scram, type ScramReason, type State } from './state';
import { isBypassed, steamFlows } from './vessel';

/** 操作の範囲の中の比か */
const isShare = (name: keyof typeof BWR_CONTROL_RANGES) => {
  const { min, max } = BWR_CONTROL_RANGES[name];
  return (value: unknown): value is number => isWithin(value, fromPercent(min), fromPercent(max));
};
const isValve = isShare('valve');
/** 操作の項目の、受け付ける値 */
export const isControl = { rod: isShare('rod'), flow: isShare('flow'), valve: (value: unknown): value is number | null => value === null || isValve(value), autoScram: isSwitch } as const;

function readControls(value: unknown): Controls | null {
  const { rod, flow, valve, autoScram } = fieldsOf(value);
  return isControl.rod(rod) && isControl.flow(flow) && isControl.valve(valve) && isSwitch(autoScram) ? { rod, flow, valve, autoScram } : null;
}

/** 棒の位置を、足し算で求めた分の、丸めの差（3A-02） */
const ROD_ROUNDING = 1e-9;
/** スクラムした状態として、つじつまが合うか。合わないと、棒が抜けたまま「スクラムした」原子炉ができ、臨界へ戻る */
function isScrammed({ tickSeconds }: BwrPlant, tick: number, scram: Scram, rod: number, controls: Controls): boolean {
  if (controls.rod !== 1 || controls.valve !== null) return false;
  const seconds = (tick - scram.tick) * tickSeconds;
  return seconds >= SCRAM_TIME ? rod === 1 : rod >= travelIn(seconds) - ROD_ROUNDING;
}

/** 範囲の端から行き過ぎてよい幅と、いまの行き過ぎ。測った最大（10.9 pcm、31.0 K、0.0106 MPa、0.00045 MPa）の 5 倍ほどで、下の端だけは 0.01 MPa（付録 C.21） */
const OVERSHOOT: Readonly<Record<RangeEnd, readonly [room: number, amount: (plant: BwrPlant, state: State) => number]>> = {
  prompt: [fromPcm(50), (plant, state) => currentReactivity(plant, state) - plant.kinetics.delayedFraction],
  fuel: [150, ({ fuelLimit }, { fuel }) => fuel - fuelLimit],
  pressure: [0.05 * MPA, (_, { pressure }) => pressure - SAFETY_PRESSURE],
  depressurized: [0.01 * MPA, (_, { pressure }) => DEPRESSURIZED - pressure],
};

const LIMITS = { neutron: 1000, group: 100, reasons: ['power', 'high-pressure', 'manual'] satisfies ScramReason[] };

export const restorer: Restorer<'bwr'> = {
  limitsOf: () => LIMITS,
  read(plant, given, { tick, neutron, precursors, decay, scram, applied }) {
    const { fuel, void: bubbles, flow, pressure, boilingPressure, valve, rod, slow = null } = given;
    const controls = readControls(given.controls);
    if (!controls || slow !== null || !isTemperature(fuel) || !isWithin(bubbles, 0, 0.9) || !isControl.flow(flow)) return null;
    if (!isWithin(pressure, 5.9 * MPA, 8.7 * MPA) || !isWithin(boilingPressure, 4 * MPA, 10 * MPA)) return null;
    if (!isValve(valve) || !isWithin(rod, 0, 1) || (scram && !isScrammed(plant, tick, scram, rod, controls))) return null;
    return { type: 'bwr', tick, neutron, precursors, decay, fuel, void: bubbles, flow, pressure, boilingPressure, valve, rod, scram, slow, applied, controls };
  },
  isWithinReach: (plant, state) => Object.values(OVERSHOOT).every(([room, amount]) => amount(plant, state) <= room),
  isNear: (a, b, { share }) => near(a.void, b.void, share) && near(a.valve, b.valve, share),
  sidesOf(plant, state) {
    const { controls } = state;
    // 棒・流量・手で動かす弁が着いたか、逃がし弁が開いているか、スクラムの後の蒸気が、タービンを通らないか
    return [
      rangeEnd(plant, state),
      Math.sign(state.rod - controls.rod),
      Math.sign(state.flow - controls.flow),
      controls.valve === null ? null : Math.sign(state.valve - controls.valve),
      isRelieving(plant, state),
      isBypassed(plant, state.scram !== null, steamFlows(plant, state).valve),
    ];
  },
};
