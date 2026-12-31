// 加圧水型の、1 刻みの計算（設計書 3.4）
import { TURBINE_TRIP_RATE } from './constants';
import type { Change, Plant } from './definition/compile';
import { advanceDecay, advanceNeutrons, decayHeat, reactivityParts, thermalPower, totalReactivity } from './kinetics';
import { advancePressure } from './pressurizer';
import type { Failure, TickResult } from './reactor';
import { advanceRodControl, driveOf } from './rod-control';
import { advanceSlow, slowReactivity } from './slow';
import { currentReactivity, firstTrip, type RangeEnd, rangeEnd, rodsOut, type ScramReason, stageOf, type State } from './state';
import { heatFlows, moveThermal, pumpHead, type Thermal, thermalRates } from './thermal';

/** できごと（STP-09）。`tick` は、起きた時刻。始めからの刻みの数で、端数がある */
export type PlantEvent =
  /** 予定の操作。`skipped` は、スクラムの後なので入れなかった項目 */
  | { readonly kind: 'scheduled'; readonly tick: number; readonly change: Change; readonly skipped: readonly ('rod' | 'scram')[] }
  | { readonly kind: 'rod-arrived'; readonly tick: number }
  /** 自動の調整が棒を動かして、端に着いた（STP-20）。抜ききったなら `out`、入れきったなら `in` */
  | { readonly kind: 'rod-limit'; readonly tick: number; readonly end: 'out' | 'in' }
  /** ホウ素の濃度が、目標に着いた（STP-12） */
  | { readonly kind: 'boron-arrived'; readonly tick: number }
  | { readonly kind: 'relief-open'; readonly tick: number }
  | { readonly kind: 'relief-close'; readonly tick: number }
  /** 臨界に届いた（STP-18）。起動の原子炉で、熱が出る前に、反応度が負から 0 以上に変わった */
  | { readonly kind: 'critical'; readonly tick: number }
  | { readonly kind: 'scram'; readonly tick: number; readonly reason: ScramReason }
  /** スクラムの後、棒を全部抜いたときの反応度が、0 をまたいだ（STP-13）。`isEnough` が真なら、臨界に届くようになった */
  | { readonly kind: 'rods-out'; readonly tick: number; readonly isEnough: boolean }
  | { readonly kind: 'range-end'; readonly tick: number; readonly reason: RangeEnd };

/** 刻みの間に出入りした熱（J） */
export interface Heats {
  readonly fission: number;
  readonly decay: number;
  readonly turbine: number;
  readonly dump: number;
}

/** 残りが、動ける量よりこの割合だけ大きくても、丸め誤差とみなして、着いたとする */
const ROUNDING = 1e-6;
/** `value` を `target` へ、`reach` まで近づける。丸め誤差で、着く刻みが 1 つ遅れないようにする（付録 B.3 の 0C-01） */
export function toward(value: number, target: number, reach: number): number {
  if (Math.abs(target - value) <= reach * (1 + ROUNDING)) return target;
  return value < target ? value + reach : value - reach;
}

/** 反応度が 0 をまたいだ時刻（刻みの初めを 0、終わりを 1 とする）と、向き。0 は「届く」とする。またいでいなければ `null`（AD-33） */
function crossing(from: number, to: number): { at: number; isEnough: boolean } | null {
  return from >= 0 === to >= 0 ? null : { at: from / (from - to), isEnough: to >= 0 };
}

const NO_EVENTS: readonly PlantEvent[] = [];

