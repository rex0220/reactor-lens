// 起動の原子炉だけの読み出し（PHY-26・PHY-28。設計書 8.4、AD-52）
import { DELAYED_GROUPS, HOT_POWER } from './constants';
import type { Plant } from './definition/compile';
import { thermalPower, totalReactivity } from './kinetics';
import { currentReactivity, stageOf, type StartupStage, type State } from './state';
import { heatFlows, resistanceFactor } from './thermal';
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
  /** 源と釣り合う量との差は 1% より小さく、棒も着いているのに、まだ落ち着いていないわけ。熱の出入りに差があるか、釣り合う量を通り過ぎる途中か。ほかは `null` */
  readonly unsettled: 'heat' | 'passing' | null;
  /** いまの増え方で、10 倍になるまでの時間（s）か、出さないわけ。スクラムした後と、計算できないときは `null` */
  readonly tenfold: number | NoTenfold | null;
}

/** 落ち着いたとみなす、釣り合う量との差（割合） */
const NEAR = 0.01;
/** 落ち着いたとみなす、熱の出入りの差（W）。解説の「落ち着いている」（設計書 5.9）と同じ大きさ */
const STILL_HEAT = 0.5 * MEGA;
/** いまの熱の差の合計が続くとみなす時間（s）と、その間に釣り合う量が動いてよい割合（P89） */
const DRIFT_SECONDS = 600;
const STILL_GOAL = 0.001;
/** これより長い時間は出さない（s）。P82 */
const DAY = 86_400;

/**
 * 熱の出入りの差が小さく、この先も、源と釣り合う量がほとんど動かないか（P84・P89・P92）。
 * 差は、数秒のうちに 3 か所の間でならされ、その後は、3 か所がそろって冷えて（温まって）いく。ならされた直後と、その 10 分後を見る
 */
function isHeatStill(plant: Plant, state: State, reactivity: number): boolean {
  const { rated, kinetics, heat, reactivity: coefficients } = plant;
  const flows = heatFlows(plant, state, state.load);
  const fuel = rated.power * thermalPower(kinetics, state.neutron, state.decay) - flows.fuelToWater;
  const water = flows.fuelToWater - flows.waterToSteam;
  const steamSide = flows.waterToSteam - flows.turbine - flows.dump;
  if (![fuel, water, steamSide].every((gap) => Math.abs(gap) < STILL_HEAT)) return false;
  const capacity = heat.fuelCapacity + heat.waterCapacity + heat.steamSideCapacity;
  const rate = (fuel + water + steamSide) / capacity;
  // 燃料と水、水と 2 次側の、温度の差が、あと動く分。3 か所の熱の合計は、変わらない
  const upper = (fuel - heat.fuelCapacity * rate) * heat.fuelResistance * resistanceFactor(heat.filmShare, state.flow);
  const lower = (heat.steamSideCapacity * rate - steamSide) * heat.steamResistance * resistanceFactor(heat.tubeShare, state.flow);
  const waterMove = (heat.steamSideCapacity * lower - heat.fuelCapacity * upper) / capacity;
  const evened = coefficients.doppler * (waterMove + upper) + coefficients.moderator * waterMove;
  const later = evened + (coefficients.doppler + coefficients.moderator) * rate * DRIFT_SECONDS;
  return Math.max(Math.abs(evened), Math.abs(later)) < STILL_GOAL * Math.abs(reactivity);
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
  const { scram, rod, load, controls } = state;
  const reactivity = totalReactivity(currentReactivity(plant, state));
  const balanced = stage === 'below' ? (plant.kinetics.source * plant.kinetics.generationTime) / -reactivity : Infinity;
  const goal = balanced < HOT_POWER ? balanced : null;
  const isNear = goal !== null && !scram && rod === controls.rod && Math.abs(goal - state.neutron) < NEAR * goal;
  const unsettled = !isNear ? null : load !== controls.load || !isHeatStill(plant, state, reactivity) ? 'heat' : isHeld(plant, state, reactivity, goal) ? null : 'passing';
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
