// 制御棒の自動の調整（PHY-31・PHY-32・STP-19。設計書 9.4・9.5、AD-56〜AD-59）
import type { Plant, RodControl } from './definition/compile';
import type { State } from './state';
import { heatFlows } from './thermal';

/** 棒を動かす向き。入れるなら 1、抜くなら −1、動かさなければ 0 */
export type Way = -1 | 0 | 1;

/** 自動の調整が覚えている値（AD-58） */
export interface RodControlState {
  /** ならした食い違い。核分裂の出力と負荷の差を、40 秒の時定数で追いかける。手動の間も、スクラムの後も追いかける */
  readonly usual: number;
  /** 動かしている向き。手動の間と、スクラムの後は 0 */
  readonly way: Way;
}

/** 棒を動かす向きと速さを決める値。温度の差は K で、正なら入れるほう */
interface Signal {
  /** いまの負荷での、目標の温度（K） */
  readonly goal: number;
  /** 核分裂の出力から、負荷を引いた差。定格を 1 とする */
  readonly mismatch: number;
  /** 1 次系の水の温度から、目標を引いた差 */
  readonly error: number;
  /** 食い違いの、変わった分を、温度に直したもの */
  readonly lead: number;
  readonly total: number;
}

function signalOf({ noLoad, slope, gain, gainOver, knee, floor }: RodControl, { usual }: RodControlState, { water, load, neutron }: State): Signal {
  const goal = noLoad + slope * load; // 操作で決めた負荷ではなく、いまの負荷
  const mismatch = neutron - load;
  const shift = mismatch - usual;
  const size = Math.abs(shift);
  const lead = (Math.sign(shift) * (size <= knee ? gain * size : gain * knee + gainOver * (size - knee))) / Math.min(1, Math.max(floor, load));
  const error = water - goal;
  return { goal, mismatch, error, lead, total: error + lead };
}

/** 次に動かす向き。止まる境（`stop`）まで続けるのは、いま動かしている向きだけ */
function wayOf({ start, stop }: RodControl, total: number, way: Way): Way {
  if (total >= start || (way > 0 && total >= stop)) return 1;
  return total <= -start || (way < 0 && total <= -stop) ? -1 : 0;
}

/** 動かす速さ（1/s） */
function rateOf({ slowTo, fastFrom, slowRate }: RodControl, rodRate: number, total: number): number {
  const share = (Math.abs(total) - slowTo) / (fastFrom - slowTo);
  return slowRate + (rodRate - slowRate) * Math.min(1, Math.max(0, share));
}

/** 自動の調整が、いま棒を動かせるか。スクラムの後は、動かせない */
const isDriving = ({ controls, scram }: State): boolean => controls.rod === null && scram === null;

/** この状態から始まる刻みで、自動の調整が棒を動かす向きと速さ（1/s）。刻みの間は変えない（AD-59） */
export interface Drive {
  readonly way: Way;
  readonly rate: number;
}
const STILL: Drive = Object.freeze({ way: 0, rate: 0 });
const driveWith = (control: RodControl, rodRate: number, total: number, before: Way): Drive => {
  const way = wayOf(control, total, before);
  return way === 0 ? STILL : { way, rate: rateOf(control, rodRate, total) };
};
/** 自動の調整を計算しない原子炉、手動の間、スクラムの後は、動かさない */
export function driveOf({ rodControl: control, reactivity }: Plant, state: State): Drive {
  const { rodControl: now } = state;
  return control && now && isDriving(state) ? driveWith(control, reactivity.rodRate, signalOf(control, now, state).total, now.way) : STILL;
}

/** 1 刻み後の、覚えている値。食い違いは、刻みの初めの値を使う。`way` は、この刻みで動かした向き */
export function advanceRodControl({ rodControl: control }: Plant, { rodControl: now, neutron, load }: State, way: Way): RodControlState | null {
  if (!control || !now) return null;
  const mismatch = neutron - load;
  return { usual: mismatch + (now.usual - mismatch) * control.keep, way };
}

/** 自動の調整の、いまの値（UI-30・UI-31） */
export interface RodControlReadings extends Signal, Drive {
  /** ならした食い違い */
  readonly usual: number;
  /** 自動の調整が入っているか。スクラムの後は偽 */
  readonly isAuto: boolean;
  /** 端にいて、まだその先へ動かそうとしているか。抜ききっていれば `out`、入れきっていれば `in`。このとき `way` と `rate` は 0 */
  readonly stuck: 'out' | 'in' | null;
  /** タービンが使える熱が、負荷に足りない大きさ。定格を 1 とする。足りていれば 0 */
  readonly lack: number;
}
/** 自動の調整の原子炉でなければ `null` */
export function readRodControl(plant: Plant, state: State): RodControlReadings | null {
  const { rodControl: control, reactivity, rated } = plant;
  const { rodControl: now, rod, load } = state;
  if (!control || !now) return null;
  const signal = signalOf(control, now, state);
  const isAuto = isDriving(state);
  const drive = isAuto ? driveWith(control, reactivity.rodRate, signal.total, now.way) : STILL;
  const stuck = drive.way < 0 && rod === 0 ? 'out' : drive.way > 0 && rod === 1 ? 'in' : null;
  return Object.freeze({
    ...signal,
    usual: now.usual,
    isAuto,
    ...(stuck === null ? drive : STILL),
    stuck,
    lack: (rated.power * load - heatFlows(plant, state, load).turbine) / rated.power, // この順で引くと、足りているときは、丸めても、ちょうど 0 になる
  });
}