/** 1 刻み進める。計算できなければ、理由を返す。渡した状態は書き換えない。 */
export function advanceTick(plant: Plant, state: State): TickResult<'pwr'> | Failure {
  const { kinetics, rated, tickSeconds } = plant;
  const { controls, scram } = state;

  // 制御棒と負荷。スクラムの後は、棒は止まった位置から表の割合で効き、タービンの弁は閉じる（AD-11）。`share` は、刻みの中の時刻
  const rodReach = plant.reactivity.rodRate * tickSeconds;
  // 自動の調整で動く長さ。向きと速さは、刻みの初めの値で決める（AD-59）
  const drive = driveOf(plant, state);
  const driven = drive.way * drive.rate * tickSeconds;
  const rodAt = (share: number): number => {
    if (scram) return state.rod;
    return controls.rod === null ? Math.min(1, Math.max(0, state.rod + driven * share)) : toward(state.rod, controls.rod, rodReach * share);
  };
  const dropped = scram && (state.tick - scram.tick) * tickSeconds;
  const loadGoal = scram ? 0 : controls.load;
  const loadReach = (scram ? TURBINE_TRIP_RATE : plant.secondary.loadRate) * tickSeconds;
  // キセノンとホウ素の分は、刻みの初めの値を使う。1 刻みの遅れは、ホウ素で最大 0.003 pcm（AD-31）
  const slowly = slowReactivity(plant, state.slow);
  const reactivityAt = (share: number, { fuel, water }: Thermal): number =>
    totalReactivity(reactivityParts(plant, rodAt(share), dropped === null ? null : dropped + share * tickSeconds, fuel, water, slowly));

  // いまの傾きで、半分先と終わりの温度を見積もり、中性子を解く
  const head = pumpHead(plant, controls.pump, controls.pumpSpeed);
  const rates = thermalRates(plant, state, heatFlows(plant, state, state.load), rated.power * thermalPower(kinetics, state.neutron, state.decay), head);
  const middle = moveThermal(state, rates, tickSeconds / 2);
  const neutrons = advanceNeutrons(kinetics, state, reactivityAt(0.5, middle), reactivityAt(1, moveThermal(state, rates, tickSeconds)));
  if (!neutrons) return 'neutron';
  const decay = advanceDecay(kinetics, state.decay, neutrons.mean);

  // 半分先の値で熱を求め直し、温度・流量・圧力を進める
  const fissionPower = rated.power * kinetics.promptShare * neutrons.mean;
  const decayPower = (rated.power * (decayHeat(kinetics, state.decay) + decayHeat(kinetics, decay))) / 2;
  const flows = heatFlows(plant, middle, toward(state.load, loadGoal, loadReach / 2));
  const { fuel, water, steamSide, flow } = moveThermal(state, thermalRates(plant, middle, flows, fissionPower + decayPower, head), tickSeconds);
  const { pressure, boilingPressure, reliefOpen, switchedAt } = advancePressure(plant, state, state.water, water, controls.pump);
  if (!(Number.isFinite(fuel + water + steamSide + flow + pressure) && flow > 0 && pressure > 0)) return 'not-finite';

  const slow = plant.slow && state.slow && controls.boron !== null ? advanceSlow(plant.slow, tickSeconds, state.slow, neutrons.mean, controls.boron) : null;

  // スクラムの条件。越えた時刻に、動いていた棒を止め、そこから全部の棒が落ち始める
  const trip = controls.autoScram && !scram ? firstTrip(plant, state, { neutron: neutrons.neutron, pressure, flow }) : null;
  const next: State = {
    type: 'pwr',
    tick: state.tick + 1,
    neutron: neutrons.neutron,
    precursors: neutrons.precursors,
    decay,
    fuel,
    water,
    steamSide,
    flow,
    pressure,
    boilingPressure,
    reliefOpen,
    rod: rodAt(trip ? trip.at : 1),
    load: toward(state.load, loadGoal, loadReach),
    scram: trip ? { reason: trip.reason, tick: state.tick + trip.at } : scram,
    slow: slow && slow.slow,
    rodControl: advanceRodControl(plant, state, trip ? 0 : drive.way),
    applied: state.applied,
    controls,
  };
  const heats = { fission: fissionPower * tickSeconds, decay: decayPower * tickSeconds, turbine: flows.turbine * tickSeconds, dump: flows.dump * tickSeconds };

  // できごと。同じ時刻なら、下の順に並べる
  const arrivedAt = !scram && controls.rod !== null && state.rod !== controls.rod && next.rod === controls.rod ? Math.abs(controls.rod - state.rod) / rodReach : null;
  // 端に着いたままの間は、出さない。手で端に置いたときも、出さない
  const limitAt = drive.way !== 0 && next.rod !== state.rod && (next.rod === 0 || next.rod === 1) ? (next.rod - state.rod) / driven : null;
  const boronAt = slow && slow.arrivedAt;
  const crossed = scram && slow ? crossing(rodsOut(plant, currentReactivity(plant, state)), rodsOut(plant, currentReactivity(plant, next))) : null;
  // 熱が出た後に、落ち着いていく途中で 0 をまたいだときは、出さない（AD-51）
  const reached = !scram && stageOf(plant, state) === 'below' ? crossing(totalReactivity(currentReactivity(plant, state)), totalReactivity(currentReactivity(plant, next))) : null;
  const end = rangeEnd(plant, next);
  if (arrivedAt === null && boronAt === null && switchedAt === null && limitAt === null && !reached && !trip && !crossed && !end) return { state: next, events: NO_EVENTS, heats };
  const events: PlantEvent[] = [];
  const last = trip ? trip.at : 1; // 棒が動くのは、ここまで。割り算の丸めで、後にならないようにする
  if (arrivedAt !== null) events.push({ kind: 'rod-arrived', tick: state.tick + Math.min(last, arrivedAt) });
  if (boronAt !== null) events.push({ kind: 'boron-arrived', tick: state.tick + boronAt });
  if (switchedAt !== null) events.push({ kind: reliefOpen ? 'relief-open' : 'relief-close', tick: state.tick + switchedAt });
  if (limitAt !== null) events.push({ kind: 'rod-limit', tick: state.tick + Math.min(last, limitAt), end: next.rod === 0 ? 'out' : 'in' });
  if (reached) events.push({ kind: 'critical', tick: state.tick + Math.min(last, reached.at) });
  if (trip) events.push({ kind: 'scram', tick: state.tick + trip.at, reason: trip.reason });
  if (crossed) events.push({ kind: 'rods-out', tick: state.tick + crossed.at, isEnough: crossed.isEnough });
  if (end) events.push({ kind: 'range-end', tick: next.tick, reason: end });
  return { state: next, events: events.sort((a, b) => a.tick - b.tick), heats };
}
