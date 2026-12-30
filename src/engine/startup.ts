// 起動の原子炉だけの読み出し（PHY-26・PHY-28。設計書 8.4、AD-52）
import { DELAYED_GROUPS, HOT_POWER } from './constants';
import type { Plant } from './definition/compile';
import { thermalPower, totalReactivity } from './kinetics';
import { advancePressure, type PressureState } from './pressurizer';
import { currentReactivity, firstTrip, stageOf, type StartupStage, type State } from './state';
import { heatFlows, moveThermal, pumpHead, type Thermal, thermalRates } from './thermal';
import { advanceTick } from './tick';
import { MEGA } from './units';

/** 10 倍になるまでの時間を出さないわけ。ほぼ落ち着いた、増えていない、1 日より長い */
export type NoTenfold = 'settled' | 'falling' | 'slow';

export interface StartupReadings {
  readonly stage: StartupStage;
  /** 中性子の倍率。始めの核分裂の出力を 1 とする */
  readonly times: number;
  /** 源と釣り合う量の倍率。臨界の手前でなければ `null`。熱が出るほど臨界に近いときも `null` */
  readonly goal: number | null;
  /** 源と釣り合う量で、落ち着いているか */
  readonly isSettled: boolean;
  /** 源と釣り合う量との差は 1% より小さく、棒も着いているのに、まだ落ち着いていないわけ。この先、水が温まっていくか、冷えていくか、釣り合う量を通り過ぎる途中か、いまの操作のままでは自動スクラムが働くか。ほかは `null` */
  readonly unsettled: 'warming' | 'cooling' | 'passing' | 'tripping' | null;
  /** いまの増え方で、10 倍になるまでの時間（s）か、出さないわけ。スクラムした後と、計算できないときは `null` */
  readonly tenfold: number | NoTenfold | null;
}

/** 落ち着いたとみなす、釣り合う量との差（割合） */
const NEAR = 0.01;
/** 落ち着いたとみなす、熱の出入りの差（W）。解説の「落ち着いている」（設計書 5.9）と同じ大きさ */
const STILL_HEAT = 0.5 * MEGA;
/** 熱と流量と圧力の動きだけを先へ計算する長さと、そのきざみ（s）。その間に、源と釣り合う量が動いてよい割合（P89・P94） */
const LOOK_AHEAD = 600;
const LOOK_STEP = 1;
const STILL_GOAL = 0.001;
/** これより長い時間は出さない（s）。P82 */
const DAY = 86_400;

/** この先の 10 分に、起きること */
interface Ahead {
  /** 熱のせいで、源と釣り合う量が動くなら、水が温まっていくか、冷えていくか。熱の出入りの差が小さく、この先の 10 分も、ほとんど動かなければ `null`（P84・P89・P92・P94） */
  readonly drift: 'warming' | 'cooling' | null;
  /** 自動スクラムが働くか（P95） */
  readonly isTripping: boolean;
}
/** いまの操作のまま、崩壊熱の減り方も入れて、熱と流量と圧力の動きだけを先へ計算する。中性子の量は、いまのままとする */
function lookAhead(plant: Plant, state: State, reactivity: number): Ahead {
  const { rated, kinetics, secondary, reactivity: coefficients } = plant;
  const { neutron, controls } = state;
  const now = heatFlows(plant, state, state.load);
  const gaps = [rated.power * thermalPower(kinetics, neutron, state.decay) - now.fuelToWater, now.fuelToWater - now.waterToSteam, now.waterToSteam - now.turbine - now.dump];
  const toGo = state.load - controls.load;
  const isUneven = toGo !== 0 || gaps.some((gap) => Math.abs(gap) >= STILL_HEAT);
  const limit = STILL_GOAL * Math.abs(reactivity);
  const head = pumpHead(plant, controls.pump, controls.pumpSpeed);
  // いまの中性子の量に合うまでの、崩壊熱の余り（W）。きざみの半分ごとに減らす
  const extras = kinetics.decayGroups.map(({ share, timeConstant }, i) => ({ heat: rated.power * share * ((state.decay[i] as number) - neutron), keep: Math.exp(-LOOK_STEP / 2 / timeConstant) }));
  let power = rated.power * thermalPower(kinetics, neutron, state.decay);
  const cool = (): number => {
    for (const extra of extras) {
      power -= extra.heat * (1 - extra.keep);
      extra.heat *= extra.keep;
    }
    return power;
  };
  // 負荷は、きざみより早く（最大 0.5 秒で）目標に着く。初めのきざみだけ、着くまでに使う分を足した平均にする
  let load = controls.load + (toGo * Math.abs(toGo)) / secondary.loadRate / 2 / LOOK_STEP;
  const ratesAt = (at: Thermal, heat: number): Thermal => thermalRates(plant, at, heatFlows(plant, at, load), heat, head);
  const coarse: Plant = { ...plant, tickSeconds: LOOK_STEP };
  let at: Thermal = state;
  let vessel: PressureState = state;
  let isTripping = false;
  let isMoved = false;
  // 水の温度の、いちばん大きい動き（K）
  let warmed = 0;
  for (let seconds = 0; seconds < LOOK_AHEAD; seconds += LOOK_STEP) {
    const { water, flow } = at;
    const watched = { neutron, pressure: vessel.pressure, flow };
    isTripping ||= controls.autoScram && firstTrip(plant, watched, watched) !== null;
    const middle = moveThermal(at, ratesAt(at, power), LOOK_STEP / 2);
    at = moveThermal(at, ratesAt(middle, cool()), LOOK_STEP);
    cool();
    load = controls.load;
    vessel = advancePressure(coarse, vessel, water, at.water, controls.pump);
    const warmer = at.water - state.water;
    if (Math.abs(warmer) > Math.abs(warmed)) warmed = warmer;
    isMoved ||= !(Math.abs(coefficients.doppler * (at.fuel - state.fuel) + coefficients.moderator * warmer) < limit);
  }
  const way = warmed > 0 ? 'warming' : 'cooling';
  return { drift: isMoved || isUneven ? way : null, isTripping };
}

