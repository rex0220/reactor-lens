// 1 区間の計算と、エネルギーの収支（STP-01・STP-02・PHY-07。設計書 3.5、AD-14・AD-15）
import { deepFreeze, type Plant } from './definition/compile';
import { applyChange, type RangeEnd, rangeEnd, type State } from './state';
import { advanceTick, type Failure, type Heats, type PlantEvent } from './tick';

/** 1 区間の長さ（s）。その倍数の時刻が、目盛りになる */
export const SECTION_LENGTHS = [0.1, 1, 60, 600] as const;
export type SectionLength = (typeof SECTION_LENGTHS)[number];

/** 1 区間のエネルギーの収支（J） */
export interface Energy extends Heats {
  /** 燃料・1 次系・2 次側にたまった熱の増減 */
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  /** 出た熱（核分裂と崩壊熱）から、出ていった熱（タービンと弁）と、たまった熱を引いた残り */
  readonly residual: number;
}

export type Advance =
  | { readonly kind: 'advanced'; readonly state: State; readonly events: readonly PlantEvent[]; readonly energy: Energy }
  /** 初めから、範囲の端にいる */
  | { readonly kind: 'at-end'; readonly reason: RangeEnd }
  | { readonly kind: 'cannot-compute'; readonly reason: Failure };

/** 大きなできごと。区間は、ここで終わる（STP-02） */
export const isMajor = ({ kind }: PlantEvent): boolean => kind === 'scram' || kind === 'relief-open' || kind === 'range-end';

/** 時刻が来ている予定の操作を入れる（AD-15）。スクラムの後で入れなかった項目も、できごとに書く（STP-08）。 */
function applySchedule({ schedule }: Plant, state: State): { state: State; events: PlantEvent[] } {
  const due = schedule[state.applied];
  if (!due || due.tick > state.tick) return { state, events: [] };
  const { change } = due;
  const { tick, scram } = state;
  const events: PlantEvent[] = [{ kind: 'scheduled', tick, change, skipped: scram ? (['rod', 'scram'] as const).filter((name) => change[name] !== undefined) : [] }];
  if (change.scram && !scram) events.push({ kind: 'scram', tick, reason: 'manual' });
  return { state: { ...applyChange(state, change), applied: state.applied + 1 }, events };
}

/**
 * 次の目盛りまで進める。大きなできごとが起きるか、次の予定の操作の時刻に着いたら、そこで終わる。
 * 計算できなければ、理由だけを返す。渡した状態は、どの場合も変わらない（ENG-03・ENG-07）。
 */
export function advance(plant: Plant, from: State, length: SectionLength): Advance {
  const reached = rangeEnd(plant, from);
  if (reached) return { kind: 'at-end', reason: reached };

  let { state, events } = applySchedule(plant, from);
  const size = Math.round(length * plant.ticksPerSecond);
  const mark = (Math.floor(state.tick / size) + 1) * size;
  const goal = Math.min(mark, plant.schedule[state.applied]?.tick ?? mark);
  let [fission, decay, turbine, dump] = [0, 0, 0, 0];
  let stopped = false;
  while (state.tick < goal && !stopped) {
    const result = advanceTick(plant, state);
    if (typeof result === 'string') return { kind: 'cannot-compute', reason: result };
    ({ state } = result);
    fission += result.heats.fission;
    decay += result.heats.decay;
    turbine += result.heats.turbine;
    dump += result.heats.dump;
    if (result.events.length > 0) {
      events.push(...result.events);
      stopped = result.events.some(isMajor);
    }
  }

  const { fuelCapacity, waterCapacity, steamSideCapacity } = plant.heat;
  const fuel = fuelCapacity * (state.fuel - from.fuel);
  const water = waterCapacity * (state.water - from.water);
  const steamSide = steamSideCapacity * (state.steamSide - from.steamSide);
  const residual = fission + decay - turbine - dump - fuel - water - steamSide;
  return deepFreeze({ kind: 'advanced', state, events, energy: { fission, decay, turbine, dump, fuel, water, steamSide, residual } } as const);
}