/**
 * 中性子が、この先に通る量が、どれも `goal`（源と釣り合う量）の 1% 以内か。いまの量が `goal` を通り過ぎる途中なら、偽になる。
 * 遅い群ほど、釣り合うまでに長くかかる。だから、遅い群から k 個をいまのままとし、残りは中性子と釣り合ったとみなした量を、k ごとに求める。
 * 6 つの全部なら、すぐ次の刻みの量になる。合わないのは、外から来た状態だけ。
 */
function isHeld({ kinetics }: Plant, { neutron, precursors }: State, reactivity: number, goal: number): boolean {
  const isNear = (level: number): boolean => Math.abs(level - neutron) < NEAR * goal;
  if (!isNear(goal)) return false;
  let supply = kinetics.source * kinetics.generationTime;
  let loss = -reactivity;
  return DELAYED_GROUPS.every(({ share }, i) => {
    const part = share * kinetics.delayedFraction;
    supply += part * (precursors[i] as number);
    loss += part;
    return isNear(supply / loss);
  });
}

/** 源と釣り合う量の近くで、棒も着いているのに、まだ落ち着いていないわけ。落ち着いていれば `null` */
function unsettledBy(plant: Plant, state: State, reactivity: number, goal: number): StartupReadings['unsettled'] {
  const { drift, isTripping } = lookAhead(plant, state, reactivity);
  if (drift !== null) return drift;
  if (!isHeld(plant, state, reactivity, goal)) return 'passing';
  return isTripping ? 'tripping' : null;
}

/** 1 刻み先を計算して、いまの増え方で 10 倍になるまでの時間を求める（AD-52） */
function tenfoldOf(plant: Plant, state: State, isSettled: boolean): number | NoTenfold | null {
  if (state.scram) return null;
  const next = advanceTick(plant, state);
  if (typeof next === 'string') return null;
  const growth = Math.log(next.state.neutron / state.neutron) / plant.tickSeconds;
  if (!Number.isFinite(growth)) return null; // 外から来た、極端に小さい出力のときだけ
  if (isSettled) return 'settled';
  if (growth <= 0) return 'falling';
  const seconds = Math.LN10 / growth;
  return seconds > DAY ? 'slow' : seconds;
}

/** 起動の原子炉の、段・倍率・10 倍になるまでの時間。起動の原子炉でなければ `null` */
export function readStartup(plant: Plant, state: State): StartupReadings | null {
  const stage = stageOf(plant, state);
  if (stage === null) return null;
  const { scram, rod, controls } = state;
  const reactivity = totalReactivity(currentReactivity(plant, state));
  const balanced = stage === 'below' ? (plant.kinetics.source * plant.kinetics.generationTime) / -reactivity : Infinity;
  const goal = balanced < HOT_POWER ? balanced : null;
  const isNear = goal !== null && !scram && rod === controls.rod && Math.abs(goal - state.neutron) < NEAR * goal;
  const unsettled = isNear ? unsettledBy(plant, state, reactivity, goal) : null;
  const isSettled = isNear && unsettled === null;
  return Object.freeze({
    stage,
    times: state.neutron / plant.start.power,
    goal: goal && goal / plant.start.power,
    isSettled,
    unsettled,
    tenfold: tenfoldOf(plant, state, isSettled),
  });
}
